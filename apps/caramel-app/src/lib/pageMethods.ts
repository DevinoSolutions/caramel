// src/lib/pageMethods.ts
//
// Pure half of the page-method guard that src/middleware.ts owns (T-7839).
//
// The app has no server actions, and every route handler outside /api is a
// GET-only text route (llms.txt, security.txt, the Markdown twins). So a POST
// (or PUT, DELETE...) to a page is never ours: crawlers send them, and Next
// answered a POST to an unknown page by rendering /_not-found as an action
// response and throwing "Invariant: Expected RSC response, got text/plain"
// into Sentry (CARAMEL-2S). The middleware answers 405 before Next renders.
//
// Every method stays open on the paths that take writes:
//  - /api/*: the API (including Apple's form_post sign-in callback), but not
//    the bare /api, which is no route;
//  - the PostHog telemetry prefix (posthog-js POSTs its events there).
//
// There is no Sentry tunnel to keep open: the browser SDK posts its error
// reports straight to the self-hosted DSN (see `withSentryConfig` in
// next.config.mjs for why the app has no `tunnelRoute`), so a POST to the old
// /monitoring path is a write to a page like any other.
import { isTelemetryPath } from './analytics/telemetryProxy.mjs'

/** What a page answers to, for the 405's Allow header. */
export const PAGE_METHODS = 'GET, HEAD, OPTIONS'

const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])

/** True when `method` on `pathname` is a write to a page, which no page takes. */
export function refusesPageMethod(method: string, pathname: string): boolean {
    if (READ_METHODS.has(method.toUpperCase())) return false
    // Under /api only: the bare /api is no route, and a POST to it reached
    // /_not-found and the same invariant (CARAMEL-2S, 2026-10-27).
    if (pathname.startsWith('/api/')) return false
    if (isTelemetryPath(pathname)) return false
    return true
}
