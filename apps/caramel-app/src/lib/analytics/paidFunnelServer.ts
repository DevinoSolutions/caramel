// src/lib/analytics/paidFunnelServer.ts
//
// The server half of the paid funnel, and the ONLY sender of
// checkout_completed, subscription_started and subscription_payment_failed
// (paidFunnelEvents.ts): the payment provider's webhook / a server handler
// calls this, never the browser.
//
// Contract:
//   - `userId` is the id the app identifies the person with in the browser
//     (identity.ts: `identify(user.id)`), so a server-side payment lands on the
//     same PostHog person as the visits and the signup. Never an email, never
//     a provider customer id.
//   - `idempotencyKey` is REQUIRED and is the provider's own id for the thing
//     that happened (the webhook event id, `evt_...`; or the invoice id for a
//     payment). It becomes a deterministic UUID, which captureServerEvent uses
//     as the PostHog event uuid and `$insert_id`, so a webhook the provider
//     redelivers (or our own retry) is the SAME event and PostHog collapses it.
//     PostHog's dedupe is eventual, not transactional: the webhook handler must
//     still skip an event it already processed (a processed-events table).
//   - `source` defaults to 'webhook'. Pass the one carried through the
//     checkout session's metadata when there is one (e.g. 'pricing_page').
//   - Never throws (same as captureServerEvent): resolves `true` when PostHog
//     accepted the event, `false` when capture is disabled, failed (reported to
//     Sentry) or the properties were invalid (reported to Sentry, nothing sent).
//
// ⚠️ No caller exists on purpose: Caramel has no payment provider (see the
// header of paidFunnelEvents.ts).
import * as Sentry from '@sentry/nextjs'
import 'server-only'
import { deterministicUuidV5 } from './eventUuid'
import {
    buildPaidFunnelProperties,
    PAID_FUNNEL_WEBHOOK_SOURCE,
    type PaidFunnelEventName,
    type PaidFunnelPropertiesInput,
} from './paidFunnelEvents'
import { captureServerEvent } from './posthogServer'

// Fixed namespace for the name-based (v5) UUIDs below. Never change it: it
// would turn every redelivered event into a new one.
const PAID_FUNNEL_UUID_NAMESPACE_HEX = '6f1d6c0e8d3a4b57a2c19e4f5b7a8c30'

/**
 * Deterministic RFC 4122 v5 UUID for (event, idempotencyKey): the same pair
 * always yields the same UUID, a different event or key a different one.
 */
export function paidFunnelEventUuid(
    event: PaidFunnelEventName,
    idempotencyKey: string,
): string {
    return deterministicUuidV5(
        PAID_FUNNEL_UUID_NAMESPACE_HEX,
        `${event}:${idempotencyKey}`,
    )
}

// Keys captureServerEvent stamps and the shared four: a caller's `extra` never
// overrides them (the stamped ones would otherwise be replaced, since the
// capture layer spreads caller properties last).
const RESERVED_PROPERTY_KEYS: ReadonlySet<string> = new Set([
    'app_id',
    'app_version',
    'environment',
    'platform',
    'plan',
    'price',
    'currency',
    'source',
    '$insert_id',
])

function withoutReservedKeys(
    extra: Record<string, unknown> | undefined,
): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(extra ?? {}).filter(
            // `$`-prefixed keys are PostHog's own ($set, $set_once,
            // $process_person_profile, ...): never from a caller's extras.
            ([key]) => !RESERVED_PROPERTY_KEYS.has(key) && !key.startsWith('$'),
        ),
    )
}

export async function captureServerPaidFunnelEvent(args: {
    event: PaidFunnelEventName
    /** The app's user id (what the browser identifies with). */
    userId: string
    plan: PaidFunnelPropertiesInput['plan']
    /** Major currency units (see majorUnitsFromMinor). */
    price: PaidFunnelPropertiesInput['price']
    currency: PaidFunnelPropertiesInput['currency']
    /** From checkout metadata when available; default 'webhook'. */
    source?: PaidFunnelPropertiesInput['source']
    /** The provider's event / invoice id: what makes a retry the same event. */
    idempotencyKey: string
    /** Event-specific extras (e.g. `failure_code`); the shared four and the stamped keys (`environment`, `app_id`, ...) always win. */
    extra?: Record<string, unknown>
}): Promise<boolean> {
    const { event, userId, idempotencyKey } = args
    try {
        if (!userId) throw new Error(`${event}: userId is required`)
        if (!idempotencyKey) {
            throw new Error(`${event}: idempotencyKey is required`)
        }
        const properties = buildPaidFunnelProperties(event, {
            plan: args.plan,
            price: args.price,
            currency: args.currency,
            source: args.source ?? PAID_FUNNEL_WEBHOOK_SOURCE,
        })
        return await captureServerEvent({
            event,
            distinctId: userId,
            uuid: paidFunnelEventUuid(event, idempotencyKey),
            // The stamped keys (app_id, environment, ...) and the shared four
            // always win over caller extras.
            properties: {
                ...withoutReservedKeys(args.extra),
                ...properties,
            },
        })
    } catch (error) {
        console.error(`[analytics] paid funnel event "${event}" refused`, error)
        Sentry.captureException(error, {
            tags: { operation: 'paid_funnel_capture_server', event },
        })
        return false
    }
}
