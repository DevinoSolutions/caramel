import { INDEXNOW_KEY, INDEXNOW_KEY_PATH } from '../src/lib/seo/indexnow'
import { expect, test } from './support/test'

// SEO regression gate — everything here reads the RAW server HTML via
// page.request.get (no JS execution), so it asserts exactly what a crawler
// gets on first byte. Motivation: one `ssr:false` wrapper or a stray
// useSearchParams outside Suspense silently collapses every route back to
// the ~50-char CSR shell the 2026-07 SEO restoration just fixed — and no
// DOM-based test notices, because the client still renders fine.
//
// Deployment-safe by design (docs/testing.md "E2E runs in TWO contexts"):
// nothing below asserts SPECIFIC DB rows, so every test stays UNGATED and
// runs against both the hermetic e2e-pr server and the deployed dev site.
// The two pages that server-render catalog reads (/supported-stores,
// /sources) are covered only through visible-text minimums calibrated to
// hold with ANY non-empty catalog — and the catalog is never legitimately
// empty in either context (see pages.spec.ts crawler-view tests, which this
// file extends rather than duplicates: those pin page-specific copy, this
// one pins the structural SEO contract across the whole route set).
//
// Visible-text minimums are MEASURED values minus ~30% slack, not invented.
// Calibration 2026-07-28 against (a) a local production build
// (`next build` + `next start`, seeded catalog) and (b) the deployed
// https://dev.grabcaramel.com (real catalog) — both contexts agreed within
// a few chars:
//   /                  8884 / 8884   -> min 6000
//   /coupons            874 /  874   -> min  600
//   /supported-stores   469 /  469   -> min  320
//   /pricing           1453 / 1453   -> min 1000
//   /sources            499 /  499   -> min  350
//   /privacy           2780 / 2784   -> min 1900
//   /support            547 (prod, 2026-09-11)   -> min 380
//   /compare/coupon-extensions 8111 (page body alone, renderToStaticMarkup,
//                       2026-09-26; header+footer only add)  -> min 5600
//   /honey-extension   7316 (local dev server, full page, 2026-10-05) -> min 5100
//   /syrup-archived    about 1400 (its own strings, 2026-12-26)   -> min 900
//   /coupon-code-not-working   about 8000 (sum of the page's own strings in
//                       codeRefusedGuide.ts, 2026-12-25)  -> min 5600
//   /coupon-api        9113 (page body, jsdom render, 2026-12-28)    -> min 6300
//   /coupon-mcp-server 12060 (page body, jsdom render, 2026-12-29)   -> min 8400
//   /coupon-savings-tracker 10151 (page body, jsdom render, 2026-12-30) -> min 7000
//   /submit-coupon-code 10325 (page body, jsdom render, 2026-12-30) -> min 7000
//   /request-a-store 11729 (page body, jsdom render, 2027-01-01) -> min 8200
//   /verified-coupon-codes 12471 (page body, jsdom render, 2027-01-02) -> min 8700
//   /docs              4616 (page body alone, renderToStaticMarkup,
//                       2026-10-24; header+footer only add)  -> min 3200
// (/coupons is thin on purpose: the card grid is a client fetch; its server
// HTML carries the shell copy + sidebar. If a route legitimately gains or
// loses big copy, re-measure with the snippet in the PR that added this file
// and update the number — never delete the assertion.)
const ROUTES: ReadonlyArray<{ path: string; minVisibleChars: number }> = [
    { path: '/', minVisibleChars: 6000 },
    { path: '/coupons', minVisibleChars: 600 },
    { path: '/supported-stores', minVisibleChars: 320 },
    { path: '/apps', minVisibleChars: 900 },
    { path: '/faq', minVisibleChars: 300 },
    { path: '/docs', minVisibleChars: 3200 },
    { path: '/agent-setup', minVisibleChars: 700 },
    { path: '/pricing', minVisibleChars: 1000 },
    { path: '/sources', minVisibleChars: 350 },
    { path: '/privacy', minVisibleChars: 1900 },
    { path: '/support', minVisibleChars: 380 },
    { path: '/compare/coupon-extensions', minVisibleChars: 5600 },
    { path: '/honey-extension', minVisibleChars: 5100 },
    { path: '/firefox-coupon-extension', minVisibleChars: 2100 },
    { path: '/syrup-archived', minVisibleChars: 900 },
    { path: '/coupon-code-not-working', minVisibleChars: 5600 },
    { path: '/coupon-api', minVisibleChars: 6300 },
    { path: '/coupon-mcp-server', minVisibleChars: 8400 },
    { path: '/coupon-savings-tracker', minVisibleChars: 7000 },
    { path: '/submit-coupon-code', minVisibleChars: 7000 },
    { path: '/request-a-store', minVisibleChars: 8200 },
    { path: '/verified-coupon-codes', minVisibleChars: 8700 },
]

