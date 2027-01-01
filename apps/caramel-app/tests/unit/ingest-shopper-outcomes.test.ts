import { GET } from '@/app/api/ingest/shopper-outcomes/route'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Unit pins for GET /api/ingest/shopper-outcomes: the ingest bearer gate
// (fail-closed when INGEST_API_KEY is unset), query validation, the wire shape
// the coupons pipeline's daily email reads, and the int8 COUNT coercion. The
// SQL itself runs for real in tests/integration/shopper-outcomes.itest.ts.
//
// ANNOUNCED FAKE: prisma.$queryRaw returns canned rows shaped like the raw
// driver's output (COUNT as bigint/string).
const { envMock, queryRaw } = vi.hoisted(() => ({
    envMock: { INGEST_API_KEY: undefined as string | undefined },
    queryRaw: vi.fn(),
}))
vi.mock('@/lib/env', () => ({ env: envMock }))
vi.mock('@/lib/prisma', () => ({ default: { $queryRaw: queryRaw } }))

const KEY = 'test-ingest-key-outcomes'
const bearer = { authorization: `Bearer ${KEY}` }

function req(query = '', headers: Record<string, string> = {}) {
    return new NextRequest(
        `http://localhost/api/ingest/shopper-outcomes${query}`,
        { method: 'GET', headers },
    )
}

beforeEach(() => {
    envMock.INGEST_API_KEY = KEY
    queryRaw.mockReset()
    queryRaw.mockResolvedValue([
        {
            worked: BigInt(18),
            failed: '885',
            shoppers_with_a_win: 15,
            shoppers_reporting: BigInt(131),
            tries: BigInt(160),
            tries_with_a_win: '16',
        },
    ])
})

describe('GET /api/ingest/shopper-outcomes', () => {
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

    it.each(['?days=0', '?days=91', '?days=abc', '?days=1.5'])(
        'bad query %s → 422',
        async q => {
            const res = await GET(req(q, bearer))
            expect(res.status).toBe(422)
            expect(queryRaw).not.toHaveBeenCalled()
        },
    )

    it('defaults to 7 days and returns signed-in counts coerced to numbers', async () => {
        const res = await GET(req('', bearer))
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({
            days: 7,
            signedIn: {
                worked: 18,
                failed: 885,
                shoppersWithAWin: 15,
                shoppersReporting: 131,
                tries: 160,
                triesWithAWin: 16,
            },
        })
    })

    it('echoes an explicit window', async () => {
        const res = await GET(req('?days=30', bearer))
        expect(((await res.json()) as { days: number }).days).toBe(30)
    })

    it('a missing column is a drift and never reaches the wire as 0', async () => {
        queryRaw.mockResolvedValue([
            { worked: 1, failed: 2, shoppers_reporting: 3 },
        ])
        const res = await GET(req('', bearer))
        expect(res.status).toBeGreaterThanOrEqual(500)
    })
})
