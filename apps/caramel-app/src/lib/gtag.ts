import { cleanVisitAddress } from '@/lib/analytics/eventAddresses'
import { clientEnv } from '@/lib/env.client'

export const GA_TRACKING_ID = clientEnv.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID

// GA must only see real production traffic. dev.grabcaramel.com is built from
// the same code with the same NEXT_PUBLIC_GOOGLE_ANALYTICS_ID, so without a
// host check it pollutes the production GA4 property (20-60% of events on some
// days). NEXT_PUBLIC_* values are baked in at build time and nothing in the
// env tells dev from prod, so the browser's own hostname is the reliable
// signal. Exact match only: previews, localhost and other subdomains are out.
export const GA_ALLOWED_HOSTS: readonly string[] = [
    'grabcaramel.com',
    'www.grabcaramel.com',
]

export const isGaHost = (hostname: string): boolean =>
    GA_ALLOWED_HOSTS.includes(hostname.toLowerCase())

const canSendToGa = () =>
    typeof window !== 'undefined' &&
    isGaHost(window.location.hostname) &&
    typeof window.gtag === 'function'

let page: { address: string; from: string } | undefined

/** The page's address and the one before it, as Google Analytics gets them. Named
 * with `set` before `config` and on every page change: later events keep the last
 * named address, and without one gtag.js reads the address bar itself. */
export const gaPage = () => {
    const address = window.location.href
    if (page?.address !== address)
        page = { address, from: page?.address ?? document.referrer }
    return {
        page_location: cleanVisitAddress(page.address),
        page_referrer: cleanVisitAddress(page.from),
    }
}

/** `gaPage()` as text for an inline script. */
export const gaPageLiteral = () =>
    JSON.stringify(gaPage()).replace(/</g, '\\u003c')

// Both helpers are no-ops without a measurement id or off the production host:
// providers.tsx then renders no GA scripts, so window.gtag does not exist.
export const pageView = (url: string) => {
    if (
        GA_TRACKING_ID &&
        process.env.NODE_ENV === 'production' &&
        canSendToGa()
    ) {
        // The first page is counted by `config` (providers.tsx), every change
        // without a load here: the stream's own "page changes based on browser
        // history events" stays off, it reads the address bar itself.
        window.gtag('set', gaPage())
        window.gtag('event', 'page_view', { page_path: url, ...gaPage() })
    }
}

type Params = {
    action: string
    event_category?: string
    event_label?: string
    value?: string
}
export const event = ({
    action,
    event_category,
    event_label,
    value,
}: Params) => {
    if (
        GA_TRACKING_ID &&
        process.env.NODE_ENV === 'production' &&
        canSendToGa()
    ) {
        window.gtag('event', action, {
            event_category,
            event_label,
            value,
        })
    }
}
