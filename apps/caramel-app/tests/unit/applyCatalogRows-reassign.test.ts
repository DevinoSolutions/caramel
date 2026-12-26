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

// Pins `reassignCollidingIds` and the re-keyed routing (T-27546). The
// 2026-08-08 seed gave the catalog ids 1..103514 from the dev coupons DB, and
// the prod pipeline re-minted ids from 74351, so a pipeline id in that band can
// hold a DIFFERENT coupon here. The identity guard skips such a row
// (skippedIdMismatch), which kept codes off their store pages for good: prod
// 2026-12-15, 727 still-listed codes the pipeline had sent were refused that
// way, 568 of them listed nowhere else in the catalog. With the flag, an
// insert-only push inserts such a coupon under a fresh id from the reserved
// range (supplier_id = the pushed id) and answers which id it got; every later
// push of the pushed id reaches that row; the coupon holding the pushed id is
// never touched. Same mocking pattern as applyCatalogRows-insert-only, with the
// reads answered per query from an in-memory catalog.

type Captured = { sql: string; values: unknown[] }
type CatalogRow = {
    id: string
    site: string | null
    code: string
    expired: boolean
    status: string
    updated_at: Date
    new_customers_only: boolean | null
    supplier_id: string | null
    /** A shopper sent this code in. */
    shopper?: boolean
}

