// @vitest-environment jsdom
import CouponCard from '@/components/coupons/coupon-card'
import { RecentlyWorkedCouponsList } from '@/components/RecentlyWorkedCouponsStrip'
import { IngestCatalogPayloadSchema } from '@/lib/catalog/ingestSchemas'
import {
    couponBadge,
    MINIMUM_SPEND_STATUS,
    minimumSpendText,
} from '@/lib/coupons'
import { shopperCouponTitle } from '@/lib/couponTitleText'
import type { Coupon } from '@/types/coupon'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// T-28514: a code that works only from a minimum spend is proven ONLY together
// with that minimum. Every text that calls it verified, and every title, must
// name the minimum; without the proof nothing changes for such a code.

vi.mock('sonner', () => ({ toast: { success: vi.fn(), info: vi.fn() } }))
afterEach(cleanup)

const NOW = Date.parse('2026-12-23T12:00:00.000Z')
const JUST_NOW = new Date(NOW - 60_000).toISOString()
const FROM_30 = { minimumOrder: 30, minimumOrderCurrency: 'GBP' }

const titleRow = {
    title: '5% off',
    code: 'BODY45',
    site: 'bulk.com',
    discount_type: 'PERCENTAGE',
    discount_amount: 5,
}

const card: Coupon = {
    id: '1',
    code: 'BODY45',
    site: 'bulk.com',
    title: '5% off from £30',
    description: '',
    rating: 4,
    discount_type: 'PERCENTAGE',
    discount_amount: 5,
    expiry: null,
    expired: false,
    timesUsed: 0,
    status: MINIMUM_SPEND_STATUS,
}

describe('minimumSpendText', () => {
    it.each([
        [30, 'GBP', '£30'],
        [30, 'USD', '$30'],
        [49.9, 'EUR', '€49.90'],
    ])('%s %s reads %s', (minimumOrder, minimumOrderCurrency, text) => {
        expect(minimumSpendText({ minimumOrder, minimumOrderCurrency })).toBe(
            text,
        )
    })

    it('says nothing unless both the amount and the currency are there', () => {
        expect(minimumSpendText({})).toBeNull()
        expect(
            minimumSpendText({ minimumOrder: 30, minimumOrderCurrency: null }),
        ).toBeNull()
        expect(
            minimumSpendText({
                minimumOrder: null,
                minimumOrderCurrency: 'GBP',
            }),
        ).toBeNull()
    })
})

describe('the title names a proven minimum', () => {
    it('continues a title that ends in "off"', () => {
        expect(shopperCouponTitle({ ...titleRow, ...FROM_30 })).toBe(
            '5% off from £30',
        )
    })

    it('adds it in brackets to any other title', () => {
        expect(
            shopperCouponTitle({
                ...titleRow,
                ...FROM_30,
                title: 'Save 5% on protein',
            }),
        ).toBe('Save 5% on protein (from £30)')
    })

    it('leaves the title alone without a proven minimum', () => {
        expect(shopperCouponTitle(titleRow)).toBe('5% off')
    })
})

describe('the badge names a proven minimum', () => {
    it('is Verified with the minimum, and a recent success does not drop it', () => {
        for (const lastWorkedAt of [null, JUST_NOW])
            expect(
                couponBadge(MINIMUM_SPEND_STATUS, lastWorkedAt, NOW, '£30'),
            ).toMatchObject({ label: '✓ Verified from £30', tier: 'green' })
    })

    it('stays Unverified for the same status without the proof', () => {
        expect(couponBadge(MINIMUM_SPEND_STATUS, null, NOW)).toMatchObject({
            label: 'Unverified',
            tier: 'grey',
        })
    })

    it('shows on the coupon card', () => {
        render(
            <CouponCard coupon={{ ...card, ...FROM_30 }} index={0} now={NOW} />,
        )
        expect(screen.getByText('✓ Verified from £30')).toBeTruthy()
        expect(screen.getByText('5% off from £30')).toBeTruthy()
        expect(screen.queryByText('✓ Verified')).toBeNull()
    })

    it('shows on the "Codes that just worked" tile', () => {
        render(
            <RecentlyWorkedCouponsList
                now={NOW}
                coupons={[
                    {
                        id: '1',
                        code: 'BODY45',
                        title: '5% off from £30',
                        storeDomain: 'bulk.com',
                        discountType: 'PERCENTAGE',
                        discountAmount: 5,
                        minimumSpend: '£30',
                        lastWorkedAt: JUST_NOW,
                    },
                ]}
            />,
        )
        expect(screen.getByText('✓ Verified from £30')).toBeTruthy()
        expect(screen.queryByText('✓ Verified')).toBeNull()
    })
})

describe('the ingest fields', () => {
    const push = (extra: Record<string, unknown>) =>
        IngestCatalogPayloadSchema.safeParse({
            coupons: [
                {
                    id: '1',
                    code: 'BODY45',
                    site: 'bulk.com',
                    title: '5% off',
                    description: '',
                    rating: 0,
                    discount_type: 'PERCENTAGE',
                    discount_amount: 5,
                    expiry: null,
                    expired: false,
                    times_used: 0,
                    last_time_used: null,
                    status: MINIMUM_SPEND_STATUS,
                    verification_message: null,
                    updated_at: '2026-12-23T12:00:00.000Z',
                    ...extra,
                },
            ],
            storeConfigs: [],
            sources: [],
        }).success

    it('accepts a push with both, with neither, or with nulls', () => {
        expect(push({ minimum_order: 30, minimum_order_currency: 'GBP' })).toBe(
            true,
        )
        expect(push({})).toBe(true)
        expect(
            push({ minimum_order: null, minimum_order_currency: null }),
        ).toBe(true)
    })

    it.each([
        { minimum_order: 30 },
        { minimum_order_currency: 'GBP' },
        { minimum_order: 0, minimum_order_currency: 'GBP' },
        { minimum_order: 30, minimum_order_currency: '£' },
    ])('refuses %o', extra => {
        expect(push(extra)).toBe(false)
    })
})
