import sitemap from '@/app/sitemap'
import { AGENT_GUIDES } from '@/lib/agentSetup/agentSetup.config'
import { STORE_PAGE_REVISED_AT } from '@/lib/seo/sitemapStores'
import type { MetadataRoute } from 'next'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Pins src/app/sitemap.ts's composition contract (there was NO unit test for
// it until 2026-09 — the served sitemap drifted to 84 subdomain slugs, 2
// mixed-case slugs, 1 non-domain and 38 missing canonical targets before GSC
// told us; see caramel-artifact/seo-2026-09-11/audit-findings.md §Sitemap).
//
// BASE_URL is resolved at module scope in sitemap.ts, so it is mocked
// STATICALLY (one origin for the whole file) rather than per case like
// robots-env-contract.test.ts does: the store collapse loads tldts's Public
// Suffix List, which is far too heavy to re-import under resetModules for
// every case. The two catalog reads are mocked at the couponsRepo boundary so
// no SQL runs.

const ORIGIN = 'https://grabcaramel.com'

const { repoMock } = vi.hoisted(() => ({
    repoMock: {
        listStoreSitemapEntries: vi.fn(),
        listActiveSources: vi.fn(),
    },
}))
vi.mock('@/lib/couponsRepo', () => repoMock)
vi.mock('@/lib/seo/storePageOpenings', () => ({
    listRecentlyOpenStorePages: vi.fn(async () => new Set<string>()),
}))
vi.mock('@/lib/env.client', () => ({ BASE_URL: 'https://grabcaramel.com' }))
const { sentryMock } = vi.hoisted(() => ({
    sentryMock: { captureException: vi.fn() },
}))
vi.mock('@sentry/nextjs', () => sentryMock)

async function renderSitemap(): Promise<MetadataRoute.Sitemap> {
    return sitemap()
}

const d = (iso: string) => new Date(iso)

const ACTIVE_SOURCE = {
    id: 'src-1',
    source: 'Feed A',
    websites: ['gap.com'],
    status: 'ACTIVE',
    total_coupons: 3,
    total_used: 0,
    total_expired: 0,
}

beforeEach(() => {
    repoMock.listStoreSitemapEntries.mockReset()
    repoMock.listActiveSources.mockReset()
    sentryMock.captureException.mockReset()
    repoMock.listStoreSitemapEntries.mockResolvedValue([])
    repoMock.listActiveSources.mockResolvedValue([])
})

function urlsOf(entries: MetadataRoute.Sitemap): string[] {
    return entries.map(e => e.url)
}

// `/coupons/<store>` entries only — the A–Z directory also lives under
// /coupons/ (/coupons/stores, /coupons/stores/<letter>) and is pinned
// separately below.
function storeUrlsOf(entries: MetadataRoute.Sitemap): string[] {
    return urlsOf(entries).filter(
        u =>
            u.startsWith(`${ORIGIN}/coupons/`) &&
            !u.startsWith(`${ORIGIN}/coupons/stores`),
    )
}

describe('sitemap.ts — static routes', () => {
    it('lists the public marketing routes including /support (monthly, 0.5) and never the auth/profile pages', async () => {
        const entries = await renderSitemap()
        const urls = urlsOf(entries)

        for (const path of [
            '/',
            '/coupons',
            '/supported-stores',
            '/apps',
            '/faq',
            '/docs',
            '/agent-setup',
            '/agent-setup/claude-code',
            '/pricing',
            '/support',
            '/privacy',
            '/terms',
        ]) {
            expect(urls, `missing ${path}`).toContain(`${ORIGIN}${path}`)
        }
        const support = entries.find(e => e.url === `${ORIGIN}/support`)
        expect(support?.changeFrequency).toBe('monthly')
        expect(support?.priority).toBe(0.5)

        for (const path of ['/login', '/signup', '/verify', '/profile']) {
            expect(urls).not.toContain(`${ORIGIN}${path}`)
        }
    })

    it('omits /sources when there are no ACTIVE sources (an empty shell the page itself noindexes)', async () => {
        repoMock.listActiveSources.mockResolvedValue([])
        const urls = urlsOf(await renderSitemap())
        expect(urls).not.toContain(`${ORIGIN}/sources`)
    })

    it('emits /sources (weekly, 0.6) when at least one ACTIVE source exists', async () => {
        repoMock.listActiveSources.mockResolvedValue([ACTIVE_SOURCE])
        const entries = await renderSitemap()
        const sources = entries.find(e => e.url === `${ORIGIN}/sources`)
        expect(sources).toBeDefined()
        expect(sources?.changeFrequency).toBe('weekly')
        expect(sources?.priority).toBe(0.6)
    })
})

