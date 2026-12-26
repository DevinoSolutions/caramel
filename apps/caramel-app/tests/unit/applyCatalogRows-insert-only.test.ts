import { applyCatalogRows } from '@/lib/catalog/applyCatalogRows'
import type { IngestCatalogPayload } from '@/lib/catalog/ingestSchemas'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Pins `insertOnly` in applyCatalogRows. The pipeline's Step 2d sends codes a
// coupon site still lists but nobody tested yet. Its scrape bumps `updated_at`,
// so under the plain only-if-newer upsert such a push overwrote stored verdicts
// with `pending` (prod 2026-12-14: fwrd.com CANDY/TULIP/IPHONE15 went from
// Verified to Unverified, and 8 `invalid` codes were shown again). With
// `insertOnly` a stored coupon is never written; only new ids are inserted.
// Without it the push behaves exactly as before. Same mocking pattern as
// applyCatalogRows-id-mismatch.test.ts.

type Captured = { sql: string; values: unknown[] }
type StoredRow = {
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
    const state = { stored: [] as StoredRow[], visibleCount: 0 }
    const txMock = {
        $queryRaw: vi.fn(async () => state.stored),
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

const TUPLE_WIDTH = 21
const ID_AT = 0
const STATUS_AT = 12

// The scrape stamp is newer than anything stored, as on prod.
const SCRAPED_AT = new Date('2026-12-14T20:29:21.827Z')
const VERIFIED_AT = new Date('2026-07-26T18:15:26.407Z')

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

function stored(
    id: string,
    site: string,
    code: string,
    overrides: Partial<StoredRow> = {},
): StoredRow {
    return {
        id,
        site,
        code,
        expired: false,
        status: 'valid',
        updated_at: VERIFIED_AT,
        new_customers_only: null,
        ...overrides,
    }
}

function couponWrites(): Captured[] {
    return captured.filter(c => c.sql.includes('INSERT INTO coupons'))
}

function writtenIdsAndStatuses(): Array<{ id: unknown; status: unknown }> {
    const out: Array<{ id: unknown; status: unknown }> = []
    for (const write of couponWrites()) {
        for (let i = 0; i < write.values.length; i += TUPLE_WIDTH) {
            out.push({
                id: write.values[i + ID_AT],
                status: write.values[i + STATUS_AT],
            })
        }
    }
    return out
}

function push(coupons: IngestCoupon[], insertOnly?: boolean) {
    const payload: IngestCatalogPayload = {
        coupons,
        storeConfigs: [],
        sources: [],
        force: false,
    }
    if (insertOnly !== undefined) payload.insertOnly = insertOnly
    return applyCatalogRows(payload)
}

let warn: ReturnType<typeof vi.spyOn>
let info: ReturnType<typeof vi.spyOn>

beforeEach(() => {
    captured.length = 0
    state.stored = []
    state.visibleCount = 100
    txMock.$queryRaw.mockClear()
    txMock.$executeRaw.mockClear()
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    info = vi.spyOn(console, 'info').mockImplementation(() => {})
})

afterEach(() => {
    warn.mockRestore()
    info.mockRestore()
})

describe('applyCatalogRows insertOnly - a listed-but-untested code never overwrites a stored verdict', () => {
    it('leaves a Verified code alone even though the pending row is newer (prod: fwrd.com CANDY)', async () => {
        state.stored = [stored('61717', 'fwrd.com', 'CANDY')]

        const result = await push([pending('61717', 'fwrd.com', 'CANDY')], true)

        expect(result.gated).toBe(false)
        expect(result.coupons).toEqual({
            inserted: 0,
            updated: 0,
            skippedOlder: 0,
            tombstoned: 0,
            skippedReferral: 0,
            skippedIdMismatch: 0,
            skippedExisting: 1,
            skippedIdMismatchIds: [],
            reassigned: 0,
            reassignedIds: [],
        })
        expect(couponWrites()).toHaveLength(0)
    })

    it('keeps a hidden invalid code hidden (prod: ao.com CLEAR50 was shown again)', async () => {
        state.stored = [
            stored('2145', 'ao.com', 'CLEAR50', { status: 'invalid' }),
        ]

        const result = await push([pending('2145', 'ao.com', 'CLEAR50')], true)

        expect(result.coupons.skippedExisting).toBe(1)
        expect(result.coupons.updated).toBe(0)
        expect(couponWrites()).toHaveLength(0)
    })

    it('inserts a new code with ON CONFLICT DO NOTHING, so a row stored meanwhile is not overwritten either', async () => {
        const result = await push(
            [pending('317787', 'hernest.com', 'CCD078')],
            true,
        )

        expect(result.coupons.inserted).toBe(1)
        expect(writtenIdsAndStatuses()).toEqual([
            { id: '317787', status: 'pending' },
        ])
        const [write] = couponWrites()
        expect(write?.sql).toContain('ON CONFLICT (id) DO NOTHING')
        expect(write?.sql).not.toContain('DO UPDATE')
    })

    it('inserts the new rows of a mixed push and skips the stored and mismatched ones, naming the mismatches', async () => {
        state.stored = [
            stored('61715', 'fwrd.com', 'IPHONE15'),
            stored('100056', 'vitabiotics.com', 'GPN10', {
                status: 'pending',
            }),
        ]

        const result = await push(
            [
                pending('61715', 'fwrd.com', 'IPHONE15'),
                pending('100056', 'splashwines.com', 'ADCCJ'),
                pending('317787', 'hernest.com', 'CCD078'),
            ],
            true,
        )

        expect(result.coupons).toEqual({
            inserted: 1,
            updated: 0,
            skippedOlder: 0,
            tombstoned: 0,
            skippedReferral: 0,
            skippedIdMismatch: 1,
            skippedExisting: 1,
            skippedIdMismatchIds: ['100056'],
            reassigned: 0,
            reassignedIds: [],
        })
        expect(writtenIdsAndStatuses().map(w => w.id)).toEqual(['317787'])
    })

    it('never expires a stored referral code, so it never tombstones', async () => {
        state.stored = [
            stored('52282', 'kikoff.com', 'HQ6ITR7E', { status: 'pending' }),
        ]

        const result = await push(
            [
                pending('52282', 'kikoff.com', 'HQ6ITR7E', {
                    title: '$10 Gift When You Sign Up (Code In The Link) at Kikoff',
                }),
            ],
            true,
        )

        expect(result.coupons.tombstoned).toBe(0)
        expect(result.coupons.skippedExisting).toBe(1)
        expect(couponWrites()).toHaveLength(0)
    })

    it('still keeps a NEW referral code out of the catalog', async () => {
        const result = await push(
            [
                pending('800001', 'kikoff.com', 'NEWREF', {
                    title: '$5 Gift When Sign Up at Kikoff (Code In The Link)',
                }),
            ],
            true,
        )

        expect(result.coupons.skippedReferral).toBe(1)
        expect(result.coupons.inserted).toBe(0)
        expect(couponWrites()).toHaveLength(0)
    })
})

describe('applyCatalogRows without insertOnly - unchanged delta upsert', () => {
    it('a payload with no insertOnly key still updates a stored coupon when the pushed row is newer', async () => {
        state.stored = [stored('61717', 'fwrd.com', 'CANDY')]

        const result = await push([pending('61717', 'fwrd.com', 'CANDY')])

        expect(result.coupons.updated).toBe(1)
        expect(result.coupons.skippedExisting).toBe(0)
        const [write] = couponWrites()
        expect(write?.sql).toContain('DO UPDATE SET')
        expect(write?.sql).not.toContain('DO NOTHING')
        expect(writtenIdsAndStatuses()).toEqual([
            { id: '61717', status: 'pending' },
        ])
    })

    it('insertOnly:false behaves the same as an absent key', async () => {
        state.stored = [stored('61717', 'fwrd.com', 'CANDY')]

        const result = await push(
            [pending('61717', 'fwrd.com', 'CANDY')],
            false,
        )

        expect(result.coupons.updated).toBe(1)
        expect(couponWrites()[0]?.sql).toContain('DO UPDATE SET')
    })
})
