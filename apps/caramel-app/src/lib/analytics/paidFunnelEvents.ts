// src/lib/analytics/paidFunnelEvents.ts
//
// The fleet-wide paid-funnel vocabulary: ONE definition of the six event names
// and of the properties every one of them carries, so paywall -> payment
// conversion can be measured the same way in every Devino product.
//
//   paywall_viewed, upgrade_cta_clicked, checkout_started   (browser or server)
//   checkout_completed, subscription_started,
//   subscription_payment_failed                              (SERVER ONLY: they
//       come from the payment provider's webhook; a browser can neither prove
//       nor retry a payment)
//
// Every event carries `plan`, `price`, `currency` and `source`; `environment`,
// `app_id`, `app_version` and `platform` are stamped by the capture layer
// (posthogServer.ts on the server, the registered super properties in the
// browser), exactly as on signup_completed.
//
// ⚠️ NOTHING IN CARAMEL SENDS THESE TODAY. Caramel is free forever (the
// /pricing page says so): there is no paywall, no upgrade button, no checkout
// and no payment provider, so no product code may call the helpers built on
// this file (an event for a surface that does not exist would be a fake). The
// vocabulary exists so the names are fixed, validated and tested the day billing
// lands. TODO: when a paid plan ships, wire the three browser events to the real
// paywall / upgrade CTA / checkout button (paidFunnelClient.ts) and the three
// server events to the provider webhook handler (paidFunnelServer.ts), then
// delete this note.
//
// Isomorphic on purpose (no `server-only`, no SDK): the browser and the server
// helpers both validate with the same code.
import { z } from 'zod'

export const PAID_FUNNEL_EVENTS = {
    paywallViewed: 'paywall_viewed',
    upgradeCtaClicked: 'upgrade_cta_clicked',
    checkoutStarted: 'checkout_started',
    checkoutCompleted: 'checkout_completed',
    subscriptionStarted: 'subscription_started',
    subscriptionPaymentFailed: 'subscription_payment_failed',
} as const

export type PaidFunnelEventName =
    (typeof PAID_FUNNEL_EVENTS)[keyof typeof PAID_FUNNEL_EVENTS]

/** Events the browser may send (the visitor's own actions on a page). */
export const CLIENT_PAID_FUNNEL_EVENT_NAMES = [
    PAID_FUNNEL_EVENTS.paywallViewed,
    PAID_FUNNEL_EVENTS.upgradeCtaClicked,
    PAID_FUNNEL_EVENTS.checkoutStarted,
] as const
export type ClientPaidFunnelEventName =
    (typeof CLIENT_PAID_FUNNEL_EVENT_NAMES)[number]

/** Events that must only ever be sent by the server (provider webhook / server handler). */
export const SERVER_ONLY_PAID_FUNNEL_EVENT_NAMES = [
    PAID_FUNNEL_EVENTS.checkoutCompleted,
    PAID_FUNNEL_EVENTS.subscriptionStarted,
    PAID_FUNNEL_EVENTS.subscriptionPaymentFailed,
] as const

/**
 * `source` of a server event that has no checkout metadata to carry the
 * original trigger through (a renewal, a retried payment).
 */
export const PAID_FUNNEL_WEBHOOK_SOURCE = 'webhook'

/**
 * Where the funnel step was triggered, snake_case (`pricing_page`,
 * `limit_gate`, `settings_billing`, `webhook`, ...). Open vocabulary, closed
 * shape: a product adds a source by using it, but `Pricing Page` or `pricingPage`
 * is refused so one place cannot appear under two spellings.
 */
const SOURCE_PATTERN = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/

export const PaidFunnelPropertiesSchema = z.object({
    /** The plan's id / slug, as the product names it (not a display label). */
    plan: z.string().trim().min(1).max(100),
    /** Major currency units (9.99 dollars, not 999 cents); see majorUnitsFromMinor. */
    price: z.number().finite().nonnegative(),
    /** ISO 4217 code; normalised to upper case. */
    currency: z
        .string()
        .regex(/^[A-Za-z]{3}$/, 'currency must be a 3-letter ISO 4217 code')
        .transform(value => value.toUpperCase()),
    source: z
        .string()
        .max(64)
        .regex(SOURCE_PATTERN, 'source must be snake_case, e.g. pricing_page'),
})

/** What a caller passes (currency in any case). */
export type PaidFunnelPropertiesInput = z.input<
    typeof PaidFunnelPropertiesSchema
>
/** What is sent (currency upper-cased). */
export type PaidFunnelProperties = z.output<typeof PaidFunnelPropertiesSchema>

/** A paid-funnel event was given properties the vocabulary refuses. */
export class PaidFunnelPropertiesError extends Error {
    constructor(
        public readonly event: PaidFunnelEventName,
        public readonly issues: string[],
    ) {
        super(`${event}: invalid paid-funnel properties: ${issues.join('; ')}`)
        this.name = 'PaidFunnelPropertiesError'
    }
}

/**
 * Validate and normalise the four properties every paid-funnel event carries.
 * Throws PaidFunnelPropertiesError: callers (the capture helpers) report it
 * loudly; nothing is sent with bad properties, because a funnel built on a
 * price in cents or a `Pro Plan` spelling quietly lies.
 */
export function buildPaidFunnelProperties(
    event: PaidFunnelEventName,
    input: PaidFunnelPropertiesInput,
): PaidFunnelProperties {
    const parsed = PaidFunnelPropertiesSchema.safeParse(input)
    if (!parsed.success) {
        throw new PaidFunnelPropertiesError(
            event,
            parsed.error.issues.map(
                issue => `${issue.path.join('.') || 'input'}: ${issue.message}`,
            ),
        )
    }
    return parsed.data
}

/**
 * A provider's integer amount in the currency's minor unit (Stripe's `amount`:
 * 999 USD cents, 500 JPY yen) as major units (9.99, 500). The exponent comes
 * from the currency itself, not from an assumed 100.
 */
export function majorUnitsFromMinor(
    amountMinor: number,
    currency: string,
): number {
    if (!Number.isInteger(amountMinor)) {
        throw new RangeError(
            `amountMinor must be an integer (got ${amountMinor})`,
        )
    }
    const { maximumFractionDigits } = new Intl.NumberFormat('en', {
        style: 'currency',
        currency,
    }).resolvedOptions()
    return amountMinor / 10 ** (maximumFractionDigits ?? 2)
}
