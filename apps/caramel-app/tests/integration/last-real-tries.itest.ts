import {
    LastRealTriesBodySchema,
    applyLastRealTries,
} from '@/lib/catalog/lastRealTries'
import prisma from '@/lib/prisma'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

// The write behind POST /api/ingest/last-real-tries, for REAL against a live
// migrated Postgres (T-28514). Private site + id range, removed afterwards.

const SITE = 'last-real-tries-28514.com'
const ID = '988287001'
const EXPIRED = '988287002'
const REKEYED = '988287003'
const SUPPLIER_ID = '988287004'
const TRIED = '2026-12-10T08:15:30.123456+00:00'

const cleanup = () => prisma.coupon.deleteMany({ where: { site: SITE } })

/** Every column of every row of the site, as Postgres prints it. */
async function snapshot(): Promise<Map<string, Record<string, unknown>>> {
    const rows = await prisma.$queryRaw<
        { id: string; row: Record<string, unknown> }[]
    >`SELECT id, to_jsonb(c) AS row FROM coupons c WHERE site = ${SITE}`
    return new Map(rows.map(r => [r.id, r.row]))
}

const push = (...rows: object[]) =>
    applyLastRealTries(
        LastRealTriesBodySchema.parse({
            rows: rows.map(row => ({
                id: ID,
                site: SITE,
                code: 'TRIED10',
                at: TRIED,
                result: 'works',
                ...row,
            })),
        }),
    )

beforeEach(async () => {
    await cleanup()
    const common = {
        site: SITE,
        title: '10% off',
        description: 'd',
        rating: 3.5,
        discountType: 'PERCENTAGE',
        discountAmount: 10,
        status: 'valid',
        verificationMessage: 'Applied',
        createdAt: new Date('2026-11-01T00:00:00Z'),
        updatedAt: new Date('2026-12-01T00:00:00Z'),
    }
    await prisma.coupon.createMany({
        data: [
            { ...common, id: ID, code: 'TRIED10' },
            { ...common, id: EXPIRED, code: 'GONE10', expired: true },
            {
                ...common,
                id: REKEYED,
                code: 'KEYED10',
                supplierId: SUPPLIER_ID,
            },
        ],
    })
})

afterAll(async () => {
    await cleanup()
    await prisma.$disconnect()
})

describe('the last real try, written on its own (real pg)', () => {
    it('sets the two columns and leaves every other column of every row as it was', async () => {
        const before = await snapshot()
        expect(
            await push(
                {},
                { id: EXPIRED, code: 'GONE10', result: 'refused' },
                { id: SUPPLIER_ID, code: 'KEYED10' },
            ),
        ).toEqual({
            received: 3,
            changed: 3,
            unchanged: 0,
            otherCoupon: 0,
            notFound: 0,
        })
        const after = await snapshot()

        const at = '2026-12-10T08:15:30.123'
        const tried = (result: string) => ({
            last_real_try_at: at,
            last_real_try_result: result,
        })
        expect(after.get(ID)).toEqual({ ...before.get(ID), ...tried('works') })
        expect(after.get(EXPIRED)).toEqual({
            ...before.get(EXPIRED),
            ...tried('refused'),
        })
        expect(after.get(REKEYED)).toEqual({
            ...before.get(REKEYED),
            ...tried('works'),
        })
        expect(after.get(EXPIRED)?.expired).toBe(true)
        // The comparison covers the whole row, updated_at included.
        expect(Object.keys(before.get(ID)!)).toEqual(
            expect.arrayContaining([
                'updated_at',
                'expired',
                'status',
                'title',
            ]),
        )
    })

    it('an older try never replaces a newer one, and the same push twice changes nothing', async () => {
        await push({})
        const stored = await snapshot()
        const older = { at: '2026-12-09T00:00:00Z', result: 'refused' }
        for (const row of [older, {}]) {
            expect(await push(row)).toMatchObject({ changed: 0, unchanged: 1 })
            expect(await snapshot()).toEqual(stored)
        }
        // Both in one push: the newest wins, whatever the order.
        await push({ at: '2026-12-12T00:00:00Z', result: 'refused' }, older)
        expect((await snapshot()).get(ID)).toMatchObject({
            last_real_try_at: '2026-12-12T00:00:00',
            last_real_try_result: 'refused',
        })
    })

    it('writes nothing where the site or the code is another one, or the id is unknown', async () => {
        const before = await snapshot()
        expect(await push({ code: 'OTHER' })).toMatchObject({
            changed: 0,
            otherCoupon: 1,
        })
        expect(await push({ site: 'other.example' })).toMatchObject({
            changed: 0,
            otherCoupon: 1,
        })
        expect(await push({ id: '988287999' })).toMatchObject({
            changed: 0,
            notFound: 1,
        })
        expect(await snapshot()).toEqual(before)
        // Letter case is no difference, as in the catalog push.
        expect(
            await push({ code: 'tried10', site: SITE.toUpperCase() }),
        ).toMatchObject({ changed: 1 })
    })
})
