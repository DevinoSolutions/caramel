import { listStoreCoupons, listStoreSitemapEntries } from '@/lib/couponsRepo'
import {
    STORE_SITEMAP_ROW_LIMIT,
    collapseStoreRows,
} from '@/lib/seo/sitemapStores'
import { evaluateStorePageIndexability } from '@/lib/seo/storeIndexability'
import { listRecentlyOpenStorePages } from '@/lib/seo/storePageOpenings'
import { resolveStoreDomain } from '@/lib/storeDomain'
import { describe, expect, it } from 'vitest'

// Real prisma + live Postgres (:28005), like coupons-read.itest.ts. For every
// site in the catalog: the sitemap lists its canonical base exactly when the
// store page's own read says the page is indexable (not noindex).
//
// ebay.com is skipped: ingest-catalog.itest.ts transiently inserts and
// deletes ebay.com coupons, which can change its counts between the two
// reads below.

describe('sitemap / store page indexability parity (real pg :28005)', () => {
    it('lists a store in the sitemap exactly when its page is not noindex', async () => {
        const rows = await listStoreSitemapEntries(STORE_SITEMAP_ROW_LIMIT)
        expect(rows.length, 'the sitemap read hit its row cap').toBeLessThan(
            STORE_SITEMAP_ROW_LIMIT,
        )
        const inSitemap = new Set(
            collapseStoreRows(rows, await listRecentlyOpenStorePages()).map(
                e => e.base,
            ),
        )
        const bases = new Set<string>()
        for (const row of rows) {
            const base = resolveStoreDomain(row.site)
            if (base && base !== 'ebay.com') bases.add(base)
        }
        expect(bases.size).toBeGreaterThan(0)

        const disagreements: string[] = []
        for (const base of bases) {
            const { facts, total } = await listStoreCoupons(base, 1)
            const indexable = evaluateStorePageIndexability({
                base,
                visibleCouponCount: facts.indexabilityCodes,
                provenCouponCount: facts.provenCodes,
                shownCouponCount: total,
                wasOpenRecently: facts.pageWasOpen,
            }).indexable
            if (indexable !== inSitemap.has(base)) {
                disagreements.push(
                    `${base}: page indexable=${indexable}, in sitemap=${inSitemap.has(base)}`,
                )
            }
        }
        expect(disagreements).toEqual([])
    })
})
