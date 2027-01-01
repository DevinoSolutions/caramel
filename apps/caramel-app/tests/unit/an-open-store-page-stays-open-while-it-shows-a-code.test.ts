import { collapseStoreRows, storesMeetingTheBar } from '@/lib/seo/sitemapStores'
import { evaluateStorePageIndexability } from '@/lib/seo/storeIndexability'
import { describe, expect, it } from 'vitest'

const verdict = (
    visibleCouponCount: number,
    provenCouponCount: number,
    wasOpenRecently: boolean,
    shownCouponCount = visibleCouponCount,
) =>
    evaluateStorePageIndexability({
        base: 'a-new-store.com',
        visibleCouponCount,
        provenCouponCount,
        shownCouponCount,
        wasOpenRecently,
    })

describe('a store page that was open stays open', () => {
    it('when its last verified code goes, and when fewer than three codes are left', () => {
        expect(verdict(12, 0, true).indexable).toBe(true)
        expect(verdict(2, 1, true).indexable).toBe(true)
        expect(verdict(1, 0, true).indexable).toBe(true)
    })

    it('until it shows no code: old copies the page leaves out do not count', () => {
        expect(verdict(0, 0, true)).toEqual({
            indexable: false,
            reason: 'no-coupons',
        })
        expect(verdict(4, 0, true, 0)).toEqual({
            indexable: false,
            reason: 'thin',
        })
    })

    it('and a store on the kept-open list needs only a visible code, shown or not', () => {
        expect(
            evaluateStorePageIndexability({
                base: 'nealsyardremedies.com',
                visibleCouponCount: 10,
                provenCouponCount: 0,
                shownCouponCount: 0,
            }).indexable,
        ).toBe(true)
    })

    it('while a page that was not open still needs three codes, one of them verified', () => {
        expect(verdict(12, 0, false).indexable).toBe(false)
        expect(verdict(2, 2, false).indexable).toBe(false)
        expect(verdict(3, 1, false).indexable).toBe(true)
    })
})

describe('the sitemap follows the same rule', () => {
    const row = (site: string, count: number, proven: number) => ({
        site,
        coupon_count: count,
        indexability_count: count,
        proven_count: proven,
        last_updated: new Date('2026-12-30T00:00:00Z'),
    })
    const rows = [
        row('opens-now.com', 2, 1),
        row('www.opens-now.com', 1, 0),
        row('shop.was-open.com', 1, 0),
        row('never-open.com', 9, 0),
    ]

    it('lists a page that was open, counted over its subdomains', () => {
        const bases = (open: string[]) =>
            collapseStoreRows(rows, new Set(open)).map(entry => entry.base)
        expect(bases(['was-open.com'])).toEqual([
            'opens-now.com',
            'was-open.com',
        ])
        expect(bases([])).toEqual(['opens-now.com'])
    })

    it('notes only pages that meet the bar by themselves, so nothing stays open for ever', () => {
        expect(storesMeetingTheBar(rows)).toEqual(['opens-now.com'])
    })
})
