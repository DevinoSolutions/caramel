// Canonical-URL redirects, owned by the app since the 2026-08-08 compose
// cutover (compose-type Dokploy services carry no proxy redirects, and
// host/scheme matching is impossible in next.config redirects()).
//
// 1. www.grabcaramel.com -> grabcaramel.com (308). BETTER_AUTH_URL /
//    NEXT_PUBLIC_BASE_URL are the apex, so auth cookies and OAuth callbacks
//    assume the apex host — serving pages on www would fork sessions across
//    two origins.
// 2. http:// -> https:// (308), decided ONLY from Cloudflare's `cf-visitor`
//    header (`{"scheme":"http"}`). Measured 2026-09-11: `http://grabcaramel.com/`
//    served 200 with the full page because the zone's "Always Use HTTPS" is
//    off, and Search Console already indexes the http twin. NEVER key this on
//    `x-forwarded-proto`: Next synthesises it and Traefik rewrites it to the
//    origin-side scheme, so an x-forwarded-proto fallback redirect-loops behind
//    the proxy. No cf-visitor header (direct-to-origin, local, CI) = serve.
// 3. `/foo/` -> `/foo` (308), query preserved, for every path except `/` and
//    the first-party PostHog prefix. next.config.mjs turns Next's own
//    trailing-slash redirect OFF (`skipTrailingSlashRedirect`) because
//    posthog-js POSTs to trailing-slash endpoints under that prefix; this is
//    the replacement for everything else, so no page is served at two URLs.
//    The logic is src/lib/trailingSlash.ts (pure, unit-tested).
//
// 4. docs.<apex> -> <apex>/docs (301, T-7855). Caramel has no docs site: the
//    /docs page IS the docs, and the docs host reaches the same container
//    (DNS wildcard + a Dokploy domain). EVERY path on the docs host goes to
//    /docs and the query string is dropped; other subdomains are untouched.
//
// 5. A write (POST, PUT, DELETE...) to a page -> 405 (T-7839). There are no
//    server actions, so only crawlers send these; the API, the PostHog prefix
//    and the Sentry tunnel keep every method (src/lib/pageMethods.ts).
//
// 6. /reset-password?token=... -> /reset-password (303): the key moves from the
//    address into a server-only cookie before any page is sent
//    (src/lib/auth/resetLink.ts). Applied on the final host only, so the
//    cookie is set where the page is served.
//
// Any combination of 1-3 redirects ONCE, straight to the final URL. The target origin
// is the visitor's public Host on https (see redirectOrigin), never the
// container's internal http origin.
import {
    RESET_TOKEN_COOKIE,
    RESET_TOKEN_COOKIE_OPTIONS,
    resetTokenInLink,
} from '@/lib/auth/resetLink'
import { PAGE_METHODS, refusesPageMethod } from '@/lib/pageMethods'
import { trailingSlashRedirectPath } from '@/lib/trailingSlash'
import { NextResponse, type NextRequest } from 'next/server'

// Cloudflare's documented shape is exactly `{"scheme":"http"}`; matched with
// a regex rather than JSON.parse so an unexpected value can never throw
// inside the edge path — an unparseable header just means "not plain http".
const CF_VISITOR_PLAIN_HTTP = /"scheme"\s*:\s*"http"/

// `x-forwarded-proto` is used ONLY to pick the scheme of a redirect target
// (see redirectOrigin), never to decide WHETHER to redirect: that is the
// http -> https rule above, which stays keyed on cf-visitor alone.
function cameThroughHttpsProxy(request: NextRequest): boolean {
    if (request.headers.has('cf-visitor')) return true
    const forwardedProto = request.headers.get('x-forwarded-proto') ?? ''
    return forwardedProto.split(',')[0]?.trim().toLowerCase() === 'https'
}

// docs.<apex>, split into the apex hostname and an optional :port. Applied
// only to a Host that already passed HOST_HEADER.
const DOCS_HOST = /^docs\.([a-z0-9.-]+?)(:\d{1,5})?$/i
const DOCS_PATH = '/docs'
// The ONLY apexes the docs host redirects to. The Location is never built from
// an arbitrary Host: `Host: docs.evil.com` must not answer a cacheable 301 to
// evil.com, and a numeric remainder (`docs.999.1`) must not reach new URL()
// and throw. Production is pinned to its literal origin; localhost keeps the
// dev port.
const DOCS_PRODUCTION_ORIGIN = 'https://grabcaramel.com'
const DOCS_APEX_HOSTNAMES: ReadonlySet<string> = new Set([
    'grabcaramel.com',
    'localhost',
])

// A plausible Host value (hostname or host:port). Anything else is ignored
// rather than trusted into a Location header.
const HOST_HEADER = /^[a-z0-9.-]+(:\d{1,5})?$/i

