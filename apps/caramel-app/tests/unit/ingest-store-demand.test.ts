import { GET } from '@/app/api/ingest/store-demand/route'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Unit pins for GET /api/ingest/store-demand: the ingest bearer gate
// (fail-closed when INGEST_API_KEY is unset), query validation, the wire shape
// the coupons pipeline consumes, and the int8 COUNT coercion. The SQL itself
// runs for real in tests/integration/store-demand.itest.ts.
//
// ANNOUNCED FAKE: prisma.$queryRaw returns canned rows shaped like the raw
// driver's output (COUNT as bigint/string).
const { envMock, queryRaw } = vi.hoisted(() => ({
    envMock: { INGEST_API_KEY: undefined as string | undefined },
    queryRaw: vi.fn(),
}))
vi.mock('@/lib/env', () => ({ env: envMock }))
vi.mock('@/lib/prisma', () => ({ default: { $queryRaw: queryRaw } }))

const KEY = 'test-ingest-key-demand'
const bearer = { authorization: `Bearer ${KEY}` }

function req(query = '', headers: Record<string, string> = {}) {
    return new NextRequest(`http://localhost/api/ingest/store-demand${query}`, {
        method: 'GET',
        headers,
    })
}

beforeEach(() => {
    envMock.INGEST_API_KEY = KEY
    queryRaw.mockReset()
    queryRaw.mockResolvedValue([
        {
            site: 'shop-a.example',
            shoppers: BigInt(12),
            failed: '40',
            worked: BigInt(0),
        },
        {
            site: 'shop-b.example',
            shoppers: '7',
            failed: BigInt(60),
            worked: 2,
        },
    ])
})

describe('GET /api/ingest/store-demand', () => {
    it('no bearer → 401 and nothing is read', async () => {
        const res = await GET(req())
        expect(res.status).toBe(401)
        expect(queryRaw).not.toHaveBeenCalled()
    })

    it('INGEST_API_KEY unset → refuses even a bearer (fail-closed)', async () => {
        envMock.INGEST_API_KEY = undefined
        const res = await GET(req('', bearer))
        expect(res.status).not.toBe(200)
        expect(queryRaw).not.toHaveBeenCalled()
    })

    it.each(['?days=0', '?days=91', '?days=abc', '?limit=0', '?limit=5001'])(
        'bad query %s → 422',
        async q => {
            const res = await GET(req(q, bearer))
            expect(res.status).toBe(422)
            expect(queryRaw).not.toHaveBeenCalled()
        },
    )

    it('returns the stores with counts coerced to numbers', async () => {
        const res = await GET(req('?days=30', bearer))
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({
            stores: [
                { site: 'shop-a.example', shoppers: 12, failed: 40, worked: 0 },
                { site: 'shop-b.example', shoppers: 7, failed: 60, worked: 2 },
            ],
        })
    })

    it('a row missing its site is a drift and does not reach the wire', async () => {
        queryRaw.mockResolvedValue([
            { site: null, shoppers: 1, failed: 1, worked: 0 },
        ])
        const res = await GET(req('', bearer))
        expect(res.status).toBeGreaterThanOrEqual(500)
    })
})
