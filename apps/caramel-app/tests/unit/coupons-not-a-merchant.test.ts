import { GET } from '@/app/api/coupons/route'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Checkout hosts (shop.app, stripe.com) are not the store being paid. The
// catalog files grab-bag codes for random other merchants under them, so the
// route answers no codes for them, to every client (src/lib/notAMerchantSites.ts).

const { listCouponsMock } = vi.hoisted(() => ({ listCouponsMock: vi.fn() }))
vi.mock('@/lib/couponsRepo', () => ({ listCoupons: listCouponsMock }))
vi.mock('@/lib/couponSignals', () => ({
    attachSignals: async (coupons: unknown[]) => coupons,
}))
vi.mock('@/lib/rateLimit', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/rateLimit')>()),
    checkRateLimit: async () => null,
}))

function get(query: string, origin?: string) {
    return GET(
        new NextRequest(`http://localhost/api/coupons?${query}`, {
            headers: origin ? { origin } : {},
        }),
    )
}

beforeEach(() => {
    listCouponsMock.mockReset()
    listCouponsMock.mockResolvedValue({
        coupons: [{ id: '1', code: 'SAVE10' }],
        total: 1,
    })
})

describe('GET /api/coupons — checkout hosts are not merchants', () => {
    it.each([
        ['shop.app', 'shop.app'],
        ['https://shop.app/checkout/10469048384/cn/abc/en-us', 'shop.app'],
        ['stripe.com', 'stripe.com'],
        ['checkout.stripe.com', 'stripe.com'],
        ['https://checkout.stripe.com/c/pay/cs_live_abc', 'stripe.com'],
        ['buy.stripe.com', 'stripe.com'],
        ['STRIPE.COM', 'stripe.com'],
    ])('answers no codes for %s', async (site, host) => {
        for (const origin of [
            'chrome-extension://abcdefghijklmnop',
            undefined,
        ]) {
            const res = await get(
                `site=${encodeURIComponent(site)}&limit=20`,
                origin,
            )
            expect(res.status).toBe(200)
            expect(await res.json()).toEqual({
                coupons: [],
                page: 1,
                limit: 20,
                total: 0,
                hasMore: false,
            })
            expect(res.headers.get('X-Caramel-Not-A-Merchant')).toBe(host)
        }
        expect(listCouponsMock).not.toHaveBeenCalled()
    })

    it.each(['shopify.com', 'shopapp.com', 'stripe-shop.com', 'bombas.com'])(
        'still serves a real store (%s)',
        async site => {
            const res = await get(`site=${site}`)
            expect((await res.json()).coupons).toHaveLength(1)
            expect(res.headers.get('X-Caramel-Not-A-Merchant')).toBeNull()
            expect(listCouponsMock).toHaveBeenCalledTimes(1)
        },
    )

    it('leaves a request with no site untouched', async () => {
        const res = await get('limit=10')
        expect((await res.json()).coupons).toHaveLength(1)
    })
})
