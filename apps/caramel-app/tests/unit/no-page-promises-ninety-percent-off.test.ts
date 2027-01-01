import {
    discountBadgeText,
    promisesImplausiblePercent,
    statedDiscountAmount,
} from '@/lib/coupons'
import { shopperCouponTitle } from '@/lib/couponTitleText'
import { describe, expect, it } from 'vitest'

// Live catalog, 2027-01-01: 1,275 proven codes promised 90 % or more, none of
// them gave it (coupons.ts IMPLAUSIBLE_PERCENT_OFF).

const row = (title: string, discount_amount: number | null) => ({
    title,
    code: 'EXAMPLE15',
    site: 'example.com',
    discount_type: 'PERCENTAGE',
    discount_amount,
})

describe('a promise of 90 % or more', () => {
    it.each([
        ['99% Off Storewide at Example', 99],
        ['99% off Code Code Verified Storewide', 99],
        ['Save up to 95% on your order', 95],
        ['100 % discount', 100],
        ['CODE', 99],
    ])('is not repeated in the title: %j', (title, amount) => {
        expect(shopperCouponTitle(row(title, amount))).toBe(
            'example.com promo code EXAMPLE15',
        )
    })

    it('has no number on the badge', () => {
        const amount = statedDiscountAmount(row('CODE', 99))
        expect(amount).toBeNull()
        expect(discountBadgeText('PERCENTAGE', amount)).toBeNull()
    })
})

describe('everything else stays as it was', () => {
    it.each([
        ['20% Off Storewide at Example', 20],
        ['Save 89% today', 89],
        ['Free shipping on 100% cotton', null],
        ['$990 Off Storewide at Example', null],
        ['1.95% off', 1.95],
    ])('%j', (title, amount) => {
        expect(promisesImplausiblePercent(title)).toBe(false)
        expect(shopperCouponTitle(row(title, amount))).toBe(title)
        expect(statedDiscountAmount(row(title, amount))).toBe(amount)
    })

    it('a fixed amount above 90 is no percentage', () => {
        expect(
            statedDiscountAmount({
                discount_type: 'CASH',
                discount_amount: 100,
            }),
        ).toBe(100)
    })
})
