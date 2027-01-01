import { couponBadge } from '@/lib/coupons'
import {
    getVisibleCoupon,
    listCoupons,
    listStoreCoupons,
} from '@/lib/couponsRepo'
import {
    STORES_THAT_ACCEPT_ANY_CODE,
    shopperStatus,
} from '@/lib/unprovenStores'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// STAND-IN database: answers every coupon read with `rows`, every count with one row.
let rows: Record<string, unknown>[] = []
vi.mock('@/lib/prisma', () => ({
    default: {
        $queryRaw: ({ sql }: { sql: string }) =>
            Promise.resolve(
                sql.includes('AS ids')
                    ? [{ ids: rows.map(r => r.id), total: rows.length }]
                    : sql.includes('LIMIT') || sql.includes('WHERE id IN (')
                      ? rows
                      : [
                            {
                                total: rows.length,
                                count: rows.length,
                                percent_off_codes: 0,
                                best_percent_off: null,
                                fixed_amount_codes: 0,
                                proven_codes: rows.length,
                                indexability_count: 0,
                                open_checks: 0,
                                was_open_recently: false,
                                last_updated: null,
                            },
                        ],
            ),
    },
}))

const row = (site: string, status = 'valid') => ({
    id: '1',
    code: 'SAVE10',
    site,
    title: '10% off everything',
    description: 'Ten percent off',
    rating: 0,
    discount_type: 'PERCENTAGE',
    discount_amount: 10,
    expiry: null,
    expired: false,
    timesUsed: 0,
    status,
    verificationMessage: null,
    newCustomersOnly: false,
    minimumOrder: null,
    minimumOrderCurrency: null,
    isSupplier: true,
    lastRealTryAt: null,
    lastRealTryResult: null,
})

beforeEach(() => {
    rows = []
})

describe('a store that also accepted a made-up code', () => {
    it.each(STORES_THAT_ACCEPT_ANY_CODE)(
        '%s: an accepted code reads as unverified',
        store => {
            expect(shopperStatus(store, 'valid')).toBe('unknown')
            expect(shopperStatus(`WWW.${store}`, 'valid')).toBe('unknown')
        },
    )

    // Some of their codes passed a check in the store's own cart API, or took
    // money off in an earlier one. At movavi.com and zgallerie.com every code
    // was checked again and took money off (2026-12-30).
    it.each([
        'beginningboutique.com',
        'ford.com',
        'hellofresh.com',
        'movavi.com',
        'petcarerx.com',
        'spirithalloween.com',
        'wearewild.com',
        'zgallerie.com',
    ])('%s keeps its badges: not every code there is unproven', store => {
        expect(shopperStatus(store, 'valid')).toBe('valid')
    })

    it('leaves every other store and every other status alone', () => {
        expect(shopperStatus('example.com', 'valid')).toBe('valid')
        expect(shopperStatus('notlacoste.com', 'valid')).toBe('valid')
        expect(shopperStatus('lacoste.com', 'product_restriction')).toBe(
            'product_restriction',
        )
    })

    it('the store page shows no Verified badge, and still counts the codes for its index verdict', async () => {
        rows = [row('lacoste.com')]
        const { coupons, facts } = await listStoreCoupons('lacoste.com', 20)
        expect(coupons[0]?.code).toBe('SAVE10')
        const badge = couponBadge(coupons[0]!.status, null, Date.now(), null)
        expect(badge?.label).toBe('Unverified')
        expect(facts.provenCodes).toBe(1)
    })

    it('the API list (extension, agents) and the single code say the same', async () => {
        rows = [row('lacoste.com')]
        const list = await listCoupons({ limit: 10, skip: 0 })
        expect(list.coupons[0]?.status).toBe('unknown')
        expect((await getVisibleCoupon('1'))?.status).toBe('unknown')
    })

    it('a code at a store that refuses made-up codes keeps its badge', async () => {
        rows = [row('example.com')]
        const { coupons } = await listStoreCoupons('example.com', 20)
        expect(coupons[0]?.status).toBe('valid')
    })
})
