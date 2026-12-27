// src/lib/analytics/eventAddresses.ts
//
// The page addresses an analytics event carries, cleaned with the same helper as
// Sentry's (@/lib/sentryPiiScrub), and the matching question for the recorders.
import {
    CAMPAIGN_PARAMS,
    createAddressCleaner,
    createPosthogFilter,
} from '@/lib/reportFilter'
import { redactSensitiveText } from '@/lib/sentryPiiScrub'
import type { BeforeSendFn } from 'posthog-js'

/** `$current_url`, `$pathname`, `$referrer`, `$session_entry_url`, `$initial_…`, `$prev_…`. */
const ADDRESS_FIELD = /(?:url|pathname|referrer)$/
/** Our own host is no secret, and it can be an IP address in a local run. */
const ORIGIN = /^https?:\/\/[^/?#]*/

function cleanAddress(address: string): string {
    const origin = ORIGIN.exec(address)?.[0] ?? ''
    return origin + redactSensitiveText(address.slice(origin.length))
}

function cleanFields(holder: Record<string, unknown> | undefined): void {
    if (!holder) return
    for (const [name, value] of Object.entries(holder)) {
        if (typeof value === 'string' && ADDRESS_FIELD.test(name)) {
            holder[name] = cleanAddress(value)
        }
    }
}

/** posthog-js `before_send`: every address field, also in the person properties. */
export const cleanEventAddresses: BeforeSendFn = event => {
    if (!event) return event
    for (const holder of [
        event.properties,
        event.properties.$set,
        event.properties.$set_once,
        event.$set,
        event.$set_once,
    ]) {
        cleanFields(holder)
    }
    return event
}

/** The address details our statistics read, besides the campaign words. */
const VISIT_PARAMS = [
    'src',
    'store',
    'v',
    'provider',
    'signup',
    'verified',
    'error',
    'internal',
] as const

/** Runs last: of an address, only the details above stay. */
export const keepVisitDetailsOnly: BeforeSendFn = createPosthogFilter({
    keepParams: [...CAMPAIGN_PARAMS, ...VISIT_PARAMS],
})

const sharedCleanAddress = createAddressCleaner({
    keepParams: [...CAMPAIGN_PARAMS, ...VISIT_PARAMS],
})

/** The same two rules for one address, for whatever is not PostHog (lib/gtag.ts). */
export const cleanVisitAddress = (address: string): string =>
    sharedCleanAddress(cleanAddress(address))

export function addressIsPrivate(address: string): boolean {
    return cleanAddress(address) !== address
}

/** A recording keeps the page's address as it is, so such a page is not recorded. */
export function pageAddressIsPrivate(): boolean {
    return (
        typeof window !== 'undefined' && addressIsPrivate(window.location.href)
    )
}
