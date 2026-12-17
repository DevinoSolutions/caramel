import { withSentryConfig } from '@sentry/nextjs/config'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveBuildSha } from './scripts/build-sha.mjs'
import {
    buildTelemetryCaptureRewrites,
    buildTelemetryRewrites,
} from './src/lib/analytics/telemetryProxy.mjs'
import {
    buildMarkdownHeaders,
    buildMarkdownRewrites,
} from './src/lib/seo/markdownTwins/registry.mjs'

const packageRoot = fileURLToPath(new URL('.', import.meta.url))
const workspaceRoot = path.resolve(packageRoot, '..', '..')

// Honest build stamp: the app package.json version, exposed to both server and
// browser as NEXT_PUBLIC_APP_VERSION (env.client.ts reads it, falling back to
// '0.0.0-dev'). Read here so it needs no build ARG / hand-set env var.
const appVersion = JSON.parse(
    readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
).version

// Universally-safe security headers. CSP is deliberately NOT included
// here — it's easy to break third-party scripts (Sentry, GA, RevenueCat)
// with a wrong policy and it deserves its own rollout.
const SECURITY_HEADERS = [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=(), payment=()',
    },
    // `preload` is the hstspreload.org eligibility flag (max-age >= 1y +
    // includeSubDomains + preload). Safe here because every subdomain that
    // serves anything (dev.grabcaramel.com) is already https-only. Actually
    // submitting the apex to the preload list is an owner action; the header
    // alone changes nothing until then. Pinned by e2e/seo-regression.spec.ts.
    {
        key: 'Strict-Transport-Security',
        value: 'max-age=31536000; includeSubDomains; preload',
    },
]

// Mirrors src/lib/env.client.ts's BASE_URL fallback and robots.ts's
// PRODUCTION_ORIGINS. Read at config-evaluation time, which is build time —
// the same moment NEXT_PUBLIC_BASE_URL is baked into the image (Dockerfile
// build-arg), so the header and robots.ts always agree about the host.
const PRODUCTION_ORIGINS = [
    'https://grabcaramel.com',
    'https://www.grabcaramel.com',
]
const IS_PRODUCTION_HOST = PRODUCTION_ORIGINS.includes(
    (process.env.NEXT_PUBLIC_BASE_URL ?? 'https://grabcaramel.com').replace(
        /\/+$/,
        '',
    ),
)

// Resolved at config-evaluation time, which is BUILD time, and inlined into
// the bundle by `env` below — so /api/version reports the commit this image
// was built from and cannot drift from the code it ships. See
// scripts/build-sha.mjs for where the value comes from in each build context.
const GIT_COMMIT_SHA = resolveBuildSha()