describe('sitemap.ts — store entries are canonical, lowercase, deduped, policy-gated', () => {
    it('emits ONE lowercase base-domain URL per registrable domain, folding subdomain and mixed-case slugs, dropping non-stores and 0-count sites', async () => {
        repoMock.listStoreSitemapEntries.mockResolvedValue([
            {
                site: 'athleta.gap.com',
                coupon_count: 7,
                indexability_count: 7,
                proven_count: 7,
                last_updated: d('2026-09-01T00:00:00Z'),
            },
            {
                site: 'gap.com',
                coupon_count: 30,
                indexability_count: 30,
                proven_count: 30,
                last_updated: d('2026-08-15T00:00:00Z'),
            },
            {
                site: 'Brooklinen.com',
                coupon_count: 2,
                indexability_count: 2,
                proven_count: 2,
                last_updated: d('2026-07-01T00:00:00Z'),
            },
            {
                site: 'brooklinen.com',
                coupon_count: 9,
                indexability_count: 9,
                proven_count: 9,
                last_updated: d('2026-09-05T00:00:00Z'),
            },
            {
                site: 'eNasco.com',
                coupon_count: 3,
                indexability_count: 3,
                proven_count: 3,
                last_updated: d('2026-08-20T00:00:00Z'),
            },
            {
                site: 'dhl.com-us-en-home.html',
                coupon_count: 5,
                indexability_count: 5,
                proven_count: 5,
                last_updated: d('2026-09-01T00:00:00Z'),
            },
            {
                site: 'co.uk',
                coupon_count: 50,
                indexability_count: 50,
                proven_count: 50,
                last_updated: d('2026-09-01T00:00:00Z'),
            },
            {
                site: 'zero-codes.com',
                coupon_count: 0,
                indexability_count: 0,
                proven_count: 0,
                last_updated: d('2026-09-01T00:00:00Z'),
            },
        ])

        const entries = await renderSitemap()
        const storeUrls = storeUrlsOf(entries)

        expect(storeUrls).toEqual([
            `${ORIGIN}/coupons/brooklinen.com`,
            `${ORIGIN}/coupons/enasco.com`,
            `${ORIGIN}/coupons/gap.com`,
        ])
        // No duplicates, every slug lowercase.
        expect(new Set(storeUrls).size).toBe(storeUrls.length)
        for (const url of storeUrls) expect(url).toBe(url.toLowerCase())
        // Never the raw variants.
        for (const raw of [
            'athleta.gap.com',
            'Brooklinen.com',
            'eNasco.com',
            'dhl.com-us-en-home.html',
            'co.uk',
            'zero-codes.com',
        ]) {
            expect(urlsOf(entries)).not.toContain(`${ORIGIN}/coupons/${raw}`)
        }

        // Store entries keep the existing crawl hints.
        const gap = entries.find(e => e.url === `${ORIGIN}/coupons/gap.com`)
        expect(gap?.changeFrequency).toBe('daily')
        expect(gap?.priority).toBe(0.7)
    })

    it('carries lastModified through as the newest updated_at folded into the base, when that is newer than the store page revision', async () => {
        repoMock.listStoreSitemapEntries.mockResolvedValue([
            {
                site: 'athleta.gap.com',
                coupon_count: 7,
                indexability_count: 7,
                proven_count: 7,
                last_updated: d('2026-11-02T12:00:00Z'),
            },
            {
                site: 'gap.com',
                coupon_count: 30,
                indexability_count: 30,
                proven_count: 30,
                last_updated: d('2026-08-15T00:00:00Z'),
            },
        ])

        const entries = await renderSitemap()
        const gap = entries.find(e => e.url === `${ORIGIN}/coupons/gap.com`)
        expect(gap?.lastModified).toEqual(d('2026-11-02T12:00:00Z'))
        // Static routes never invent a date.
        expect(
            entries.find(e => e.url === `${ORIGIN}/`)?.lastModified,
        ).toBeUndefined()
    })

    // T-7856: coursera.org's codes last changed 2026-08-04, so its lastmod
    // said August after the store page was rewritten on 2026-10-24, and Google
    // never recrawled it. A store page is never older than its own revision.
    it('never dates a store page before the store page revision, with or without a catalog date', async () => {
        repoMock.listStoreSitemapEntries.mockResolvedValue([
            {
                site: 'coursera.org',
                coupon_count: 4,
                indexability_count: 4,
                proven_count: 4,
                last_updated: d('2026-08-04T11:19:49Z'),
            },
            {
                site: 'nodate.com',
                coupon_count: 3,
                indexability_count: 3,
                proven_count: 3,
                last_updated: null,
            },
        ])

        const entries = await renderSitemap()
        for (const store of ['coursera.org', 'nodate.com']) {
            expect(
                entries.find(e => e.url === `${ORIGIN}/coupons/${store}`)
                    ?.lastModified,
            ).toEqual(STORE_PAGE_REVISED_AT)
        }
        expect(STORE_PAGE_REVISED_AT).toEqual(d('2026-10-24T18:42:40Z'))
        // Static routes never invent a date either.
        expect(
            entries.find(e => e.url === `${ORIGIN}/`)?.lastModified,
        ).toBeUndefined()
    })

    it('reads grouped rows under the 5000 cap and encodes the base into the URL', async () => {
        repoMock.listStoreSitemapEntries.mockResolvedValue([
            {
                site: 'mymemory.co.uk',
                coupon_count: 4,
                indexability_count: 4,
                proven_count: 4,
                last_updated: d('2026-09-01T00:00:00Z'),
            },
        ])
        const entries = await renderSitemap()
        expect(repoMock.listStoreSitemapEntries).toHaveBeenCalledWith(5000)
        expect(urlsOf(entries)).toContain(`${ORIGIN}/coupons/mymemory.co.uk`)
    })

    it('with an empty catalog emits only the static routes — no store URLs and no directory pages', async () => {
        const entries = await renderSitemap()
        expect(
            urlsOf(entries).some(u => u.startsWith(`${ORIGIN}/coupons/`)),
        ).toBe(false)
        // 8 marketing routes (incl. /terms) + /faq + /docs +
        // /compare/coupon-extensions + /honey-extension + /firefox-coupon-extension + /syrup-archived +
        // /coupon-code-not-working + /coupon-api + /coupon-mcp-server + /coupon-savings-tracker + /submit-coupon-code + /request-a-store + /verified-coupon-codes + /agent-setup + one page per agent guide
        expect(entries.length).toBe(22 + AGENT_GUIDES.length)
        expect(urlsOf(entries)).toContain(`${ORIGIN}/compare/coupon-extensions`)
        expect(urlsOf(entries)).toContain(`${ORIGIN}/honey-extension`)
        expect(urlsOf(entries)).toContain(`${ORIGIN}/firefox-coupon-extension`)
        expect(urlsOf(entries)).toContain(`${ORIGIN}/coupon-code-not-working`)
        expect(urlsOf(entries)).toContain(`${ORIGIN}/coupon-api`)
        expect(urlsOf(entries)).toContain(`${ORIGIN}/coupon-mcp-server`)
        expect(urlsOf(entries)).toContain(`${ORIGIN}/coupon-savings-tracker`)
        expect(urlsOf(entries)).toContain(`${ORIGIN}/submit-coupon-code`)
        expect(urlsOf(entries)).toContain(`${ORIGIN}/request-a-store`)
        expect(urlsOf(entries)).toContain(`${ORIGIN}/verified-coupon-codes`)
    })
})

