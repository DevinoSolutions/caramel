import { GET } from '@/app/api/ingest/store-demand/route'
import prisma from '@/lib/prisma'
import { listStoreDemand } from '@/lib/storeDemand'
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

// The store-demand read run for REAL against the migrated local
// Postgres. It pins the coupon_signal_reporters JOIN coupons aggregate, the
// int8 COUNT coercion through the zod row parse, the time window and the
// busiest-first order. The unit suite can't see any of that.
//
// Private namespace: ids 999000601..604 on two `*.store-demand-itest.com` sites
// that no seed row or other suite touches; deleted after every test.
const { envMock } = vi.hoisted(() => ({
    envMock: {} as Record<string, unknown>,
}))
vi.mock('@/lib/env', async importOriginal => {
    const actual = await importOriginal<typeof import('@/lib/env')>()
    Object.assign(envMock, actual.env, {
        INGEST_API_KEY: 'test-ingest-key-demand',
    })
    return { ...actual, env: envMock }
})

const BUSY = 'busy.store-demand-itest.com'
const QUIET = 'quiet.store-demand-itest.com'
const IDS = ['999000601', '999000602', '999000603', '999000604']
const DAY = 24 * 60 * 60 * 1000

async function cleanup() {
    await prisma.couponSignalReporter.deleteMany({
        where: { couponId: { in: IDS } },
    })
    await prisma.coupon.deleteMany({ where: { id: { in: IDS } } })
}

async function report(
    couponId: string,
    outcome: string,
    reporterHash: string,
    ageMs: number,
) {
    await prisma.couponSignalReporter.create({
        data: {
            couponId,
            outcome,
            reporterHash,
            weight: 1,
            lastAt: new Date(Date.now() - ageMs),
        },
    })
}

beforeEach(async () => {
    await cleanup()
    const rows: Array<[string, string]> = [
        [IDS[0], BUSY],
        [IDS[1], BUSY],
        [IDS[2], QUIET],
        [IDS[3], QUIET],
    ]
    for (const [id, site] of rows) {
        await prisma.coupon.create({
            data: {
                id,
                code: `DEMAND-${id}`,
                site,
                title: 'store demand itest',
                description: 'synthetic',
                status: 'pending',
            },
        })
    }
    // BUSY: 3 distinct shoppers (one reports on both codes), 3 failed + 1 worked.
    await report(IDS[0], 'failed', 'h-a', DAY)
    await report(IDS[1], 'failed', 'h-a', DAY)
    await report(IDS[0], 'failed', 'h-b', 2 * DAY)
    await report(IDS[1], 'worked', 'h-c', 3 * DAY)
    // QUIET: 1 shopper in the window, 1 outside it (40 days old).
    await report(IDS[2], 'failed', 'h-d', DAY)
    await report(IDS[3], 'failed', 'h-e', 40 * DAY)
})
afterEach(cleanup)
afterAll(async () => {
    await prisma.$disconnect()
})

function mine<T extends { site: string }>(rows: T[]): T[] {
    return rows.filter(r => r.site.endsWith('.store-demand-itest.com'))
}

describe('listStoreDemand against real Postgres', () => {
    it('counts distinct shoppers per site, busiest first, inside the window', async () => {
        const rows = mine(await listStoreDemand({ days: 30, limit: 5000 }))
        expect(rows).toEqual([
            { site: BUSY, shoppers: 3, failed: 3, worked: 1 },
            { site: QUIET, shoppers: 1, failed: 1, worked: 0 },
        ])
    })

    it('a wider window reaches the 40-day-old report', async () => {
        const rows = mine(await listStoreDemand({ days: 60, limit: 5000 }))
        expect(rows.find(r => r.site === QUIET)).toEqual({
            site: QUIET,
            shoppers: 2,
            failed: 2,
            worked: 0,
        })
    })
})

describe('GET /api/ingest/store-demand', () => {
    it('serves the aggregate behind the ingest bearer, with no reporter ids on the wire', async () => {
        const res = await GET(
            new NextRequest(
                'http://localhost/api/ingest/store-demand?days=30&limit=5000',
                {
                    headers: { authorization: 'Bearer test-ingest-key-demand' },
                },
            ),
        )
        expect(res.status).toBe(200)
        const body = (await res.json()) as {
            stores: Array<Record<string, unknown>>
        }
        const busy = body.stores.find(s => s.site === BUSY)
        expect(busy).toEqual({ site: BUSY, shoppers: 3, failed: 3, worked: 1 })
        expect(JSON.stringify(body)).not.toContain('h-a')
    })
})
