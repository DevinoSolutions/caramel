import { applyCatalogRows } from '@/lib/catalog/applyCatalogRows'
import type { IngestCatalogPayload } from '@/lib/catalog/ingestSchemas'
import { listCoupons, listStoreCoupons } from '@/lib/couponsRepo'
import prisma from '@/lib/prisma'
import { STORES_THAT_ACCEPT_ANY_CODE } from '@/lib/unprovenStores'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

// T-28514: when a code was last really tried in the shop, from the catalog push
// to the store page's read, for REAL against a live migrated Postgres. Private
// site + id range (988286xxx), removed afterwards.

type IngestCoupon = IngestCatalogPayload['coupons'][number]

const SITE = 'last-real-try-28514.com'
const ID = '988286001'
const OTHER = '988286002'
const TRIED = new Date('2026-12-10T08:15:30.000Z')
const WORKED = {
    last_real_try_at: TRIED,
    last_real_try_result: 'works',
} as const

function coupon(day: number, over: Partial<IngestCoupon> = {}): IngestCoupon {
    return {
        id: ID,
        code: 'TRY10',
        site: SITE,
        title: '10% off',
        description: 'd',
        rating: 5,
        discount_type: 'PERCENTAGE',
        discount_amount: 10,
        expiry: null,
        expired: false,
        times_used: 0,
        last_time_used: null,
        status: 'unknown',
        verification_message: null,
        updated_at: new Date(Date.UTC(2026, 11, day, 12)),
        ...over,
    }
}

async function push(
    coupons: IngestCoupon[],
    options: Partial<IngestCatalogPayload> = {},
) {
    const result = await applyCatalogRows({
        coupons,
        storeConfigs: [],
        sources: [],
        force: true,
        ...options,
    })
    expect(result.gated).toBe(false)
}

const cleanup = () =>
    prisma.coupon.deleteMany({ where: { code: { startsWith: 'TRY10' } } })

const readTry = async (id = ID, site = SITE) =>
    (await listStoreCoupons(site, 20)).lastRealTries.get(id)

const stored = () =>
    prisma.coupon.findUniqueOrThrow({
        where: { id: ID },
        select: { lastRealTryAt: true, lastRealTryResult: true },
    })

beforeEach(cleanup)

afterAll(async () => {
    await cleanup()
    await prisma.$disconnect()
})

describe('the last real try of a code (real pg)', () => {
    it('is stored on a new code and on a known one, with its own date', async () => {
        await push([coupon(20, WORKED)])
        expect(await readTry()).toEqual({ at: TRIED, result: 'works' })

        const refusedAt = new Date('2026-12-21T07:00:00.000Z')
        await push([
            coupon(21, {
                last_real_try_at: refusedAt,
                last_real_try_result: 'refused',
            }),
        ])
        expect(await readTry()).toEqual({ at: refusedAt, result: 'refused' })
    })

    it('a push without an opinion (an older pipeline) keeps the stored one, and never makes one up', async () => {
        await push([coupon(20)])
        expect(await stored()).toEqual({
            lastRealTryAt: null,
            lastRealTryResult: null,
        })
        await push([coupon(21, WORKED)])
        await push([coupon(22, { status: 'failed' })])
        expect(await readTry()).toEqual({ at: TRIED, result: 'works' })
    })

    it('an equally new push fills it in, an older one changes nothing', async () => {
        await push([coupon(20)])
        await push([coupon(20, WORKED)])
        expect(await readTry()).toEqual({ at: TRIED, result: 'works' })
        await push([
            coupon(19, { last_real_try_at: null, last_real_try_result: null }),
        ])
        expect(await readTry()).toEqual({ at: TRIED, result: 'works' })
    })

    it('null for both takes it back, and leaves plain NULLs', async () => {
        const none = { last_real_try_at: null, last_real_try_result: null }
        await push([coupon(20, none)])
        expect(await stored()).toEqual({
            lastRealTryAt: null,
            lastRealTryResult: null,
        })
        await push([coupon(21, WORKED)])
        await push([coupon(22, none)])
        expect(await stored()).toEqual({
            lastRealTryAt: null,
            lastRealTryResult: null,
        })
    })

    it('a different code under the same id gets nothing, and re-keyed it keeps its own', async () => {
        await push([coupon(20, WORKED)])
        const other = coupon(21, {
            code: 'TRY10B',
            last_real_try_at: new Date('2026-12-20T00:00:00.000Z'),
            last_real_try_result: 'refused',
        })
        await push([other])
        expect(await readTry()).toEqual({ at: TRIED, result: 'works' })

        await push([other], { insertOnly: true, reassignCollidingIds: true })
        const { coupons, lastRealTries } = await listStoreCoupons(SITE, 20)
        const rekeyed = coupons.find(c => c.code === 'TRY10B')
        expect(lastRealTries.get(rekeyed!.id)?.result).toBe('refused')
        expect(await readTry()).toEqual({ at: TRIED, result: 'works' })
    })

    it('names only codes that have one, and "works" nowhere a shop takes any code', async () => {
        const site = STORES_THAT_ACCEPT_ANY_CODE[0]!
        await push([
            coupon(20, WORKED),
            coupon(20, { id: OTHER, code: 'TRY10C' }),
        ])
        const page = await listStoreCoupons(SITE, 20)
        expect(page.coupons).toHaveLength(2)
        expect([...page.lastRealTries.keys()]).toEqual([ID])

        await push([coupon(20, { id: OTHER, code: 'TRY10D', site, ...WORKED })])
        expect(await readTry(OTHER, site)).toBeUndefined()
    })

    it('puts nothing on the rows: the store page and GET /api/coupons keep one shape', async () => {
        await push([coupon(20, WORKED)])
        const [page, api] = await Promise.all([
            listStoreCoupons(SITE, 20),
            listCoupons({ baseSite: SITE, limit: 20, skip: 0 }),
        ])
        expect(page.coupons).toEqual(api.coupons)
        expect(Object.keys(api.coupons[0]!).join()).not.toMatch(/realTry/i)
    })
})
