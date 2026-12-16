// src/lib/analytics/telemetryProxy.mjs
//
// The first-party path PostHog traffic travels on, and the next.config
// rewrites that serve it. Plain .mjs (not .ts) on purpose: next.config.mjs
// imports this at config-evaluation time, where TypeScript is not available,
// and the browser init (posthogHosts.ts) imports the SAME constant — one
// definition, so the rewrite source and the SDK's `api_host` cannot drift.
//
// Why a path on our own domain: content blockers match PostHog's hostname and
// the well-known proxy paths (/ingest, /posthog, /e), so a visitor with an ad
// blocker was invisible to the funnel. `/_t/k3v` is deliberately none of
// those. The path is a label, not a secret: it only has to not be on a filter
// list. Changing it is a one-line edit here (the e2e/dev/prod builds all pick
// it up) — but the PostHog toolbar/recordings keep working regardless, because
// the browser init also sets `ui_host` to the real PostHog host.

/** @type {'/_t/k3v'} */
export const TELEMETRY_PATH = '/_t/k3v'

/**
 * Pure: is `pathname` the telemetry prefix itself or anything under it?
 * Shared by the trailing-slash middleware (posthog-js POSTs to
 * `/_t/k3v/i/v0/e/`, `/_t/k3v/flags/`, `/_t/k3v/s/` WITH the trailing slash,
 * and a redirect there drops the capture).
 *
 * @param {string} pathname
 * @returns {boolean}
 */
export function isTelemetryPath(pathname) {
    return (
        pathname === TELEMETRY_PATH || pathname.startsWith(`${TELEMETRY_PATH}/`)
    )
}

/**
 * The reserved `.invalid` TLD is what DESIGN.md §2(m) uses for build-time
 * placeholders: it can never resolve, so a rewrite to it would only ever be a
 * runtime 502. Treated as "no real PostHog host" rather than emitted.
 *
 * @param {string} hostname
 * @returns {boolean}
 */
function isPlaceholderHost(hostname) {
    return hostname === 'invalid' || hostname.endsWith('.invalid')
}

/**
 * Pure: the PostHog origin the telemetry path proxies to, or `null` when no
 * proxy is wanted (dataset not `production`, no host, `.invalid` placeholder).
 * A set-but-malformed host THROWS (see buildTelemetryRewrites).
 *
 * @param {{ dataset?: string, host?: string }} input
 * @returns {string | null}
 */
export function resolveTelemetryOrigin(input) {
    if (input.dataset !== 'production') return null
    const raw = input.host?.trim()
    if (!raw) return null

    let target
    try {
        target = new URL(raw)
    } catch (cause) {
        throw new Error(
            `NEXT_PUBLIC_POSTHOG_HOST is not a valid URL ("${raw}"): cannot build the ${TELEMETRY_PATH} PostHog proxy rewrites`,
            { cause },
        )
    }
    if (target.protocol !== 'https:' && target.protocol !== 'http:') {
        throw new Error(
            `NEXT_PUBLIC_POSTHOG_HOST must be http(s) ("${raw}"): cannot build the ${TELEMETRY_PATH} PostHog proxy rewrites`,
        )
    }
    if (isPlaceholderHost(target.hostname)) return null

    return target.origin
}

/** The internal route that stamps the visitor IP on capture POSTs. */
export const TELEMETRY_CAPTURE_ROUTE = '/api/telemetry-capture'

/**
 * Pure: the `beforeFiles` rewrites that send the event-capture POSTs
 * (`/e`, `/i/v0/e`, with or without the trailing slash) to
 * TELEMETRY_CAPTURE_ROUTE instead of straight to PostHog. Self-hosted PostHog
 * ignores X-Forwarded-For from our hop and would record the server's IP on
 * every browser event; the route stamps `properties.$ip` first. Same
 * emptiness/throw rules as buildTelemetryRewrites. Every other telemetry path
 * (flags, static, /s recordings) keeps the plain afterFiles rewrites.
 *
 * @param {{ dataset?: string, host?: string }} input
 * @returns {{ source: string, destination: string }[]}
 */
export function buildTelemetryCaptureRewrites(input) {
    if (resolveTelemetryOrigin(input) === null) return []
    return [
        {
            source: `${TELEMETRY_PATH}/i/v0/e`,
            destination: TELEMETRY_CAPTURE_ROUTE,
        },
        { source: `${TELEMETRY_PATH}/e`, destination: TELEMETRY_CAPTURE_ROUTE },
    ]
}

/**
 * Pure: the `rewrites()` entries that proxy `TELEMETRY_PATH` to PostHog.
 *
 * - Only the `production` dataset is proxied. The browser init (posthogHosts.ts)
 *   uses the same rule; the shared e2e project keeps talking to its own host.
 * - An empty/unset host (dataset disabled, local builds) emits NO rewrites.
 * - A `.invalid` placeholder host emits none either (see isPlaceholderHost).
 * - A set-but-malformed host THROWS: building an image whose analytics path
 *   silently points nowhere is exactly the failure this config must not hide.
 *
 * Order matters (Next takes the first match): the static-asset and array
 * (remote-config + SDK bundle) routes MUST precede the catch-all, because
 * PostHog serves those from its asset path. So must the `/s` rewrite.
 *
 * Why `/s` has its own rewrite (prod recordings were ZERO from 2026-10-06
 * until this fix): posthog-js POSTs session recordings to `/_t/k3v/s/`, WITH
 * the trailing slash. The catch-all's `:path*` capture drops it, so the request
 * reached self-hosted PostHog as `/s`. PostHog serves `/s` from Django (a 403
 * CSRF HTML page); only `/s/` reaches the capture service (a 400
 * RecordingPayload for an empty body, i.e. alive). Events are unaffected
 * because `/i/v0/e` accepts both forms. The explicit destination below keeps
 * the slash. Next compiles the source `/_t/k3v/s` to a pattern that accepts an
 * optional trailing slash, so it matches the request with or without it
 * (skipTrailingSlashRedirect and the middleware leave the telemetry prefix's
 * slash in place, see trailingSlash.ts).
 *
 * @param {{ dataset?: string, host?: string }} input
 * @returns {{ source: string, destination: string }[]}
 */
export function buildTelemetryRewrites(input) {
    const origin = resolveTelemetryOrigin(input)
    if (origin === null) return []
    return [
        {
            source: `${TELEMETRY_PATH}/static/:path*`,
            destination: `${origin}/static/:path*`,
        },
        {
            source: `${TELEMETRY_PATH}/array/:path*`,
            destination: `${origin}/array/:path*`,
        },
        {
            source: `${TELEMETRY_PATH}/s`,
            destination: `${origin}/s/`,
        },
        {
            source: `${TELEMETRY_PATH}/:path*`,
            destination: `${origin}/:path*`,
        },
    ]
}