describe('sitemap.ts — the row cap is never hit silently', () => {
    const row = (site: string) => ({
        site,
        coupon_count: 5,
        indexability_count: 5,
        proven_count: 5,
        last_updated: d('2026-09-01T00:00:00Z'),
    })

    it('reports to Sentry when the grouped rows reach STORE_SITEMAP_ROW_LIMIT', async () => {
        repoMock.listStoreSitemapEntries.mockResolvedValue(
            Array.from({ length: 5000 }, (_, i) =>
                row(`store${String(i).padStart(5, '0')}.com`),
            ),
        )
        await renderSitemap()
        expect(sentryMock.captureException).toHaveBeenCalledOnce()
        const [error] = sentryMock.captureException.mock.calls[0]!
        expect((error as Error).message).toContain('STORE_SITEMAP_ROW_LIMIT')
        expect((error as Error).message).toContain('store04999.com')
    })

    it('stays quiet under the cap', async () => {
        repoMock.listStoreSitemapEntries.mockResolvedValue([row('a.com')])
        await renderSitemap()
        expect(sentryMock.captureException).not.toHaveBeenCalled()
    })
})

describe('sitemap.ts — the thin-page bar (storeIndexability.ts)', () => {
    // The sitemap half of the parity pinned in coupons-store-page.test.ts: a
    // store is in the sitemap exactly when its page would NOT be noindex.
    it.each([
        [0, 0, false],
        [1, 1, false],
        [2, 2, false],
        [3, 0, false],
        [3, 1, true],
        [50, 0, false],
        [50, 5, true],
    ])(
        '%s visible, %s verified: listed is %s',
        async (count, proven, listed) => {
            repoMock.listStoreSitemapEntries.mockResolvedValue([
                {
                    site: 'example.com',
                    coupon_count: count,
                    indexability_count: count,
                    proven_count: proven,
                    last_updated: d('2026-09-01T00:00:00Z'),
                },
            ])
            const urls = storeUrlsOf(await renderSitemap())
            expect(urls.includes(`${ORIGIN}/coupons/example.com`)).toBe(listed)
        },
    )

    it('counts verified codes across every slug folded into one base', async () => {
        // 2 + 1 visible = 3, 0 + 1 verified = 1: past the bar only together.
        repoMock.listStoreSitemapEntries.mockResolvedValue([
            {
                site: 'us.example.com',
                coupon_count: 2,
                indexability_count: 2,
                proven_count: 0,
                last_updated: d('2026-09-01T00:00:00Z'),
            },
            {
                site: 'example.com',
                coupon_count: 1,
                indexability_count: 1,
                proven_count: 1,
                last_updated: d('2026-09-01T00:00:00Z'),
            },
        ])
        expect(storeUrlsOf(await renderSitemap())).toContain(
            `${ORIGIN}/coupons/example.com`,
        )
    })
})

