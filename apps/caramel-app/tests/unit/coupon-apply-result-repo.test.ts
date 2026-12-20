import { beforeEach, describe, expect, it, vi } from 'vitest'

// couponsRepo.readCouponMerchant: the one read behind `coupon_apply_result`'s
// `merchant_id` and `source`. MOCK (announced): the client's $queryRaw returns
// canned rows; what is pinned is the composed SQL (a primary-key read of the
// store and the shopper-submitted flag, the id bound as a parameter) and the
// row-to-answer mapping. The statement itself runs against Postgres only in the
// integration suite.
const { queryRawMock } = vi.hoisted(() => ({
    queryRawMock: vi.fn(
        async (_q: {
            sql: string
            values: unknown[]
        }): Promise<unknown[]> => [],
    ),
}))
vi.mock('@/lib/prisma', () => ({ default: { $queryRaw: queryRawMock } }))

import { readCouponMerchant } from '@/lib/couponsRepo'

beforeEach(() => {
    queryRawMock.mockReset()
})

describe('readCouponMerchant', () => {
    it('reads the store and the shopper-submitted flag by coupon id, bound as a parameter', async () => {
        queryRawMock.mockResolvedValue([
            { merchantId: 'shop.example', shared: false },
        ])
        await readCouponMerchant('42')
        const query = queryRawMock.mock.calls[0]![0]
        expect(query.values).toEqual(['42'])
        expect(query.sql).toContain('FROM coupons WHERE id =')
        expect(query.sql).toContain('site AS "merchantId"')
        expect(query.sql).toContain('submission_source IS NOT NULL')
        // Never the code column.
        expect(query.sql).not.toMatch(/\bcode\b/)
    })

    it('answers catalog for a supplier row and shared for a shopper-submitted one', async () => {
        queryRawMock.mockResolvedValueOnce([
            { merchantId: 'shop.example', shared: false },
        ])
        expect(await readCouponMerchant('42')).toEqual({
            merchantId: 'shop.example',
            source: 'catalog',
        })
        queryRawMock.mockResolvedValueOnce([
            { merchantId: 'shop.example', shared: true },
        ])
        expect(await readCouponMerchant('43')).toEqual({
            merchantId: 'shop.example',
            source: 'shared',
        })
    })

    it('answers null for an id that is not a catalog row, or a row with no store', async () => {
        queryRawMock.mockResolvedValueOnce([])
        expect(await readCouponMerchant('999')).toBeNull()
        queryRawMock.mockResolvedValueOnce([
            { merchantId: null, shared: false },
        ])
        expect(await readCouponMerchant('44')).toBeNull()
    })
})
