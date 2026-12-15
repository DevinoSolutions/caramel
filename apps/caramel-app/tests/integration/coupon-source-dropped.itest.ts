import { applySourceListing } from '@/lib/catalog/sourceListing'
import { listCoupons, listStoreCoupons } from '@/lib/couponsRepo'
import prisma from '@/lib/prisma'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Codes every coupon site stopped listing, run for REAL against a live migrated
// Postgres. Inside the unverified tier, a code a site still lists goes before
// one every site dropped a month or more ago; the extension's store listing
// leaves a code out only when it is BOTH dropped AND refused by a shopper's
// try; the store page keeps every code. The drop date arrives through the
// update-only POST /api/ingest/source-listing engine (applySourceListing).
//
// Private site + id range (988200xxx), removed afterwards.

const SITE = 'source-dropped.example'
const DAY = 24 * 60 * 60 * 1000

type Fixture = {
    id: string
    status: string
    rating: number
    droppedDaysAgo: number | null
    refused: boolean
}

const FIXTURES: Fixture[] = [
    // listed, unrefused, lowest rating: still before every dropped code
    {
        id: '988200001',
        status: 'pending',
        rating: 1,
        droppedDaysAgo: null,
        refused: false,
    },
    // dropped long ago, never refused: ordered last, still listed for the extension
    {
        id: '988200002',
        status: 'pending',
        rating: 5,
        droppedDaysAgo: 60,
        refused: false,
    },
    // dropped long ago AND refused: the only one the extension listing leaves out
    {
        id: '988200003',
        status: 'pending',
        rating: 5,
        droppedDaysAgo: 60,
        refused: true,
    },
    // refused but still listed: a refusal alone never removes a code
    {
        id: '988200004',
        status: 'pending',
        rating: 4,
        droppedDaysAgo: null,
        refused: true,
    },
    // dropped only ten days ago and refused: not dropped long enough, stays
    {
        id: '988200005',
        status: 'retry',
        rating: 3,
        droppedDaysAgo: 10,
        refused: true,
    },
    // proven and dropped long ago and refused: a verdict outranks a listing
    {
        id: '988200006',
        status: 'valid',
        rating: 2,
        droppedDaysAgo: 60,
        refused: true,
    },
]
const IDS = FIXTURES.map(f => f.id)

async function cleanup() {
    await prisma.couponSignal.deleteMany({ where: { couponId: { in: IDS } } })
    await prisma.coupon.deleteMany({ where: { id: { in: IDS } } })
}

beforeAll(async () => {
    await cleanup()
    const now = Date.now()
    for (const f of FIXTURES) {
        await prisma.coupon.create({
            data: {
                id: f.id,
                code: `DROP${f.id}`,
                site: SITE,
                title: `Source-dropped fixture ${f.id}`,
                description: 'fixture',
                rating: f.rating,
                status: f.status,
                updatedAt: new Date(now - DAY),
            },
        })
        if (f.refused) {
            await prisma.couponSignal.create({
                data: {
                    couponId: f.id,
                    failCount: 3,
                    failWeight: 1,
                    lastFailedAt: new Date(now - DAY),
                },
            })
        }
    }
    const result = await applySourceListing({
        rows: [
            ...FIXTURES.map(f => ({
                id: f.id,
                droppedSince:
                    f.droppedDaysAgo === null
                        ? null
                        : new Date(now - f.droppedDaysAgo * DAY).toISOString(),
            })),
            // An id the catalog does not hold is ignored, never inserted.
            { id: '988200999', droppedSince: new Date(now).toISOString() },
        ],
    })
    expect(result).toEqual({ received: 7, changed: 4 })
})

afterAll(async () => {
    await cleanup()
    await prisma.$disconnect()
})

describe('a re-keyed coupon gets its own source listing (real pg, T-27546)', () => {
    // The pushed id 988200020 holds a different coupon here; the pipeline's
    // coupon lives under a re-keyed id with supplier_id = 988200020.
    const HOLDER = '988200020'
    const REKEYED = '1999999999000020'
    const both = [HOLDER, REKEYED]
    afterAll(async () => {
        await prisma.coupon.deleteMany({ where: { id: { in: both } } })
    })

    it('updates the re-keyed row and leaves the coupon holding the pushed id alone', async () => {
        await prisma.coupon.deleteMany({ where: { id: { in: both } } })
        for (const [id, supplierId] of [
            [HOLDER, null],
            [REKEYED, HOLDER],
        ] as const) {
            await prisma.coupon.create({
                data: {
                    id,
                    code: `REKEY${id}`,
                    site: SITE,
                    title: `Re-keyed fixture ${id}`,
                    description: 'fixture',
                    status: 'pending',
                    supplierId,
                },
            })
        }
        const dropped = new Date('2026-11-01T00:00:00Z')

        const result = await applySourceListing({
            rows: [{ id: HOLDER, droppedSince: dropped.toISOString() }],
        })

        expect(result).toEqual({ received: 1, changed: 1 })
        const rows = await prisma.coupon.findMany({
            where: { id: { in: both } },
            select: { id: true, sourceDroppedAt: true },
        })
        expect(
            Object.fromEntries(rows.map(r => [r.id, r.sourceDroppedAt])),
        ).toEqual({ [HOLDER]: null, [REKEYED]: dropped })
    })
})

describe('codes every coupon site dropped (real pg)', () => {
    it('the ingest engine is update-only and idempotent', async () => {
        expect(await prisma.coupon.count({ where: { id: '988200999' } })).toBe(
            0,
        )
        const again = await applySourceListing({
            rows: [{ id: '988200001', droppedSince: null }],
        })
        expect(again).toEqual({ received: 1, changed: 0 })
    })

    it('the store page keeps every code and orders dropped ones after listed ones inside the unverified tier', async () => {
        const { coupons } = await listStoreCoupons(SITE, 20)

        expect(coupons.map(c => c.id)).toEqual([
            '988200006', // proven: its tier leads whatever the sources say
            '988200001', // listed, unrefused
            '988200004', // listed, refused
            '988200005', // dropped only 10 days ago: not yet "dropped", refused
            '988200002', // dropped 60 days ago, unrefused
            '988200003', // dropped 60 days ago, refused
        ])
    })

    it('the extension store listing leaves out only the code both dropped and refused, in the list and the count', async () => {
        const { coupons, total } = await listCoupons({
            baseSite: SITE,
            limit: 20,
            skip: 0,
        })

        expect(coupons.map(c => c.id)).toEqual([
            '988200006',
            '988200001',
            '988200004',
            '988200005',
            '988200002',
        ])
        expect(total).toBe(5)
    })

    it('a site listing the code again brings it back', async () => {
        await applySourceListing({
            rows: [{ id: '988200003', droppedSince: null }],
        })
        const { coupons } = await listCoupons({
            baseSite: SITE,
            limit: 20,
            skip: 0,
        })

        expect(coupons.map(c => c.id)).toContain('988200003')
    })
})