const { txMock, transaction, captured, state } = vi.hoisted(() => {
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
            if (arg.sql.includes('WHERE supplier_id IN')) {
                const ids = new Set(arg.values.map(String))
                return state.catalog
                    .filter(r => r.supplier_id && ids.has(r.supplier_id))
                    .map(r => ({ supplier_id: r.supplier_id, id: r.id }))
            }
            if (arg.sql.includes('FROM coupons WHERE id IN')) {
                const ids = new Set(arg.values.map(String))
                return state.catalog.filter(r => ids.has(r.id))
            }
            if (arg.sql.includes('JOIN coupons held')) {
                const out: Array<Record<string, unknown>> = []
                for (let i = 0; i < arg.values.length; i += 3) {
                    const [pushedId, site, codeKey] = arg.values.slice(i, i + 3)
                    const is = (r: CatalogRow) =>
                        r.site === site && r.code.toLowerCase() === codeKey
                    const held = state.catalog.find(r => r.id === pushedId)
                    if (!held || is(held)) continue
                    for (const r of state.catalog.filter(is))
                        out.push({
                            pushed_id: pushedId,
                            id: r.id,
                            adoptable: !r.supplier_id && !r.shopper,
                        })
                }
                return out
            }
            if (arg.sql.includes('AS v(pushed_id, site, code_key)')) {
                const found = new Set<string>()
                for (let i = 0; i < arg.values.length; i += 3) {
                    const [pushedId, site, codeKey] = arg.values.slice(i, i + 3)
                    for (const r of state.catalog) {
                        if (r.site === site && r.code.toLowerCase() === codeKey)
                            found.add(String(pushedId))
                    }
                }
                return [...found].map(pushed_id => ({ pushed_id }))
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
    const transaction = vi.fn(
        (fn: (tx: typeof txMock) => Promise<unknown>): Promise<unknown> =>
            fn(txMock),
    )
    return { txMock, transaction, captured, state }
})

vi.mock('@/lib/prisma', () => ({
    default: {
        $transaction: transaction,
    },
}))

type IngestCoupon = IngestCatalogPayload['coupons'][number]

const ID_AT = 0
const CODE_AT = 1
const SITE_AT = 2
const STATUS_AT = 12

const SCRAPED_AT = new Date('2026-12-14T20:29:21.827Z')
const VERIFIED_AT = new Date('2026-12-15T09:00:00.000Z')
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

function row(
    id: string,
    site: string,
    code: string,
    supplierId: string | null = null,
): CatalogRow {
    return {
        id,
        site,
        code,
        expired: false,
        status: 'pending',
        updated_at: SEEDED_AT,
        new_customers_only: null,
        supplier_id: supplierId,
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

type Written = {
    id: unknown
    code: unknown
    site: unknown
    status: unknown
    supplierId: unknown
    upsert: boolean
}

/** Every coupon row an INSERT carried (21 columns, 22 with supplier_id). */
function written(): Written[] {
    const out: Written[] = []
    for (const w of captured.filter(c =>
        c.sql.includes('INSERT INTO coupons'),
    )) {
        const rekeyed = w.sql.includes('supplier_id')
        const width = rekeyed ? 22 : 21
        for (let i = 0; i < w.values.length; i += width) {
            out.push({
                id: w.values[i + ID_AT],
                code: w.values[i + CODE_AT],
                site: w.values[i + SITE_AT],
                status: w.values[i + STATUS_AT],
                supplierId: rekeyed ? w.values[i + 21] : null,
                upsert: w.sql.includes('DO UPDATE'),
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
    it('inserts the coupon under a fresh reserved id, records the pushed id, and never writes the row that holds it', async () => {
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
            {
                id: FIRST_NEW_ID,
                code: 'NEWYEAR',
                site: 'udemy.com',
                status: 'pending',
                supplierId: '100056',
                upsert: false,
            },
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

    it('is idempotent: the same push again inserts nothing and names the same catalog id', async () => {
        state.catalog = [row('100056', 'vitabiotics.com', 'GPN10')]
        const first = await push([pending('100056', 'udemy.com', 'NEWYEAR')])
        expect(first.coupons.inserted).toBe(1)
        // The catalog now holds the inserted row, as the real INSERT leaves it.
        state.catalog.push(row(FIRST_NEW_ID, 'udemy.com', 'NEWYEAR', '100056'))
        captured.length = 0

        const second = await push([pending('100056', 'udemy.com', 'NEWYEAR')])

        expect(second.coupons).toMatchObject({
            inserted: 0,
            updated: 0,
            reassigned: 0,
            skippedExisting: 1,
            skippedIdMismatch: 0,
            skippedIdMismatchIds: [],
            reassignedIds: [{ id: '100056', catalogId: FIRST_NEW_ID }],
        })
        expect(written()).toEqual([])
        expect(state.minted).toBe(1)
    })

    it('routes a later verdict for the pushed id to the re-keyed row, never to the coupon holding the id', async () => {
        state.catalog = [
            row('100056', 'vitabiotics.com', 'GPN10'),
            row(FIRST_NEW_ID, 'udemy.com', 'NEWYEAR', '100056'),
        ]

        // The verify cycle's ordinary push: not insert-only.
        const result = await applyCatalogRows({
            coupons: [
                pending('100056', 'udemy.com', 'NEWYEAR', {
                    status: 'valid',
                    updated_at: VERIFIED_AT,
                }),
            ],
            storeConfigs: [],
            sources: [],
            force: false,
        })

        expect(result.coupons).toMatchObject({
            inserted: 0,
            updated: 1,
            skippedIdMismatch: 0,
            reassignedIds: [{ id: '100056', catalogId: FIRST_NEW_ID }],
        })
        expect(written()).toEqual([
            {
                id: FIRST_NEW_ID,
                code: 'NEWYEAR',
                site: 'udemy.com',
                status: 'valid',
                supplierId: null,
                upsert: true,
            },
        ])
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

    it('inserts one row for two pushed rows of the same coupon and names the second as not delivered', async () => {
        state.catalog = [
            row('100056', 'vitabiotics.com', 'GPN10'),
            row('100057', 'vitabiotics.com', 'GPN20'),
        ]

        const result = await push([
            pending('100056', 'udemy.com', 'NEWYEAR'),
            pending('100057', 'udemy.com', 'newyear'),
        ])

        expect(result.coupons).toMatchObject({
            inserted: 1,
            reassigned: 1,
            skippedIdMismatch: 1,
            skippedIdMismatchIds: ['100057'],
            reassignedIds: [{ id: '100056', catalogId: FIRST_NEW_ID }],
        })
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

    it('keeps the reserved range in step with its migration, under 2^53 and below the shopper range', () => {
        const file = join(
            process.cwd(),
            'prisma/migrations/20261215060000_catalog_reassigned_coupon_ids/migration.sql',
        )
        const sql = readFileSync(file, 'utf8')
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

describe('applyCatalogRows adoptCollidingIds - a tested code whose id holds another coupon still gets its result onto the store page', () => {
    // prod shape: the seed gave 100056 to another store's code, and the
    // catalog lists the tested code under 90001.
    const holder = () => row('100056', 'vitabiotics.com', 'GPN10')
    const tested = (over: Partial<IngestCoupon> = {}) =>
        pending('100056', 'udemy.com', 'NEWYEAR', {
            status: 'valid',
            updated_at: VERIFIED_AT,
            ...over,
        })
    const send = (
        coupons: IngestCoupon[],
        flags: Partial<IngestCatalogPayload> = { adoptCollidingIds: true },
    ) =>
        applyCatalogRows({
            coupons,
            storeConfigs: [],
            sources: [],
            force: false,
            ...flags,
        })
    const recorded = () =>
        captured
            .filter(c => c.sql.includes('SET supplier_id = v.pushed_id'))
            .map(c => c.values)

    it('writes the result to the row that lists the code, and that row remembers the pushed id', async () => {
        state.catalog = [holder(), row('90001', 'udemy.com', 'newyear')]

        const result = await send([tested()])

        expect(result.coupons).toMatchObject({
            inserted: 0,
            updated: 1,
            adopted: 1,
            reassigned: 0,
            skippedIdMismatch: 0,
            reassignedIds: [{ id: '100056', catalogId: '90001' }],
        })
        expect(written()).toMatchObject([
            { id: '90001', status: 'valid', upsert: true },
        ])
        expect(recorded()).toEqual([['90001', '100056']])
        expect(state.minted).toBe(0)
    })

    it('never overwrites a newer result, but still remembers the id for the next push', async () => {
        const newer = row('90001', 'udemy.com', 'NEWYEAR')
        newer.updated_at = new Date('2026-12-20T00:00:00.000Z')
        state.catalog = [holder(), newer]

        const result = await send([tested()])

        expect(result.coupons).toMatchObject({
            updated: 0,
            skippedOlder: 1,
            adopted: 1,
        })
        expect(written()).toEqual([])
        expect(recorded()).toEqual([['90001', '100056']])
    })

    it.each<[string, CatalogRow[], IngestCoupon[]]>([
        [
            'a code a shopper sent in',
            [{ ...row('90001', 'udemy.com', 'NEWYEAR'), shopper: true }],
            [],
        ],
        [
            "a row in the shoppers' id range",
            [row(String(SHOPPER_COUPON_ID_FLOOR), 'udemy.com', 'NEWYEAR')],
            [],
        ],
        [
            "the pipeline's own coupon of that id, below the colliding band",
            [row('74350', 'udemy.com', 'NEWYEAR')],
            [],
        ],
        [
            "the pipeline's own coupon of that id, above the colliding band",
            [row('103515', 'udemy.com', 'NEWYEAR')],
            [],
        ],
        [
            'a row that already belongs to another pushed id',
            [row('90001', 'udemy.com', 'NEWYEAR', '77777')],
            [],
        ],
        [
            'a code listed on two rows',
            [
                row('90001', 'udemy.com', 'NEWYEAR'),
                row('90002', 'udemy.com', 'NewYear'),
            ],
            [],
        ],
        [
            'a row whose own id is in the same push',
            [row('90001', 'udemy.com', 'NEWYEAR')],
            [pending('90001', 'udemy.com', 'NEWYEAR')],
        ],
    ])('leaves alone and logs as skipped: %s', async (_, rows, also) => {
        state.catalog = [holder(), ...rows]

        const result = await send([tested(), ...also])

        expect(result.coupons).toMatchObject({
            adopted: 0,
            reassigned: 0,
            skippedIdMismatch: 1,
            skippedIdMismatchIds: ['100056'],
        })
        expect(written().filter(w => w.status === 'valid')).toEqual([])
        expect(recorded()).toEqual([])
    })

    it('inserts a tested code the catalog does not list at all, with its result, under a fresh id', async () => {
        state.catalog = [holder()]

        const result = await send([tested()])

        expect(result.coupons).toMatchObject({
            inserted: 1,
            adopted: 0,
            reassigned: 1,
            reassignedIds: [{ id: '100056', catalogId: FIRST_NEW_ID }],
        })
        expect(written()).toMatchObject([
            { id: FIRST_NEW_ID, status: 'valid', supplierId: '100056' },
        ])
    })

    it('changes nothing for a push without the flag', async () => {
        state.catalog = [holder(), row('90001', 'udemy.com', 'NEWYEAR')]

        const result = await send([tested()], {})

        expect(result.coupons).toMatchObject({
            updated: 0,
            skippedIdMismatch: 1,
        })
        expect(result.coupons).not.toHaveProperty('adopted')
        expect(captured.some(c => c.sql.includes('JOIN coupons held'))).toBe(
            false,
        )
    })

    it('answers a dry run with the same counts, rolls the transaction back and draws no id', async () => {
        state.catalog = [
            holder(),
            row('90001', 'udemy.com', 'NEWYEAR'),
            row('100057', 'vitabiotics.com', 'OTHER'),
        ]
        let rolledBack = false
        transaction.mockImplementationOnce(async fn => {
            try {
                return await fn(txMock)
            } catch (error) {
                rolledBack = true
                throw error
            }
        })

        const result = await send(
            [tested(), tested({ id: '100057', code: 'NOWHERE' })],
            { adoptCollidingIds: true, dryRun: true },
        )

        expect(result.coupons).toMatchObject({
            updated: 1,
            adopted: 1,
            inserted: 1,
            reassigned: 1,
        })
        expect(rolledBack).toBe(true)
        expect(state.minted).toBe(0)
    })

    it('is refused together with insertOnly, and an empty push is only a dry run', () => {
        const parse = (body: object) =>
            IngestCatalogPayloadSchema.safeParse(body).success
        const coupons = [pending('1', 'a.com', 'A')]
        expect(parse({ coupons, adoptCollidingIds: true })).toBe(true)
        expect(
            parse({ coupons, adoptCollidingIds: true, insertOnly: true }),
        ).toBe(false)
        expect(parse({ coupons: [], dryRun: true })).toBe(true)
        expect(parse({ coupons: [] })).toBe(false)
    })
})
