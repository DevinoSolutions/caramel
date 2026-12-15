// POST /api/ingest/source-listing: the pipeline's "which codes do the coupon
// sites still list" push. Bearer-gated, validated, UPDATE-ONLY, idempotent.
import { POST } from '@/app/api/ingest/source-listing/route'
import { SOURCE_LISTING_MAX_ROWS } from '@/lib/catalog/sourceListing'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { envMock, executeRaw } = vi.hoisted(() => ({
    envMock: { INGEST_API_KEY: undefined as string | undefined },
    executeRaw: vi.fn(),
}))
vi.mock('@/lib/env', () => ({ env: envMock }))
vi.mock('@/lib/prisma', () => ({ default: { $executeRaw: executeRaw } }))

const KEY = 'test-ingest-key-source-listing'
const bearer = { authorization: `Bearer ${KEY}` }

function req(body: unknown, headers: Record<string, string> = bearer) {
    return new NextRequest('http://localhost/api/ingest/source-listing', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
    })
}

beforeEach(() => {
    envMock.INGEST_API_KEY = KEY
    executeRaw.mockReset()
    executeRaw.mockResolvedValue(1)
})

describe('POST /api/ingest/source-listing', () => {
    it('no bearer → 401 and nothing is written', async () => {
        const res = await POST(
            req({ rows: [{ id: '1', droppedSince: null }] }, {}),
        )
        expect(res.status).toBe(401)
        expect(executeRaw).not.toHaveBeenCalled()
    })

    it('INGEST_API_KEY unset → refuses even a bearer (fail-closed)', async () => {
        envMock.INGEST_API_KEY = undefined
        const res = await POST(req({ rows: [{ id: '1', droppedSince: null }] }))
        expect(res.status).not.toBe(200)
        expect(executeRaw).not.toHaveBeenCalled()
    })

    it.each([
        ['no rows', { rows: [] }],
        ['a non-numeric id', { rows: [{ id: 'abc', droppedSince: null }] }],
        [
            'a date that is not ISO',
            { rows: [{ id: '1', droppedSince: 'yesterday' }] },
        ],
        ['a missing droppedSince', { rows: [{ id: '1' }] }],
        [
            'too many rows',
            {
                rows: Array.from(
                    { length: SOURCE_LISTING_MAX_ROWS + 1 },
                    (_, i) => ({
                        id: String(i + 1),
                        droppedSince: null,
                    }),
                ),
            },
        ],
    ])('%s → 422 and nothing is written', async (_label, body) => {
        const res = await POST(req(body))
        expect(res.status).toBe(422)
        expect(executeRaw).not.toHaveBeenCalled()
    })

    it('writes only through a guarded UPDATE: never an INSERT, and an unchanged value is not rewritten', async () => {
        executeRaw.mockResolvedValue(2)
        const res = await POST(
            req({
                rows: [
                    { id: '11', droppedSince: '2026-05-13T01:40:43Z' },
                    { id: '12', droppedSince: null },
                    { id: '11', droppedSince: '2026-05-14T00:00:00+00:00' },
                ],
            }),
        )
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ ok: true, received: 2, changed: 2 })
        expect(executeRaw).toHaveBeenCalledTimes(1)
        const sql: string = executeRaw.mock.calls[0][0].sql
        expect(sql).toMatch(/^\s*UPDATE coupons AS c/)
        expect(sql).not.toMatch(/INSERT/i)
        expect(sql).toContain(
            'c.source_dropped_at IS DISTINCT FROM t.dropped_since',
        )
        // A pushed id the catalog re-keyed reaches the re-keyed row (T-27546).
        expect(sql).toContain('LEFT JOIN coupons r ON r.supplier_id = v.id')
        // A repeated id: the last row wins, sent once.
        const values: unknown[] = executeRaw.mock.calls[0][0].values
        expect(values.filter(v => v === '11')).toHaveLength(1)
        expect(values).toContainEqual(new Date('2026-05-14T00:00:00Z'))
        expect(values).toContain(null)
    })

    it('splits a large push into bounded UPDATE statements and sums what changed', async () => {
        executeRaw.mockResolvedValue(7)
        const rows = Array.from({ length: 2500 }, (_, i) => ({
            id: String(i + 1),
            droppedSince: null,
        }))
        const res = await POST(req({ rows }))
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({
            ok: true,
            received: 2500,
            changed: 21,
        })
        expect(executeRaw).toHaveBeenCalledTimes(3)
    })
})