// Same production-origin set as src/app/robots.ts (and next.config.mjs's
// X-Robots-Tag header) — keep the three in sync. Only these origins serve
// the allow-branch robots.txt; every other BASE_URL is a staging/preview
// deploy that must stay deindexed.
const PRODUCTION_ORIGINS = new Set([
    'https://grabcaramel.com',
    'https://www.grabcaramel.com',
])

// Crude but dependency-free: what a text-only crawler would extract. Strips
// non-content elements, then tags, then entities. Matches the calibration
// snippet exactly — thresholds are only meaningful against this function.
function visibleTextLength(html: string): number {
    return html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<template[\s\S]*?<\/template>/gi, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&[a-z#0-9]+;/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim().length
}

// Raw <script type="application/ld+json"> payloads. Deliberately NOT a
// count of the string "application/ld+json" in the page — the RSC flight
// payload echoes it and inflates naive counts.
function extractJsonLdBlocks(html: string): string[] {
    // exec loop instead of matchAll: this tsconfig's target predates
    // downlevelIteration, so spreading a RegExpStringIterator is TS2802.
    const pattern =
        /<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g
    const blocks: string[] = []
    let match = pattern.exec(html)
    while (match !== null) {
        blocks.push(match[1])
        match = pattern.exec(html)
    }
    return blocks
}

function metaContent(html: string, name: string): string | undefined {
    // Next.js renders metadata as `<meta name="..." content="..."/>` /
    // `<meta property="..." content="..."/>` in that attribute order.
    return new RegExp(
        `<meta (?:name|property)="${name}" content="([^"]*)"`,
    ).exec(html)?.[1]
}

function stripTrailingSlash(url: string): string {
    return url.replace(/\/+$/, '')
}

test.describe('SEO regression gate (raw server HTML)', () => {
    for (const { path: routePath, minVisibleChars } of ROUTES) {
        // Title avoids "/" — the failure-artifact path derives from the test
        // title, and a slash splits it into directories ("...contract: " with
        // a trailing space is an invalid dir name on Windows).
        const routeLabel = routePath === '/' ? 'home' : routePath.slice(1)
        test(`crawler HTML contract: ${routeLabel}`, async ({ page }) => {
            const res = await page.request.get(routePath)
            expect(res.ok(), `${routePath} must return 2xx`).toBe(true)
            const html = await res.text()

            // THE load-bearing assertion: server HTML carries real content.
            // A CSR-shell regression (ssr:false wrapper, useSearchParams
            // outside Suspense) drops this to well under 100 chars.
            const textLen = visibleTextLength(html)
            expect(
                textLen,
                `${routePath} server HTML visible text collapsed to ${textLen} chars ` +
                    `(min ${minVisibleChars}; calibrated values in this file's header) — ` +
                    `this is the CSR-empty-shell regression the SEO restoration fixed`,
            ).toBeGreaterThanOrEqual(minVisibleChars)

            // Exactly one <h1> per page.
            const h1Count = (html.match(/<h1[\s>]/gi) ?? []).length
            expect(
                h1Count,
                `${routePath} must have exactly one <h1>, found ${h1Count}`,
            ).toBe(1)

            // Title: present and non-generic (branded).
            const title = /<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ''
            expect(
                title.length,
                `${routePath} <title> too short/missing`,
            ).toBeGreaterThan(15)
            expect(title, `${routePath} <title> must be branded`).toMatch(
                /caramel/i,
            )

            // Meta description present and substantive.
            const description = metaContent(html, 'description') ?? ''
            expect(
                description.length,
                `${routePath} meta description missing or too short`,
            ).toBeGreaterThanOrEqual(50)

            // Canonical present and absolute. (Home/sources resolve against
            // metadataBase, the rest hardcode the prod origin — both render
            // as absolute URLs in the HTML.)
            const canonical = /<link rel="canonical" href="([^"]*)"/.exec(
                html,
            )?.[1]
            expect(
                canonical,
                `${routePath} canonical link missing`,
            ).toBeTruthy()
            expect(
                canonical,
                `${routePath} canonical must be an absolute URL, got "${canonical}"`,
            ).toMatch(/^https?:\/\//)

            // OG basics + twitter card — every route in the set declares
            // them today (home inherits OG from the root layout; Next
            // derives its twitter card from OG).
            expect(
                metaContent(html, 'og:title'),
                `${routePath} og:title missing`,
            ).toBeTruthy()
            expect(
                metaContent(html, 'og:image'),
                `${routePath} og:image missing`,
            ).toBeTruthy()
            expect(
                metaContent(html, 'twitter:card'),
                `${routePath} twitter:card missing`,
            ).toBe('summary_large_image')

            // Structured data: at least the site-wide entity graph, every
            // block valid JSON, and — claim-integrity rule, extending the
            // home.spec.ts DOM guard to raw HTML on ALL routes — never any
            // invented social proof (aggregateRating / Review markup).
            const jsonLdBlocks = extractJsonLdBlocks(html)
            expect(
                jsonLdBlocks.length,
                `${routePath} must ship at least one JSON-LD block`,
            ).toBeGreaterThanOrEqual(1)
            for (const block of jsonLdBlocks) {
                const parsed: unknown = JSON.parse(block) // throws = red
                expect(
                    JSON.stringify(parsed),
                    `${routePath} JSON-LD must not contain Review-type markup`,
                ).not.toMatch(/"@type"\s*:\s*"[A-Za-z]*Review/)
            }
            expect(
                /aggregateRating/i.test(html),
                `${routePath} HTML must never contain aggregateRating (no invented social proof)`,
            ).toBe(false)
        })
    }

    test('titles are unique across the public route set', async ({ page }) => {
        const titles = new Map<string, string>()
        for (const { path: routePath } of ROUTES) {
            const html = await (await page.request.get(routePath)).text()
            const title = /<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? ''
            const clash = titles.get(title)
            expect(
                clash,
                `duplicate <title> "${title}" on ${routePath} and ${clash}`,
            ).toBeUndefined()
            titles.set(title, routePath)
        }
    })

    test('home raw HTML ships FAQPage + entity JSON-LD (crawler view)', async ({
        page,
    }) => {
        // home.spec.ts asserts these blocks exist in the hydrated DOM; this
        // pins them in the RAW HTML, which is what answer engines ingest.
        const html = await (await page.request.get('/')).text()
        const types = extractJsonLdBlocks(html)
            .map(block => JSON.stringify(JSON.parse(block)))
            .join(' ')
        expect(types).toContain('"@type":"FAQPage"')
        expect(types).toContain('"@type":"Organization"')
        expect(types).toContain('"@type":"SoftwareApplication"')
    })

    // Claim-integrity pin: the three catalog figures the site is allowed to
    // quote, rounded DOWN from prod on 2026-12-26. "3,000+ supported stores" is
    // where the extension works (3,113 in GET /api/extension/supported-stores).
    // "100,000+ codes across more than 4,000 stores" is the catalog (110,540 in
    // GET /api/coupons?limit=1 -> total, for 4,431 stores): having codes for a
    // store is not the same as supporting its checkout. All are static copy
    // (heroStats.ts, FaqSection.tsx, PricingSection.tsx, SupportedSection.tsx)
    // so this holds in both e2e contexts. The negative pin is the retired
    // "139,000" FAQ number that outlived the stats-census change for six
    // weeks. Re-verify the live counts before changing a string; never round up.
    test('home raw HTML quotes only the reconciled catalog figures', async ({
        page,
    }) => {
        const html = await (await page.request.get('/')).text()
        expect(html, 'store count must read 3,000+').toContain('3,000+')
        expect(html, 'coupon count must read 100,000').toContain(
            'over 100,000 coupon codes across more than 4,000 online stores',
        )
        expect(
            html,
            'retired FAQ figure 139,000 must not reappear',
        ).not.toContain('139,000')
        expect(
            html,
            'superseded supported-store count 4,000+ must not reappear',
        ).not.toMatch(/4,000\+ supported/i)
    })

    test('robots.txt honours the env-aware indexing contract', async ({
        baseURL,
        page,
    }) => {
        const res = await page.request.get('/robots.txt')
        expect(res.ok()).toBe(true)
        const body = await res.text()

        const origin = stripTrailingSlash(baseURL ?? '')
        if (PRODUCTION_ORIGINS.has(origin)) {
            // Prod-allow branch is deliberately NOT asserted here: CI runs
            // this suite against localhost and dev.grabcaramel.com (both
            // non-prod), and a main-push run against prod can race the
            // deploy. Both robots() branches are pinned at unit level in
            // tests/unit/robots-env-contract.test.ts.
            expect(body.trim().length).toBeGreaterThan(0)
            return
        }

        // Non-production origin (hermetic localhost AND deployed dev):
        // blanket disallow, no Allow, and no sitemap line — a staging deploy
        // must never invite indexing or leak a sitemap into the index.
        expect(body).toMatch(/User-Agent: \*/i)
        expect(body, 'non-prod robots.txt must blanket-disallow').toMatch(
            /^Disallow: \/$/m,
        )
        expect(body, 'non-prod robots.txt must not allow anything').not.toMatch(
            /^Allow:/im,
        )
        expect(
            body,
            'non-prod robots.txt must not advertise a sitemap',
        ).not.toMatch(/^Sitemap:/im)
    })

    test('sitemap.xml is well-formed and lists every static route', async ({
        baseURL,
        page,
    }) => {
        const res = await page.request.get('/sitemap.xml')
        expect(res.ok()).toBe(true)
        expect(res.headers()['content-type']).toContain('xml')
        const xml = await res.text()

        // Well-formedness without an XML-parser dependency: prologue,
        // urlset envelope, and balanced url/loc tags. Enough to catch a
        // truncated or exception-interrupted render.
        expect(xml).toMatch(/^<\?xml version="1\.0"/)
        expect(xml).toContain('<urlset')
        expect(xml.trimEnd()).toMatch(/<\/urlset>\s*$/)
        expect((xml.match(/<url>/g) ?? []).length).toBe(
            (xml.match(/<\/url>/g) ?? []).length,
        )
        expect((xml.match(/<loc>/g) ?? []).length).toBe(
            (xml.match(/<\/loc>/g) ?? []).length,
        )

        // The static marketing routes, emitted against the deployment's
        // own origin (sitemap.ts builds each <loc> from BASE_URL, which
        // matches the origin this suite targets in all CI contexts).
        //
        // /sources is the one conditional entry: sitemap.ts lists it only
        // when there is ≥1 ACTIVE source (otherwise the page is an empty
        // shell that noindexes itself), so it is asserted against the SAME
        // read the sitemap uses — /api/sources — rather than assumed. The
        // hermetic seed has 2 ACTIVE sources; the deployed site may have 0.
        const origin = stripTrailingSlash(baseURL ?? '')
        for (const { path: routePath } of ROUTES) {
            if (routePath === '/sources') continue
            const loc = `<loc>${origin}${routePath}</loc>`
            expect(xml, `sitemap.xml missing ${loc}`).toContain(loc)
        }

        const sourcesRes = await page.request.get('/api/sources')
        expect(sourcesRes.ok()).toBe(true)
        const sourcesBody = (await sourcesRes.json()) as { data?: unknown }
        const activeSources = Array.isArray(sourcesBody.data)
            ? sourcesBody.data.length
            : 0
        const sourcesLoc = `<loc>${origin}/sources</loc>`
        if (activeSources > 0) {
            expect(
                xml,
                `${activeSources} ACTIVE source(s) but sitemap.xml omits ${sourcesLoc}`,
            ).toContain(sourcesLoc)
        } else {
            expect(
                xml,
                `0 ACTIVE sources but sitemap.xml lists ${sourcesLoc}`,
            ).not.toContain(sourcesLoc)
        }
    })

    test('llms.txt is served for answer engines', async ({ page }) => {
        const res = await page.request.get('/llms.txt')
        expect(res.ok()).toBe(true)
        expect(res.headers()['content-type']).toContain('text/plain')
        const body = await res.text()
        expect(body).toContain('Caramel')
    })

    test('llms-full.txt is served for answer engines and carries the FAQ', async ({
        page,
    }) => {
        // Measured 404 on prod 2026-09-11 (audit-findings.md "Host hygiene").
        const res = await page.request.get('/llms-full.txt')
        expect(res.ok()).toBe(true)
        expect(res.headers()['content-type']).toContain('text/plain')
        const body = await res.text()
        expect(body).toContain('Caramel')
        // The FAQ block is rendered from the SAME array as the landing FAQ
        // (src/lib/faqItems.ts) — one question is enough to prove the wiring.
        expect(body).toContain('Is Caramel really free?')
        expect(body).toContain('/privacy')
    })

    test('home raw HTML links llms.txt (rel=alternate + a crawlable footer <a>)', async ({
        page,
    }) => {
        const html = await (await page.request.get('/')).text()
        // Next renders alternates.types as
        // <link rel="alternate" type="text/plain" href="…/llms.txt" title="llms.txt"/>
        // (href absolute via metadataBase). Attribute order is Next's, not ours.
        expect(html).toMatch(
            /<link rel="alternate" type="text\/plain" href="[^"]*\/llms\.txt"/,
        )
        // A client-only pointer is invisible to crawlers; the footer anchor is
        // a plain <a href> in the server HTML.
        expect(html).toMatch(/<a href="\/llms\.txt"[^>]*>llms\.txt<\/a>/)
    })

    test('home Organization JSON-LD keeps its entity anchors (@id, alternateName, sameAs, parentOrganization)', async ({
        page,
    }) => {
        const html = await (await page.request.get('/')).text()
        type Node = {
            '@type'?: string
            '@id'?: string
            alternateName?: string[]
            sameAs?: string[]
            parentOrganization?: { '@type'?: string; url?: string }
        }
        const nodes = extractJsonLdBlocks(html).flatMap(block => {
            const parsed = JSON.parse(block) as { '@graph'?: Node[] } & Node
            return parsed['@graph'] ?? [parsed]
        })
        const org = nodes.find(node => node['@type'] === 'Organization')
        expect(org, 'home must ship an Organization node').toBeTruthy()
        expect(org!['@id']).toMatch(/#organization$/)
        expect(org!.alternateName).toContain('Caramel coupon extension')
        expect(Array.isArray(org!.sameAs)).toBe(true)
        expect(org!.sameAs!.length).toBeGreaterThan(0)
        for (const url of org!.sameAs!) {
            expect(url).toMatch(/^https:\/\//)
        }
        expect(org!.parentOrganization?.['@type']).toBe('Organization')
        expect(org!.parentOrganization?.url).toBe('https://devino.ca')
    })

    test('HSTS carries preload (next.config.mjs SECURITY_HEADERS, every context)', async ({
        page,
    }) => {
        // Set by next.config.mjs headers(), so it holds on the hermetic server
        // and on the deployed site alike. Measured missing on prod 2026-09-11.
        const res = await page.request.get('/')
        const hsts = res.headers()['strict-transport-security'] ?? ''
        expect(hsts).toMatch(/max-age=31536000/)
        expect(hsts).toMatch(/includeSubDomains/)
        expect(hsts).toMatch(/preload/)
    })

    for (const routePath of ['/login', '/signup', '/verify']) {
        test(`${routePath.slice(1)} raw HTML carries a robots noindex meta (belt-and-braces with robots.txt)`, async ({
            page,
        }) => {
            // robots.txt only asks crawlers not to FETCH these; a link-discovered
            // URL can still be indexed title-only unless the page says noindex.
            const res = await page.request.get(routePath)
            expect(res.ok(), `${routePath} must return 2xx`).toBe(true)
            const html = await res.text()
            expect(html).toMatch(/name="robots"[^>]*content="[^"]*noindex/)
            expect(html).toMatch(/name="robots"[^>]*content="[^"]*nofollow/)
        })
    }

    test('IndexNow key file is served verbatim at /<key>.txt', async ({
        page,
    }) => {
        // IndexNow (Bing/Yandex/Seznam/Naver) validates a submission by
        // fetching this exact path and comparing the body to the key. The
        // constant is imported RELATIVELY: src/lib/seo/indexnow.ts is
        // alias-free and env-free precisely so a spec can reach it without
        // the `@/` tsconfig alias Playwright does not resolve.
        const res = await page.request.get(INDEXNOW_KEY_PATH)
        expect(res.status()).toBe(200)
        expect(res.headers()['content-type']).toContain('text/plain')
        const body = await res.text()
        expect(body.trim()).toBe(INDEXNOW_KEY)
    })
})
