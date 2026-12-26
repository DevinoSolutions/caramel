// POST /api/ingest/last-real-tries: who may call it and what it accepts. What it
// writes is proven on a real Postgres (tests/integration/last-real-tries.itest.ts).
import { POST } from '@/app/api/ingest/last-real-tries/route'
import { LAST_REAL_TRIES_MAX_ROWS } from '@/lib/catalog/lastRealTries'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { envMock, queryRaw } = vi.hoisted(() => ({
    envMock: { INGEST_API_KEY: undefined as string | undefined },
    queryRaw: vi.fn(),
}))
vi.mock('@/lib/env', () => ({ env: envMock }))
vi.mock('@/lib/prisma', () => ({ default: { $queryRaw: queryRaw } }))

const KEY = 'test-ingest-key-last-real-tries'
// Exactly as the pipeline sends it (caramel-coupons
// tests/test_backfill_last_real_try.py pins the same row).
const ROW = {
    id: '81234',
    site: 'acme.example',
    code: 'SAVE10',
    at: '2026-12-20T09:30:00.123456+00:00',
    result: 'works',
}

const post = (body: unknown, authorization = `Bearer ${KEY}`) =>
    POST(
        new NextRequest('http://localhost/api/ingest/last-real-tries', {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization },
            body: JSON.stringify(body),
        }),
    )

beforeEach(() => {
    envMock.INGEST_API_KEY = KEY
    queryRaw.mockReset()
    queryRaw.mockResolvedValue([{ found: 1, same: 1, changed: 1 }])
})

describe('POST /api/ingest/last-real-tries', () => {
    it('refuses a wrong bearer, and any bearer while the key is unset', async () => {
        expect((await post({ rows: [ROW] }, 'Bearer nope')).status).toBe(401)
        envMock.INGEST_API_KEY = undefined
        expect((await post({ rows: [ROW] })).status).not.toBe(200)
        expect(queryRaw).not.toHaveBeenCalled()
    })

    it.each([
        ['no rows', []],
        ['no site', [{ ...ROW, site: undefined }]],
        ['no code', [{ ...ROW, code: undefined }]],
        ['no date', [{ ...ROW, at: null }]],
        ['a date without its offset', [{ ...ROW, at: '2026-12-20T09:30:00' }]],
        ['another result', [{ ...ROW, result: 'unknown' }]],
        [
            'too many rows',
            Array.from({ length: LAST_REAL_TRIES_MAX_ROWS + 1 }, () => ROW),
        ],
    ])('%s → 422 and nothing is written', async (_label, rows) => {
        expect((await post({ rows })).status).toBe(422)
        expect(queryRaw).not.toHaveBeenCalled()
    })

    it('says what became of every id', async () => {
        queryRaw.mockResolvedValue([{ found: 4, same: 3, changed: 2 }])
        const rows = ['1', '2', '3', '4', '5'].map(id => ({ ...ROW, id }))
        const res = await post({ rows })
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({
            ok: true,
            received: 5,
            changed: 2,
            unchanged: 1,
            otherCoupon: 1,
            notFound: 1,
        })
    })
})
