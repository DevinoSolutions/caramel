import { applyCatalogRows } from '@/lib/catalog/applyCatalogRows'
import {
    IngestCatalogPayloadSchema,
    type IngestCatalogPayload,
} from '@/lib/catalog/ingestSchemas'
import {
    REASSIGNED_COUPON_ID_CEILING,
    REASSIGNED_COUPON_ID_FLOOR,
    REASSIGNED_COUPON_ID_SEQUENCE,
    isReassignedCouponId,
} from '@/lib/catalog/reassignedCouponIds'
import { SHOPPER_COUPON_ID_FLOOR } from '@/lib/shopperCoupons'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Pins `reassignCollidingIds` (T-27546). The 2026-08-08 seed gave the catalog
// ids 1..103514 from the dev coupons DB, and the prod pipeline re-minted ids
// from 74351, so a pipeline id in that band can hold a DIFFERENT coupon here.
// The identity guard skips such a row (skippedIdMismatch), which kept codes off
// their store pages for good: prod 2026-12-15, 727 still-listed codes the
// pipeline had sent were refused that way, 568 of them listed nowhere else in
// the catalog. With the flag, an insert-only push inserts such a coupon under a
// fresh id from the reserved range and answers which id it got; the stored row
// is never touched. Same mocking pattern as applyCatalogRows-insert-only, with
// the reads answered per query from an in-memory catalog.

type Captured = { sql: string; values: unknown[] }
type CatalogRow = {
    id: string
    site: string | null
    code: string
    expired: boolean
    status: string
    updated_at: Date
    new_customers_only: boolean | null
}

const { txMock, captured, state } = vi.hoisted(() => {
    const captured: Captured[] = []
    const state = {
        catalog: [] as CatalogRow[],
        visibleCount: 100,
        nextId: BigInt('1000000000000000'),
        minted: 0,
    }
    const txMock = {
        $queryRaw: vi.fn(async (arg: Captured) => {
            captured.push({ sql: arg.sql, values: arg.values })
            if (arg.sql.includes('FROM coupons WHERE id IN')) {
                const ids = new Set(arg.values.map(String))
                return state.catalog.filter(r => ids.has(r.id))
            }
            if (arg.sql.includes('AS v(key, site, code_key)')) {
                const found: Array<{ key: string; id: string }> = []
                for (let i = 0; i < arg.values.length; i += 3) {
                    const [key, site, codeKey] = arg.values.slice(i, i + 3)
                    for (const r of state.catalog) {
                        if (r.site === site && r.code.toLowerCase() === codeKey)
                            found.push({ key: String(key), id: r.id })
                    }
                }
                return found
            }
            if (arg.sql.includes('nextval(')) {
                const n = Number(arg.values[1])
                const out: Array<{ id: string }> = []
                for (let i = 0; i < n; i++) {
                    out.push({ id: String(state.nextId) })
                    state.nextId += BigInt(1)
                    state.minted++
                }
                return out
            }
            throw new Error(`unexpected $queryRaw: ${arg.sql.slice(0, 80)}`)
        }),
        coupon: { count: vi.fn(async () => state.visibleCount) },
        $executeRaw: vi.fn(async (arg: Captured) => {
            captured.push({ sql: arg.sql, values: arg.values })
            return 1
        }),
    }
    return { txMock, captured, state }
})

vi.mock('@/lib/prisma', () => ({
    default: {
        $transaction: (fn: (tx: typeof txMock) => Promise<unknown>) =>
            fn(txMock),
    },
}))

type IngestCoupon = IngestCatalogPayload['coupons'][number]

const TUPLE_WIDTH = 17
const ID_AT = 0
const CODE_AT = 1
const SITE_AT = 2

const SCRAPED_AT = new Date('2026-12-14T20:29:21.827Z')
const SEEDED_AT = new Date('2026-08-08T10:00:00.000Z')
const FIRST_NEW_ID = '1000000000000000'

function pending(
    id: string,
    site: string,
    code: string,
    overrides: Partial<IngestCoupon> = {},
): IngestCoupon {
    return {
        id,
        code,
        site,
        title: `t-${id}`,
        description: 'd',
        rating: 0,
        discount_type: null,
        discount_amount: null,
        expiry: null,
        expired: false,
        times_used: 0,
        last_time_used: null,
        status: 'pending',
        verification_message: null,
        updated_at: SCRAPED_AT,
        ...overrides,
    }
}

function row(id: string, site: string, code: string): CatalogRow {
    return {
        id,
        site,
        code,
        expired: false,
        status: 'pending',
        updated_at: SEEDED_AT,
        new_customers_only: null,
    }
}

