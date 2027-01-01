import { GET } from '@/app/api/ingest/shopper-outcomes/route'
import prisma from '@/lib/prisma'
import { readShopperOutcomes } from '@/lib/shopperOutcomes'
import { NextRequest } from 'next/server'
import {
    afterAll,
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest'

// The shopper-outcomes read run for REAL against the migrated local Postgres:
// the coupon_reports aggregate, the window, the signed-in-only filter and the
// int8 COUNT coercion through the zod row parse. The unit suite can't see any
// of that.
//
// The read is table-wide, so this suite measures a DELTA: it reads the totals,
// adds its own rows, reads again and compares the difference. Other suites'
// rows in the window then cannot move the result. Private namespace: coupon ids
// 999000701..702 and two `*@shopper-outcomes-itest.com` users, deleted after
// every test (their reports go with them, ON DELETE CASCADE).
const { envMock } = vi.hoisted(() => ({
    envMock: {} as Record<string, unknown>,
}))
vi.mock('@/lib/env', async importOriginal => {
    const actual = await importOriginal<typeof import('@/lib/env')>()
    Object.assign(envMock, actual.env, {
        INGEST_API_KEY: 'test-ingest-key-outcomes',
    })
    return { ...actual, env: envMock }
})

const IDS = ['999000701', '999000702']
const EMAILS = ['a@shopper-outcomes-itest.com', 'b@shopper-outcomes-itest.com']
const DAY = 24 * 60 * 60 * 1000

async function cleanup() {
    await prisma.couponReport.deleteMany({
        where: { couponId: { in: IDS } },
    })
    await prisma.user.deleteMany({ where: { email: { in: EMAILS } } })
    await prisma.coupon.deleteMany({ where: { id: { in: IDS } } })
}

async function seed() {
    for (const id of IDS) {
        await prisma.coupon.create({
            data: {
                id,
                code: `OUTCOME-${id}`,
                site: 'shop.shopper-outcomes-itest.com',
                title: 'shopper outcomes itest',
                description: 'synthetic',
                status: 'pending',
            },
        })
    }
    const [a, b] = await Promise.all(
        EMAILS.map(email =>
            prisma.user.create({
                data: { email, name: 'Outcomes', emailVerified: true },
                select: { id: true },
            }),
        ),
    )
    const now = Date.now()
    const at = (ageMs: number) => new Date(now - ageMs)
    await prisma.couponReport.createMany({
        data: [
            // A: a failure and a win at the same shop on the same day (ONE try,
            // won), then a failure on another day (a second try, lost).
            {
                couponId: IDS[1],
                userId: a.id,
                outcome: 'failed',
                createdAt: at(DAY),
            },
            {
                couponId: IDS[0],
                userId: a.id,
                outcome: 'worked',
                createdAt: at(DAY),
            },
            {
                couponId: IDS[1],
                userId: a.id,
                outcome: 'failed',
                createdAt: at(2 * DAY),
            },
            // B: two failures inside 7 days, one win 10 days ago.
            {
                couponId: IDS[0],
                userId: b.id,
                outcome: 'failed',
                createdAt: at(DAY),
            },
            {
                couponId: IDS[1],
                userId: b.id,
                outcome: 'failed',
                createdAt: at(3 * DAY),
            },
            {
                couponId: IDS[1],
                userId: b.id,
                outcome: 'worked',
                createdAt: at(10 * DAY),
            },
            // Anonymous rows are never written by the route; one here must not count.
            {
                couponId: IDS[0],
                userId: null,
                outcome: 'worked',
                createdAt: at(DAY),
            },
        ],
    })
}

beforeEach(cleanup)
afterEach(cleanup)
afterAll(async () => {
    await prisma.$disconnect()
})

function delta(
    after: Awaited<ReturnType<typeof readShopperOutcomes>>,
    before: Awaited<ReturnType<typeof readShopperOutcomes>>,
) {
    return {
        worked: after.signedIn.worked - before.signedIn.worked,
        failed: after.signedIn.failed - before.signedIn.failed,
        shoppersWithAWin:
            after.signedIn.shoppersWithAWin - before.signedIn.shoppersWithAWin,
        shoppersReporting:
            after.signedIn.shoppersReporting -
            before.signedIn.shoppersReporting,
        tries: after.signedIn.tries - before.signedIn.tries,
        triesWithAWin:
            after.signedIn.triesWithAWin - before.signedIn.triesWithAWin,
    }
}

describe('readShopperOutcomes against real Postgres', () => {
    it('counts signed-in reports by outcome inside the window', async () => {
        const before = await readShopperOutcomes({ days: 7 })
        await seed()
        const after = await readShopperOutcomes({ days: 7 })
        expect(after.days).toBe(7)
        expect(delta(after, before)).toEqual({
            worked: 1,
            failed: 4,
            shoppersWithAWin: 1,
            shoppersReporting: 2,
            // A on two days, B on two days; only A's first day had a win.
            tries: 4,
            triesWithAWin: 1,
        })
    })

    it('a wider window reaches the 10-day-old win', async () => {
        const before = await readShopperOutcomes({ days: 30 })
        await seed()
        const after = await readShopperOutcomes({ days: 30 })
        expect(delta(after, before)).toEqual({
            worked: 2,
            failed: 4,
            shoppersWithAWin: 2,
            shoppersReporting: 2,
            tries: 5,
            triesWithAWin: 2,
        })
    })
})

describe('GET /api/ingest/shopper-outcomes', () => {
    it('serves the aggregate behind the ingest bearer, with no ids on the wire', async () => {
        await seed()
        const res = await GET(
            new NextRequest(
                'http://localhost/api/ingest/shopper-outcomes?days=7',
                {
                    headers: {
                        authorization: 'Bearer test-ingest-key-outcomes',
                    },
                },
            ),
        )
        expect(res.status).toBe(200)
        const text = await res.text()
        expect(Object.keys(JSON.parse(text))).toEqual(['days', 'signedIn'])
        for (const id of IDS) expect(text).not.toContain(id)
        expect(text).not.toContain('shopper-outcomes-itest.com')
    })
})
