import { evaluateStorePageIndexability } from '@/lib/seo/storeIndexability'
import { STORES_KEPT_OPEN } from '@/lib/seo/storesKeptOpen'
import { resolveStoreDomain } from '@/lib/storeDomain'
import { describe, expect, it } from 'vitest'

// No store page leaves Google because its last green mark had no proof (2026-12-27).
const verdict = (
    base: string,
    visibleCouponCount: number,
    provenCouponCount: number,
) =>
    evaluateStorePageIndexability({
        base,
        visibleCouponCount,
        provenCouponCount,
    }).indexable

describe('stores kept open without a proven code', () => {
    it('stay open when the last proven code goes', () => {
        for (const base of STORES_KEPT_OPEN)
            expect(verdict(base, 3, 0), base).toBe(true)
    })

    it('still need three codes', () => {
        expect(verdict('lulus.com', 2, 0)).toBe(false)
        expect(verdict('lulus.com', 0, 0)).toBe(false)
    })

    it('are the only ones: the bar is the same for every other store', () => {
        expect(verdict('gap.com', 41, 0)).toBe(false)
        expect(verdict('gap.com', 41, Number.NaN)).toBe(false)
        expect(verdict('gap.com', 41, 1)).toBe(true)
    })

    it('are named the way the page and the sitemap name a store', () => {
        for (const base of STORES_KEPT_OPEN)
            expect(resolveStoreDomain(base), base).toBe(base)
    })
})