function push(coupons: IngestCoupon[], reassign = true) {
    const payload: IngestCatalogPayload = {
        coupons,
        storeConfigs: [],
        sources: [],
        force: false,
        insertOnly: true,
    }
    if (reassign) payload.reassignCollidingIds = true
    return applyCatalogRows(payload)
}

function written(): Array<{ id: unknown; code: unknown; site: unknown }> {
    const out: Array<{ id: unknown; code: unknown; site: unknown }> = []
    for (const w of captured.filter(c =>
        c.sql.includes('INSERT INTO coupons'),
    )) {
        for (let i = 0; i < w.values.length; i += TUPLE_WIDTH) {
            out.push({
                id: w.values[i + ID_AT],
                code: w.values[i + CODE_AT],
                site: w.values[i + SITE_AT],
            })
        }
    }
    return out
}

let warn: ReturnType<typeof vi.spyOn>
let info: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    captured.length = 0
    state.catalog = []
    state.visibleCount = 100
    state.nextId = BigInt(FIRST_NEW_ID)
    state.minted = 0
    txMock.$queryRaw.mockClear()
    txMock.$executeRaw.mockClear()
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    info = vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
    warn.mockRestore()
    info.mockRestore()
})

describe('applyCatalogRows reassignCollidingIds - a code whose id holds another coupon still reaches its store page', () => {
    it('inserts the coupon under a fresh reserved id and never writes the row that holds its pushed id', async () => {
        // prod shape: the seed row 100056 is a different store's code.
        state.catalog = [row('100056', 'vitabiotics.com', 'GPN10')]

        const result = await push([pending('100056', 'udemy.com', 'NEWYEAR')])

        expect(result.gated).toBe(false)
        expect(result.coupons).toMatchObject({
            inserted: 1,
            updated: 0,
            skippedIdMismatch: 0,
            skippedExisting: 0,
            reassigned: 1,
            skippedIdMismatchIds: [],
            reassignedIds: [{ id: '100056', catalogId: FIRST_NEW_ID }],
        })
        expect(written()).toEqual([
            { id: FIRST_NEW_ID, code: 'NEWYEAR', site: 'udemy.com' },
        ])
        // A plain INSERT: no ON CONFLICT clause can turn it into an update.
        const insert = captured.find(c => c.sql.includes('INSERT INTO coupons'))
        expect(insert?.sql).not.toContain('ON CONFLICT')
    })

    it('leaves a coupon the catalog already lists under another id where it is (no duplicate)', async () => {
        state.catalog = [
            row('100056', 'vitabiotics.com', 'GPN10'),
            row('211001', 'udemy.com', 'newyear'),
        ]

        const result = await push([pending('100056', 'udemy.com', 'NEWYEAR')])

        expect(result.coupons).toMatchObject({
            inserted: 0,
            reassigned: 0,
            skippedIdMismatch: 1,
            skippedIdMismatchIds: ['100056'],
            reassignedIds: [],
        })
        expect(written()).toEqual([])
        expect(state.minted).toBe(0)
    })

    it('is idempotent: the same push again inserts nothing and answers the same catalog id', async () => {
        state.catalog = [row('100056', 'vitabiotics.com', 'GPN10')]
        const first = await push([pending('100056', 'udemy.com', 'NEWYEAR')])
        expect(first.coupons.inserted).toBe(1)
        // The catalog now holds the inserted row, as the real INSERT leaves it.
        state.catalog.push(row(FIRST_NEW_ID, 'udemy.com', 'NEWYEAR'))
        captured.length = 0

        const second = await push([pending('100056', 'udemy.com', 'NEWYEAR')])

        expect(second.coupons).toMatchObject({
            inserted: 0,
            reassigned: 0,
            skippedExisting: 1,
            skippedIdMismatch: 0,
            reassignedIds: [{ id: '100056', catalogId: FIRST_NEW_ID }],
        })
        expect(written()).toEqual([])
        expect(state.minted).toBe(1)
    })

    it('once the producer pushes the catalog id itself, the row is simply stored (skippedExisting)', async () => {
        state.catalog = [
            row('100056', 'vitabiotics.com', 'GPN10'),
            row(FIRST_NEW_ID, 'udemy.com', 'NEWYEAR'),
        ]

        const result = await push([
            pending(FIRST_NEW_ID, 'udemy.com', 'NEWYEAR'),
        ])

        expect(result.coupons).toMatchObject({
            inserted: 0,
            skippedExisting: 1,
            reassigned: 0,
            reassignedIds: [],
        })
        expect(written()).toEqual([])
    })

    it('still keeps a personal referral code out of the catalog', async () => {
        state.catalog = [row('100056', 'vitabiotics.com', 'GPN10')]

        const result = await push([
            pending('100056', 'hoteltonight.com', 'ALADDIN50', {
                title: 'Get $50 off (referral code in the link)',
            }),
        ])

        expect(result.coupons).toMatchObject({
            inserted: 0,
            reassigned: 0,
            skippedReferral: 1,
            reassignedIds: [],
        })
        expect(written()).toEqual([])
        expect(state.minted).toBe(0)
    })

    it('inserts a referral-worded code the producer flags new-customers-only, like any new row', async () => {
        state.catalog = [row('77501', 'other.com', 'OTHER')]

        const result = await push([
            pending('77501', 'hoteltonight.com', 'HT50', {
                title: 'Up To $50 Back On Your First Booking (Code In The Link)',
                new_customers_only: true,
            }),
        ])

        expect(result.coupons).toMatchObject({
            inserted: 1,
            reassigned: 1,
            skippedReferral: 0,
        })
    })

    it('gives two pushed rows of the same coupon one new id', async () => {
        state.catalog = [
            row('100056', 'vitabiotics.com', 'GPN10'),
            row('100057', 'vitabiotics.com', 'GPN20'),
        ]

        const result = await push([
            pending('100056', 'udemy.com', 'NEWYEAR'),
            pending('100057', 'udemy.com', 'newyear'),
        ])

        expect(result.coupons.inserted).toBe(1)
        expect(result.coupons.reassignedIds).toEqual([
            { id: '100056', catalogId: FIRST_NEW_ID },
            { id: '100057', catalogId: FIRST_NEW_ID },
        ])
        expect(written()).toHaveLength(1)
    })

    it('without the flag answers exactly as before: skippedIdMismatch, nothing minted', async () => {
        state.catalog = [row('100056', 'vitabiotics.com', 'GPN10')]

        const result = await push(
            [pending('100056', 'udemy.com', 'NEWYEAR')],
            false,
        )

        expect(result.coupons).toMatchObject({
            inserted: 0,
            reassigned: 0,
            skippedIdMismatch: 1,
            skippedIdMismatchIds: ['100056'],
            reassignedIds: [],
        })
        expect(state.minted).toBe(0)
        expect(written()).toEqual([])
    })

    it('inserts a non-colliding new id under its own id, as plain insert-only does', async () => {
        state.catalog = [row('100056', 'vitabiotics.com', 'GPN10')]

        const result = await push([
            pending('100056', 'udemy.com', 'NEWYEAR'),
            pending('300001', 'udemy.com', 'SPRING'),
        ])

        expect(result.coupons).toMatchObject({ inserted: 2, reassigned: 1 })
        expect(new Set(written().map(w => w.id))).toEqual(
            new Set(['300001', FIRST_NEW_ID]),
        )
    })
})