/**
 * The origin a redirect must point at. In the standalone container behind
 * Cloudflare -> Traefik, `request.url` is the INTERNAL origin (http://, TLS
 * ends upstream, possibly another host or port), so a redirect built from it
 * would add a hop to http:// or leak the internal host. Behind the proxy
 * (cf-visitor present, or x-forwarded-proto: https) the target is the Host
 * the visitor used, www stripped, on https. With neither signal (local dev,
 * CI, direct-to-origin) it is request.url's own origin, except that a www or
 * plain-http redirect always lands on https.
 */
function redirectOrigin(
    request: NextRequest,
    args: { hostHeader: string; isWww: boolean; forceHttps: boolean },
): URL {
    const { hostHeader, isWww, forceHttps } = args
    const incoming = new URL(request.url)
    const host = hostHeader || incoming.host
    const publicHost = isWww ? host.slice('www.'.length) : host
    if (cameThroughHttpsProxy(request) || isWww || forceHttps) {
        return new URL(`https://${publicHost}`)
    }
    return new URL(incoming.origin)
}

/**
 * The docs host redirect target, or null when the Host is not docs.<one of
 * DOCS_APEX_HOSTNAMES>. Production always lands on DOCS_PRODUCTION_ORIGIN;
 * local dev (docs.localhost:port) keeps its own scheme and port.
 */
function docsRedirectTarget(
    request: NextRequest,
    hostHeader: string,
): URL | null {
    const match = DOCS_HOST.exec(hostHeader)
    const apexHostname = match?.[1]?.toLowerCase()
    if (!apexHostname || !DOCS_APEX_HOSTNAMES.has(apexHostname)) return null
    if (apexHostname !== 'localhost') {
        return new URL(DOCS_PATH, DOCS_PRODUCTION_ORIGIN)
    }
    const port = match?.[2] ?? ''
    // `(:\d{1,5})` admits 65536-99999, which new URL() rejects by throwing.
    if (port && Number(port.slice(1)) > 65535) return null
    const incoming = new URL(request.url)
    return new URL(DOCS_PATH, `${incoming.protocol}//localhost${port}`)
}

/** Rule 6: the bare page's address, with the link's key in the cookie. */
function openResetLink(
    request: NextRequest,
    args: { hostHeader: string; token: string },
): NextResponse {
    const target = new URL(
        request.nextUrl.pathname,
        redirectOrigin(request, {
            hostHeader: args.hostHeader,
            isWww: false,
            forceHttps: false,
        }),
    )
    target.search = new URL(request.url).search
    target.searchParams.delete('token')
    const response = NextResponse.redirect(target, 303)
    response.cookies.set(RESET_TOKEN_COOKIE, args.token, {
        ...RESET_TOKEN_COOKIE_OPTIONS,
        secure: target.protocol === 'https:',
    })
    response.headers.set('Cache-Control', 'no-store')
    response.headers.set('Referrer-Policy', 'no-referrer')
    return response
}

export function middleware(request: NextRequest) {
    // 5. A write to a page (no page takes one) is a 405, before Next renders
    //    anything (T-7839, CARAMEL-2S). See src/lib/pageMethods.ts.
    if (refusesPageMethod(request.method, request.nextUrl.pathname)) {
        return new NextResponse(null, {
            status: 405,
            headers: { Allow: PAGE_METHODS },
        })
    }
    const rawHost = request.headers.get('host') ?? ''
    const hostHeader = HOST_HEADER.test(rawHost) ? rawHost : ''
    const docsTarget = docsRedirectTarget(request, hostHeader)
    if (docsTarget) return NextResponse.redirect(docsTarget, 301)
    const isWww = hostHeader.startsWith('www.')
    const isPlainHttp = CF_VISITOR_PLAIN_HTTP.test(
        request.headers.get('cf-visitor') ?? '',
    )
    const strippedPath = trailingSlashRedirectPath(request.nextUrl.pathname)
    if (!isWww && !isPlainHttp && strippedPath === null) {
        const token = resetTokenInLink(new URL(request.url))
        if (token) return openResetLink(request, { hostHeader, token })
        return NextResponse.next()
    }
    // Plain URLs, not `request.nextUrl.clone()`: NextURL remembers that the
    // ORIGINAL pathname ended in "/" and re-appends it on serialization, which
    // would turn `/foo/` into a redirect to `/foo/` (a loop).
    const incoming = new URL(request.url)
    const target = new URL(
        strippedPath ?? incoming.pathname,
        redirectOrigin(request, { hostHeader, isWww, forceHttps: isPlainHttp }),
    )
    target.search = incoming.search
    return NextResponse.redirect(target, 308)
}

export const config = {
    // Skip Next internals and static assets; everything else (pages + API)
    // must redirect so no client ever operates on the www or http origin, or
    // on a trailing-slash twin of a page. (The matcher must stay a static
    // literal — Next parses it at build time — so the telemetry exemption
    // lives in trailingSlashRedirectPath, not here.)
    matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
