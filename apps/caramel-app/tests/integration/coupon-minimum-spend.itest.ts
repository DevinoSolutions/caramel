import { applyCatalogRows } from '@/lib/catalog/applyCatalogRows'
import type { IngestCatalogPayload } from '@/lib/catalog/ingestSchemas'
import { MINIMUM_SPEND_STATUS, PROVEN_COUPON_STATUSES } from '@/lib/coupons'
import { listRecentlyWorkedCoupons, listStoreCoupons } from '@/lib/couponsRepo'
import prisma from '@/lib/prisma'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

// T-28514: a proven minimum spend, from the catalog push to the store page's
// read, for REAL against a live migrated Postgres. The code counts as proven
// (order, thin-page count) only while its minimum is stored, and every read
// names that minimum. Private site + id range (988285xxx), removed afterwards.

type IngestCoupon = IngestCatalogPayload['coupons'][number]

const SITE = 'minimum-spend-28514.com'
const PROVEN = '988285001'
const UNPROVEN = '988285002'
const PENDING = '988285003'
const IDS = [PROVEN, UNPROVEN, PENDING]
const FROM_30 = { minimum_order: 30, minimum_order_currency: 'GBP' }

function coupon(id: string, over: Partial<IngestCoupon> = {}): IngestCoupon {
    return {
        id,
        code: `MIN${id}`,
        site: SITE,
        title: '5% off',
        description: 'd',
        rating: 5,
        discount_type: 'PERCENTAGE',
        discount_amount: 5,
        expiry: null,
        expired: false,
        times_used: 0,
        last_time_used: null,
        status: MINIMUM_SPEND_STATUS,
        verification_message: null,
        updated_at: new Date('2026-12-20T12:00:00.000Z'),
        ...over,
    }
}

async function push(...coupons: IngestCoupon[]) {
    const result = await applyCatalogRows({
        coupons,
        storeConfigs: [],
        sources: [],
        force: true,
    })
    expect(result.gated).toBe(false)
}

async function cleanup() {
    await prisma.couponSignal.deleteMany({ where: { couponId: { in: IDS } } })
    await prisma.coupon.deleteMany({ where: { id: { in: IDS } } })
}

beforeEach(async () => {
    await cleanup()
    await push(
        coupon(PENDING, { status: 'pending' }),
        coupon(UNPROVEN),
        coupon(PROVEN, { rating: 1, ...FROM_30 }),
    )
})

afterAll(async () => {
    await cleanup()
    await prisma.$disconnect()
})

const read = async (id: string) => {
    const { coupons, facts } = await listStoreCoupons(SITE, 20)
    return { row: coupons.find(c => c.id === id), coupons, facts }
}

describe('a proven minimum spend (real pg)', () => {
    it('leads the list, counts as proven and carries its minimum; the same status without proof does not', async () => {
        const { row, coupons, facts } = await read(PROVEN)
        expect(coupons[0]?.id).toBe(PROVEN)
        expect(facts.provenCodes).toBe(1)
        expect(row).toMatchObject({
            title: '5% off from £30',
            minimumOrder: 30,
            minimumOrderCurrency: 'GBP',
        })
        expect(coupons.find(c => c.id === UNPROVEN)).toMatchObject({
            title: '5% off',
            minimumOrder: null,
            minimumOrderCurrency: null,
        })
    })

    it('a newer push without the fields clears the proof', async () => {
        await push(
            coupon(PROVEN, {
                updated_at: new Date('2026-12-21T12:00:00.000Z'),
            }),
        )
        const { row, facts } = await read(PROVEN)
        expect(facts.provenCodes).toBe(0)
        expect(row).toMatchObject({ title: '5% off', minimumOrder: null })
    })

    it('is not kept on a code whose new verdict is another status', async () => {
        await push(
            coupon(PROVEN, {
                ...FROM_30,
                status: [...PROVEN_COUPON_STATUSES][0]!,
                updated_at: new Date('2026-12-21T12:00:00.000Z'),
            }),
        )
        const { row, facts } = await read(PROVEN)
        expect(facts.provenCodes).toBe(1)
        expect(row).toMatchObject({ title: '5% off', minimumOrder: null })
    })

    it('a code that just worked carries its minimum too', async () => {
        await prisma.couponSignal.create({
            data: { couponId: PROVEN, lastWorkedAt: new Date() },
        })
        const rows = await listRecentlyWorkedCoupons(50)
        expect(rows.find(c => c.id === PROVEN)).toMatchObject({
            title: '5% off from £30',
            minimumOrder: 30,
            minimumOrderCurrency: 'GBP',
        })
    })
})