describe('reassignCollidingIds contract', () => {
    it('is refused without insertOnly', () => {
        const parsed = IngestCatalogPayloadSchema.safeParse({
            coupons: [pending('1', 'a.com', 'A')],
            reassignCollidingIds: true,
        })
        expect(parsed.success).toBe(false)
    })

    it('accepts a catalog id from the reserved range (the producer addresses the coupon by it)', () => {
        const parsed = IngestCatalogPayloadSchema.safeParse({
            coupons: [pending(FIRST_NEW_ID, 'a.com', 'A')],
            insertOnly: true,
            reassignCollidingIds: true,
        })
        expect(parsed.success).toBe(true)
    })

    it('keeps the reserved range in step with its migration, under 2^53 and below the shopper range', () => {
        const dir = join(
            process.cwd(),
            'prisma/migrations/20261215060000_catalog_reassigned_coupon_id_seq/migration.sql',
        )
        const sql = readFileSync(dir, 'utf8')
        expect(sql).toContain(`"public"."${REASSIGNED_COUPON_ID_SEQUENCE}"`)
        expect(sql).toContain(`START WITH ${REASSIGNED_COUPON_ID_FLOOR}`)
        expect(sql).toContain(`MINVALUE ${REASSIGNED_COUPON_ID_FLOOR}`)
        expect(sql).toContain(
            `MAXVALUE ${REASSIGNED_COUPON_ID_CEILING - BigInt(1)}`,
        )
        expect(REASSIGNED_COUPON_ID_CEILING).toBeLessThanOrEqual(
            BigInt(Number.MAX_SAFE_INTEGER),
        )
        expect(REASSIGNED_COUPON_ID_CEILING).toBeLessThan(
            SHOPPER_COUPON_ID_FLOOR,
        )
        expect(isReassignedCouponId(FIRST_NEW_ID)).toBe(true)
        expect(isReassignedCouponId('103514')).toBe(false)
        expect(isReassignedCouponId('900000000000000001')).toBe(false)
    })
})
