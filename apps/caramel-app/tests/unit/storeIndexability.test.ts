import {
    evaluateStorePageIndexability,
    MIN_INDEXABLE_COUPONS,
    MIN_INDEXABLE_PROVEN_COUPONS,
} from '@/lib/seo/storeIndexability'
import { resolveStoreDomain } from '@/lib/storeDomain'
import { describe, expect, it } from 'vitest'

// Pins THE store-page indexability policy — the single function the sitemap
// (via sitemapStores.ts) and the page's generateMetadata both consult. Cases
// are the real prod shapes from the 2026-09-11 GSC audit
// (caramel-artifact/seo-2026-09-11/audit-findings.md §Sitemap), fed through
// the real resolveStoreDomain so the test proves the whole slug→verdict path.

describe('evaluateStorePageIndexability — a real store past the thin-page bar is indexable', () => {
    it.each([
        ['gap.com', 41],
        ['roborock.com', 16],
        ['pandora.net', 58],
        ['enasco.com', 3],
    ])('%s with %d coupons → indexable, reason null', (base, count) => {
        expect(
            evaluateStorePageIndexability({
                base,
                visibleCouponCount: count,
                provenCouponCount: count,
            }),
        ).toEqual({ indexable: true, reason: null })
    })

    it('pins the bar: 3 visible coupons, at least 1 verified', () => {
        expect(MIN_INDEXABLE_COUPONS).toBe(3)
        expect(MIN_INDEXABLE_PROVEN_COUPONS).toBe(1)
    })
})

describe('evaluateStorePageIndexability — below the bar → thin (noindex, follow, not in the sitemap)', () => {
    it.each([
        // [visible, proven, why it is thin]
        [1, 1, 'one code is not a page'],
        [2, 2, 'two codes is not a page'],
        [3, 0, 'three codes, none verified'],
        [50, 0, 'fifty codes, none verified'],
        [3, Number.NaN, 'an unmeasured proven count never counts as verified'],
    ])(
        'visible %s, proven %s (%s) → not indexable, reason thin',
        (visible, proven) => {
            expect(
                evaluateStorePageIndexability({
                    base: 'kickscrew.com',
                    visibleCouponCount: visible,
                    provenCouponCount: proven,
                }),
            ).toEqual({ indexable: false, reason: 'thin' })
        },
    )

    it('exactly at the bar is indexable (3 visible, 1 verified)', () => {
        expect(
            evaluateStorePageIndexability({
                base: 'kickscrew.com',
                visibleCouponCount: 3,
                provenCouponCount: 1,
            }),
        ).toEqual({ indexable: true, reason: null })
    })

    it('no-coupons and not-a-store still win over thin', () => {
        expect(
            evaluateStorePageIndexability({
                base: 'kickscrew.com',
                visibleCouponCount: 0,
                provenCouponCount: 0,
            }).reason,
        ).toBe('no-coupons')
        expect(
            evaluateStorePageIndexability({
                base: '',
                visibleCouponCount: 9,
                provenCouponCount: 9,
            }).reason,
        ).toBe('not-a-store')
    })
})

describe('evaluateStorePageIndexability — zero visible coupons → no-coupons', () => {
    it.each([0, -1, Number.NaN])(
        'count %s → not indexable, reason no-coupons',
        count => {
            expect(
                evaluateStorePageIndexability({
                    base: 'example.com',
                    visibleCouponCount: count,
                    provenCouponCount: count,
                }),
            ).toEqual({ indexable: false, reason: 'no-coupons' })
        },
    )
})

describe('evaluateStorePageIndexability — a slug that names no store → not-a-store', () => {
    it.each([null, undefined, '', '   '])(
        'base %s → not indexable, reason not-a-store (even with coupons)',
        base => {
            expect(
                evaluateStorePageIndexability({
                    base,
                    visibleCouponCount: 50,
                    provenCouponCount: 50,
                }),
            ).toEqual({ indexable: false, reason: 'not-a-store' })
        },
    )

    it.each([
        // The one non-domain slug the served sitemap carried.
        'dhl.com-us-en-home.html',
        // Bare public suffixes — the 2026-08-05 "co.uk store" incident.
        'co.uk',
        'com.au',
        // Reserved / unregistrable TLD (the e2e soft-404 probe slug).
        'no-coupons-here-zz.example',
    ])(
        'resolveStoreDomain(%s) is null, so the policy says not-a-store',
        slug => {
            const base = resolveStoreDomain(slug)
            expect(base).toBeNull()
            expect(
                evaluateStorePageIndexability({
                    base,
                    visibleCouponCount: 12,
                    provenCouponCount: 12,
                }),
            ).toEqual({ indexable: false, reason: 'not-a-store' })
        },
    )
})

describe('evaluateStorePageIndexability — the canonical base is what gets judged, never the raw slug', () => {
    it.each([
        ['athleta.gap.com', 'gap.com'],
        ['au.shein.com', 'shein.com'],
        ['Brooklinen.com', 'brooklinen.com'],
        ['eNasco.com', 'enasco.com'],
        ['www.codecademy.com', 'codecademy.com'],
    ])('%s resolves to %s and that base is indexable', (slug, expected) => {
        const base = resolveStoreDomain(slug)
        expect(base).toBe(expected)
        expect(
            evaluateStorePageIndexability({
                base,
                visibleCouponCount: 3,
                provenCouponCount: 1,
            }).indexable,
        ).toBe(true)
    })
})