describe('sitemap.ts — A–Z store directory pages', () => {
    it('lists the directory index (weekly, 0.8) and ONLY the letter pages that have stores (weekly, 0.6), bucketed from the same collapsed entries', async () => {
        repoMock.listStoreSitemapEntries.mockResolvedValue([
            {
                site: 'athleta.gap.com',
                coupon_count: 7,
                indexability_count: 7,
                proven_count: 7,
                last_updated: d('2026-09-01T00:00:00Z'),
            },
            {
                site: 'brooklinen.com',
                coupon_count: 9,
                indexability_count: 9,
                proven_count: 9,
                last_updated: d('2026-09-05T00:00:00Z'),
            },
            {
                site: '123ink.ca',
                coupon_count: 25,
                indexability_count: 25,
                proven_count: 25,
                last_updated: d('2026-09-05T00:00:00Z'),
            },
            // Not stores / not indexable — must not create a letter page.
            {
                site: 'co.uk',
                coupon_count: 50,
                indexability_count: 50,
                proven_count: 50,
                last_updated: d('2026-09-01T00:00:00Z'),
            },
            {
                site: 'zero-codes.com',
                coupon_count: 0,
                indexability_count: 0,
                proven_count: 0,
                last_updated: d('2026-09-01T00:00:00Z'),
            },
        ])

        const entries = await renderSitemap()
        const urls = urlsOf(entries)

        const index = entries.find(e => e.url === `${ORIGIN}/coupons/stores`)
        expect(index).toBeDefined()
        expect(index?.changeFrequency).toBe('weekly')
        expect(index?.priority).toBe(0.8)

        // athleta.gap.com folds to gap.com → g; brooklinen.com → b; 123ink.ca → 0-9.
        for (const letter of ['0-9', 'b', 'g']) {
            const page = entries.find(
                e => e.url === `${ORIGIN}/coupons/stores/${letter}`,
            )
            expect(page, `missing letter page ${letter}`).toBeDefined()
            expect(page?.changeFrequency).toBe('weekly')
            expect(page?.priority).toBe(0.6)
        }
        // co.uk is not a store and zero-codes.com is not indexable: no c / z.
        expect(urls).not.toContain(`${ORIGIN}/coupons/stores/c`)
        expect(urls).not.toContain(`${ORIGIN}/coupons/stores/z`)
        // Exactly index + 3 letters.
        expect(
            urls.filter(u => u.startsWith(`${ORIGIN}/coupons/stores`)),
        ).toHaveLength(4)
        // Never a paged URL — page 2+ is noindex.
        expect(urls.some(u => u.includes('?page='))).toBe(false)
        // Directory pages never invent a lastModified.
        expect(index?.lastModified).toBeUndefined()

        // The store entries themselves are unchanged by the addition.
        expect(storeUrlsOf(entries)).toEqual([
            `${ORIGIN}/coupons/123ink.ca`,
            `${ORIGIN}/coupons/brooklinen.com`,
            `${ORIGIN}/coupons/gap.com`,
        ])
    })
})