/** @type {import('next').NextConfig} */
const nextConfig = {
    env: {
        GIT_COMMIT_SHA,
        NEXT_PUBLIC_APP_VERSION: appVersion,
    },
    // F-016 one-root-compose: emit a self-contained server (.next/standalone)
    // so the Docker runner stage boots `node apps/caramel-app/server.js` with a
    // traced, minimal node_modules instead of the whole install. Pairs with
    // outputFileTracingRoot below (monorepo root) so the trace resolves
    // workspace deps correctly.
    output: 'standalone',
    experimental: {
        // src/middleware.ts matches every path, so Next copies each request
        // body for it and holds up to this many bytes in memory before any
        // route runs (default 10 MB). Past it Next TRUNCATES the body the
        // route sees, so it must stay above the largest real one. Measured
        // 2026-10-20: a 1000-row store-config chunk from the coupon pipeline
        // is ~0.45 MB (1 MB worst case), session-replay batches go out
        // gzipped from a 0.9 MB JSON flush point, and the extension routes
        // cap themselves at 46 KB. 4 MB keeps ~4x headroom over those.
        proxyClientMaxBodySize: '4mb',
    },
    outputFileTracingRoot: workspaceRoot,
    // posthog-js POSTs to trailing-slash endpoints (/i/v0/e/, /flags/, /s/) on
    // the first-party telemetry path below. Next's default 308 trailing-slash
    // normalisation would redirect those POSTs and drop the capture, so the
    // global redirect is OFF — which also turns off the SEO normalisation
    // (`/foo/` -> `/foo`) for every page. src/middleware.ts re-implements that
    // redirect for every path EXCEPT the telemetry prefix (see
    // src/lib/trailingSlash.ts); the two changes only make sense together.
    skipTrailingSlashRedirect: true,
    // The visual-regression job screenshots a `next dev` server, and dev mode
    // paints Next's on-screen dev indicator (a dark "N" badge, position:fixed
    // bottom-left) INTO every full-page capture. It shows or hides depending on
    // compile activity at capture time, so it landed in some baselines and not
    // others — 918 of the 1145 changed pixels in Snapvisor build #254's
    // home-page diff were that badge alone. That is why builds on branches which
    // touch no app code at all (PR #160 changed one workflow file) still
    // reported 8/8 snapshots changed: the visual gate was reporting its own
    // overlay, not the product. Hidden only under CI so local dev keeps it;
    // compile/runtime errors are still reported either way.
    ...(process.env.CI ? { devIndicators: false } : {}),
    turbopack: {
        root: workspaceRoot,
    },
    images: {
        remotePatterns: [
            {
                protocol: 'https',
                hostname: 'www.google.com',
                port: '',
                pathname: '/s2/favicons/**',
            },
            // YouTube video thumbnails, used by the click-to-load video facade
            // in WhyNot.tsx so no YouTube iframe (and no YouTube cookie) loads
            // until the visitor actually asks for the video.
            {
                protocol: 'https',
                hostname: 'i.ytimg.com',
                port: '',
                pathname: '/vi/**',
            },
        ],
    },
    async redirects() {
        return [
            // Extension builds before the "Supported Sites" -> "Supported
            // Stores" rename (d03102c) link here, and Safari/Firefox users on
            // those builds still land on it (PostHog: a 404 every few days).
            {
                source: '/supported-sites',
                destination: '/supported-stores',
                permanent: true,
            },
            // Better-auth sends a failed email-verification link back to its
            // callbackURL with `?error=TOKEN_EXPIRED` (or INVALID_TOKEN, ...),
            // and signup emails carry callbackURL `/`, including every link
            // already sitting in an inbox. /login is the page that explains
            // each code; the query string passes through unchanged.
            {
                source: '/',
                has: [{ type: 'query', key: 'error' }],
                destination: '/login',
                permanent: false,
            },
        ]
    },
    // First-party PostHog path (src/lib/analytics/telemetryProxy.mjs): ad
    // blockers key on posthog.devino.ca and on /ingest-style paths, so the
    // browser sends events to <our origin>/_t/k3v and Next forwards them. Empty
    // when the dataset is not `production` or no host is baked into the build.
    async rewrites() {
        return {
            // Event-capture POSTs go through the IP-stamping route first (see
            // buildTelemetryCaptureRewrites); the rest of the telemetry path
            // stays a plain afterFiles proxy.
            beforeFiles: [
                ...buildMarkdownRewrites(),
                ...buildTelemetryCaptureRewrites({
                    dataset: process.env.NEXT_PUBLIC_POSTHOG_DATASET,
                    host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
                }),
            ],
            afterFiles: buildTelemetryRewrites({
                dataset: process.env.NEXT_PUBLIC_POSTHOG_DATASET,
                host: process.env.NEXT_PUBLIC_POSTHOG_HOST,
            }),
            fallback: [],
        }
    },
    async headers() {
        const headers = [{ source: '/:path*', headers: SECURITY_HEADERS }]
        // Belt-and-braces with src/app/robots.ts: robots.txt only asks a
        // crawler not to fetch a page, while X-Robots-Tag keeps an
        // already-fetched non-production URL (dev.grabcaramel.com, a preview
        // host, localhost) out of the index outright. Keep the host list in
        // sync with robots.ts's PRODUCTION_ORIGINS.
        if (!IS_PRODUCTION_HOST) {
            headers.push({
                source: '/:path*',
                headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
            })
        }
        return [...headers, ...buildMarkdownHeaders()]
    },
}

// Only apply Sentry in production to allow Turbopack in development
const sentryConfig =
    process.env.NODE_ENV === 'production'
        ? withSentryConfig(nextConfig, {
              org: 'devino',
              project: 'caramel',
              sentryUrl: 'https://sentry.devino.ca',
              silent: !process.env.CI,
              widenClientFileUpload: true,
              // No `tunnelRoute`: the browser posts envelopes straight to the
              // self-hosted DSN host. Since @sentry/nextjs 11.20 the tunnel
              // forwards every envelope server-side and copies the browser's
              // `cf-connecting-ip` header onto that request; this site is
              // behind Cloudflare and so is the DSN host, and Cloudflare
              // answers a request that already carries `CF-Connecting-IP`
              // with 403 Error 1000, so no client error reached Sentry.
              // Measured from the prod container: the same envelope gets 200
              // without the header and 403 with it.
              // Strips the SDK's own debug logger from the bundle (v11 name of
              // the old `disableLogger`; works on Turbopack and webpack).
              bundleSizeOptimizations: { excludeDebugStatements: true },
          })
        : nextConfig

export default sentryConfig
