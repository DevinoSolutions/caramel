import {
    RESTRICTED_COUPON_STATUSES,
    VISIBLE_COUPON_STATUSES,
} from '@/lib/coupons'
import {
    countCodesSubmittedByUser,
    expireCoupons,
    getCouponStats,
    isKnownStore,
    listCodesSubmittedByUser,
    listCoupons,
    listNeighbourStoreRows,
    listRecentlyWorkedCoupons,
    listStoreCoupons,
    listStoreSitemapEntries,
    MAX_SOURCE_REQUESTS_PER_DAY,
    requestSource,
    submitShopperCoupon,
    unlinkCodesSubmittedByUser,
    writeFailedSignal,
    writeUsageSignal,
    writeWorkedSignal,
} from '@/lib/couponsRepo'
import {
    SHOPPER_COUPON_DESCRIPTION,
    SHOPPER_DAILY_SUBMISSION_CAP,
    ShopperSubmissionLimitError,
    UnknownStoreError,
} from '@/lib/shopperCoupons'
import { STORES_THAT_ACCEPT_ANY_CODE } from '@/lib/unprovenStores'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Direct fn-level pins for couponsRepo.ts (coverage that doesn't route through
// an HTTP handler). Exhaustive query-shape/behavior pinning per route lives in
// coupons-read-boundary.test.ts, coupons-visibility.test.ts,
// coupons-store-page.test.ts, supported-stores.test.ts, and
// coupons-expire.test.ts — this file is deliberately NOT a duplicate of those.
//
// W4-D2: reads AND writes now run on the app's own Prisma catalog, so a single
// mocked `@/lib/prisma` covers both. `$queryRaw` (reads) records the composed
// `.sql` (flattened `?`-placeholder text) and returns rule-matched rows;
// `$executeRaw` (expire) records its `.sql` and returns a preset affected-row
// count; `source.create` (requestSource) records its args. parseCouponRows +
// the real row schemas come from the UNMOCKED couponsDb (the reads' zod parse).
type MockRule = { match: (sql: string) => boolean; rows: unknown[] }
let rules: MockRule[] = []
// Raw SQL text of every DB call, in order — lets a test assert on the
// generated QUERY SHAPE itself.
let capturedQueries: string[] = []
// The bound parameter VALUES of every $queryRaw/$executeRaw, index-aligned with capturedQueries — lets a
// test assert on what was actually bound (e.g. the lowercased store base).
let capturedValues: unknown[][] = []
// Affected-row count the mocked $executeRaw returns (expire).
let executeRawResult = 0
// Args every prisma.source.create() was called with (requestSource).
let capturedSourceCreates: unknown[] = []
// What the mocked prisma.source.findUnique / count answer (requestSource's
// duplicate and queue-depth checks), plus the args they were asked with.
let existingSourceRow: { id: string } | null = null
let requestedSourceCount = 0
let capturedSourceFinds: unknown[] = []
let capturedSourceCounts: unknown[] = []
// How many prisma.$transaction() calls were opened (submitShopperCoupon).
let transactionCount = 0
function mockRows(match: (sql: string) => boolean, rows: unknown[]) {
    rules.push({ match, rows })
}

/** listCoupons' two reads: the page (its ids + the total), then those rows. */
function mockListPage(rows: { id: number }[], total = rows.length) {
    mockRows(
        sql => sql.includes('AS ids'),
        [{ ids: rows.map(row => String(row.id)), total }],
    )
    mockRows(sql => sql.includes('WHERE id IN ('), rows)
}

// The composed text of couponsRepo's onStoreSql for `column` (two bound
// placeholders: the equality arm and the reversed-suffix arm). The suffix arm
// is a LIKE prefix match on reverse(column), so coupons_site_reverse_idx can
// answer it; the store's metacharacters are escaped in SQL and ESCAPE is
// explicit. The semantics are pinned against real Postgres in
// tests/integration/coupons-store-index.itest.ts.
const onStore = (column: string) =>
    `(${column} = ? OR reverse(${column}) LIKE replace(replace(replace(reverse('.' || ?), '\\', '\\\\'), '%', '\\%'), '_', '\\_') || '%' ESCAPE '\\')`

// prisma.$queryRaw / $executeRaw receive a Prisma.Sql whose `.sql` getter is the
// composed, flattened query text (nested fragments inlined, values as `?`).
vi.mock('@/lib/prisma', () => {
    const client = {
        $queryRaw: (arg: { sql: string; values: unknown[] }) => {
            capturedQueries.push(arg.sql)
            capturedValues.push(arg.values)
            const rows = rules.find(r => r.match(arg.sql))?.rows ?? []
            return Promise.resolve(rows)
        },
        $executeRaw: (arg: { sql: string; values: unknown[] }) => {
            capturedQueries.push(arg.sql)
            capturedValues.push(arg.values)
            return Promise.resolve(executeRawResult)
        },
        // submitShopperCoupon's interactive transaction: the callback gets this
        // same recording client, and each opened transaction is counted so a
        // test can assert "dedupe + insert run in ONE transaction".
        $transaction: (fn: (tx: unknown) => Promise<unknown>) => {
            transactionCount += 1
            return fn(client)
        },
        couponSignal: { findMany: vi.fn(async () => []) },
        source: {
            create: (arg: unknown) => {
                capturedSourceCreates.push(arg)
                return Promise.resolve({})
            },
            findUnique: (arg: unknown) => {
                capturedSourceFinds.push(arg)
                return Promise.resolve(existingSourceRow)
            },
            count: (arg: unknown) => {
                capturedSourceCounts.push(arg)
                return Promise.resolve(requestedSourceCount)
            },
        },
    }
    return { default: client }
})

beforeEach(() => {
    rules = []
    capturedQueries = []
    capturedValues = []
    executeRawResult = 0
    capturedSourceCreates = []
    existingSourceRow = null
    requestedSourceCount = 0
    capturedSourceFinds = []
    capturedSourceCounts = []
    transactionCount = 0
})

/** The store page's count row: the total plus the FAQ facts folded into the
 *  same aggregate (couponsDb.ts StoreCouponAggregateRowSchema). */
function storeAggregateRow(total: number) {
    return {
        total,
        percent_off_codes: total,
        best_percent_off: total > 0 ? 10 : null,
        fixed_amount_codes: 0,
        proven_codes: total,
        was_open_recently: false,
        indexability_count: total,
        open_checks: 0,
        last_updated: total > 0 ? new Date('2026-09-24T12:00:00Z') : null,
    }
}

const couponFixture = {
    id: 42,
    code: 'SAVE10',
    site: 'example.com',
    title: 'Save 10% at Example',
    description: '10% off your order',
    rating: '4.5',
    discount_type: 'PERCENTAGE',
    discount_amount: '10',
    expiry: '2026-12-31',
    expired: false,
    timesUsed: 5,
    status: 'valid',
    verificationMessage: null,
    newCustomersOnly: false,
    minimumOrder: null,
    minimumOrderCurrency: null,
}

/** What only listStoreCoupons selects on each list row; listCoupons does not
 *  (its schema ignores the extra keys), so the shared-row tests add it here. */
const NO_REAL_TRY = { lastRealTryAt: null, lastRealTryResult: null }
function asStoreRow<T extends object>(row: T) {
    return { ...row, isSupplier: true, ...NO_REAL_TRY }
}

describe('listCoupons', () => {
    it('parses a production-shaped fixture and derives total from the TotalCountRow', async () => {
        mockListPage([couponFixture], 31)

        const result = await listCoupons({ limit: 10, skip: 0 })
        expect(result.coupons).toEqual([
            { ...couponFixture, id: '42', rating: 4.5, discount_amount: 10 },
        ])
        expect(result.total).toBe(31)
        // The rows are read by id, so they must be put back in the page's order.
        const order = capturedQueries.map(
            q => /ORDER BY ([\s\S]*?)(?: LIMIT|\s*$)/.exec(q)?.[1],
        )
        expect(order).toHaveLength(2)
        expect(order[1]).toBe(order[0])
    })

    it('both listing reads hand shoppers the store sentence of a restricted coupon and never the verifier log', async () => {
        const rows = [
            {
                ...couponFixture,
                id: 1,
                status: 'valid',
                verificationMessage:
                    'Discount code accepted (Shopify cart.json; cart 1 item / 45.00 USD)',
            },
            {
                ...couponFixture,
                id: 2,
                status: 'retry',
                verificationMessage: 'Verification timed out after 120s',
            },
            {
                ...couponFixture,
                id: 3,
                status: 'product_restriction',
                verificationMessage: 'basket.error.bagNotFound',
            },
            {
                ...couponFixture,
                id: 4,
                status: 'product_restriction',
                verificationMessage: 'Your cart contains ineligible products.',
            },
        ]
        mockListPage(rows)
        mockRows(
            sql => sql.includes('FROM coupons') && sql.includes('LIMIT'),
            rows.map(asStoreRow),
        )
        mockRows(sql => sql.includes('COUNT(*)'), [storeAggregateRow(4)])

        for (const read of [
            () => listCoupons({ limit: 10, skip: 0 }),
            () => listStoreCoupons('example.com', 10),
        ]) {
            const { coupons } = await read()
            expect(coupons.map(c => [c.id, c.verificationMessage])).toEqual([
                ['1', null],
                ['2', null],
                ['3', null],
                ['4', 'Your cart contains ineligible products.'],
            ])
        }
    })

    it('both listing reads replace a placeholder or scraped-chrome title with one built from the row (couponTitleText.ts)', async () => {
        const rows = [
            { ...couponFixture, id: 1, title: 'CODE', discount_amount: null },
            {
                ...couponFixture,
                id: 2,
                title: "10% off • 154 Competitor Deals • Last Checked: Just now Top codes Activity Saving hacks FAQ Today's Coursera promo codes & verif",
            },
            { ...couponFixture, id: 3 },
        ]
        mockListPage(rows)
        mockRows(
            sql => sql.includes('FROM coupons') && sql.includes('LIMIT'),
            rows.map(asStoreRow),
        )
        mockRows(sql => sql.includes('COUNT(*)'), [storeAggregateRow(3)])

        for (const read of [
            () => listCoupons({ limit: 10, skip: 0 }),
            () => listStoreCoupons('example.com', 10),
        ]) {
            const { coupons } = await read()
            expect(coupons.map(c => c.title)).toEqual([
                'example.com promo code SAVE10',
                '10% off at example.com',
                'Save 10% at Example',
            ])
        }
    })

    it('both listing reads serve an HTML-escaped title and description as plain text', async () => {
        const rows = [
            {
                ...couponFixture,
                id: 1,
                title: 'Books, music &amp; video games',
                description:
                    'Prices are shown with discounts applied.&lt;br&gt; &lt;br&gt; *Free Bypass Kit',
            },
        ]
        mockListPage(rows)
        mockRows(
            sql => sql.includes('FROM coupons') && sql.includes('LIMIT'),
            rows.map(asStoreRow),
        )
        mockRows(sql => sql.includes('COUNT(*)'), [storeAggregateRow(1)])

        for (const read of [
            () => listCoupons({ limit: 10, skip: 0 }),
            () => listStoreCoupons('example.com', 10),
        ]) {
            const { coupons } = await read()
            expect(coupons[0]?.title).toBe('Books, music & video games')
            expect(coupons[0]?.description).toBe(
                'Prices are shown with discounts applied. *Free Bypass Kit',
            )
        }
    })

    it('an empty total row falls back to 0 (no coupons is legitimate, not drift)', async () => {
        mockRows(sql => sql.includes('AS ids'), [])

        const result = await listCoupons({ limit: 10, skip: 0 })
        expect(result).toEqual({ coupons: [], total: 0 })
    })
})

describe('listCoupons discount_type filter (case-insensitive)', () => {
    it('generates a casing-tolerant predicate so lowercase producer rows are not dropped', async () => {
        mockListPage([])

        await listCoupons({ type: 'PERCENTAGE', limit: 10, skip: 0 })

        // Target the discount_type PREDICATE fragment in the composed SQL —
        // matched by shape, not the bare column name, since the SELECT column
        // list also contains `discount_type`.
        const predicate = capturedQueries.find(q =>
            /discount_type\)?\s*=/i.test(q),
        )
        expect(predicate).toBeDefined()
        expect(predicate).toMatch(/UPPER\(discount_type\)\s*=\s*UPPER\(/i)
        // Guard against a regression to the bare, case-sensitive equality.
        expect(
            capturedQueries.some(q => /discount_type\s*=\s*\?/.test(q)),
        ).toBe(false)
    })

    it('adds no discount_type filter predicate when type is "all"', async () => {
        mockListPage([])

        await listCoupons({ type: 'all', limit: 10, skip: 0 })

        // The SELECT column list names `discount_type`, so assert on the
        // PREDICATE shape (a `discount_type =` comparison), not the column.
        const hasTypePredicate = capturedQueries.some(
            q =>
                /UPPER\(discount_type\)\s*=/i.test(q) ||
                /discount_type\s*=\s*\?/.test(q),
        )
        expect(hasTypePredicate).toBe(false)
    })
})

describe('getCouponStats', () => {
    it('falls back to {total:0,expired:0} when the aggregate returns no row (the fallback moved here from the route)', async () => {
        mockRows(sql => sql.includes('COUNT(*) FILTER'), [])

        const stats = await getCouponStats()
        expect(stats).toEqual({ total: 0, expired: 0 })
    })

    it('returns the parsed aggregate row as-is when present', async () => {
        mockRows(
            sql => sql.includes('COUNT(*) FILTER'),
            [{ total: 10, expired: 3 }],
        )

        const stats = await getCouponStats()
        expect(stats).toEqual({ total: 10, expired: 3 })
    })
})

describe('expireCoupons (write, app catalog via prisma.$executeRaw)', () => {
    it('UPDATEs the app coupons table and returns the affected-row count directly', async () => {
        executeRawResult = 2

        await expect(expireCoupons(['1', '2'])).resolves.toBe(2)

        // The intent SQL — an UPDATE flipping expired=TRUE on the app catalog,
        // guarded to only-currently-live rows (so the count = FALSE→TRUE
        // transitions), on our OWN table via prisma.$executeRaw (never an
        // external coupons DB).
        expect(capturedQueries).toHaveLength(1)
        expect(capturedQueries[0]).toContain('UPDATE coupons')
        expect(capturedQueries[0]).toContain('expired = TRUE')
        expect(capturedQueries[0]).toContain('expired = FALSE')
    })

    it('returns 0 when no live row matched (executeRaw affected 0)', async () => {
        executeRawResult = 0

        await expect(expireCoupons(['999999'])).resolves.toBe(0)
        expect(capturedQueries).toHaveLength(1)
    })

    it('short-circuits an empty id list to 0 WITHOUT issuing SQL (IN () is invalid)', async () => {
        await expect(expireCoupons([])).resolves.toBe(0)
        expect(capturedQueries).toHaveLength(0)
    })
})

describe('requestSource (write, app sources INSERT via prisma.source.create)', () => {
    it('creates a REQUESTED source row (empty websites[], minted id) and reports created', async () => {
        await expect(requestSource('example.com')).resolves.toMatchObject({
            kind: 'created',
        })

        expect(capturedSourceCreates).toHaveLength(1)
        const arg = capturedSourceCreates[0] as {
            data: {
                id: string
                source: string
                websites: string[]
                status: string
            }
        }
        expect(arg.data.source).toBe('example.com')
        expect(arg.data.websites).toEqual([])
        expect(arg.data.status).toBe('REQUESTED')
        // id is minted app-side (Source.id has no DB default) — a non-empty string.
        expect(typeof arg.data.id).toBe('string')
        expect(arg.data.id.length).toBeGreaterThan(0)
    })

    it('T-6225: a host that already has a row (any status) is a duplicate and writes nothing', async () => {
        existingSourceRow = { id: 'src-1' }

        await expect(requestSource('example.com')).resolves.toEqual({
            kind: 'duplicate',
        })

        expect(capturedSourceCreates).toHaveLength(0)
        // An exact match (the route lowercases the host) and NOT status-filtered.
        expect(capturedSourceFinds).toEqual([
            { where: { source: 'example.com' }, select: { id: true } },
        ])
    })

    it('T-6225: at the daily cap the request is refused and writes nothing', async () => {
        requestedSourceCount = MAX_SOURCE_REQUESTS_PER_DAY

        await expect(requestSource('example.com')).resolves.toEqual({
            kind: 'over_daily_cap',
        })

        expect(capturedSourceCreates).toHaveLength(0)
    })

    it('counts only the last 24 hours, so requests nobody worked through never close the form for good', async () => {
        const now = new Date('2026-12-26T12:00:00.000Z')
        await requestSource('example.com', now)

        expect(capturedSourceCounts).toEqual([
            {
                where: {
                    status: 'REQUESTED',
                    createdAt: { gte: new Date('2026-12-25T12:00:00.000Z') },
                },
            },
        ])
    })

    it('T-6225: one below the cap still creates', async () => {
        requestedSourceCount = MAX_SOURCE_REQUESTS_PER_DAY - 1

        await expect(requestSource('example.com')).resolves.toMatchObject({
            kind: 'created',
        })

        expect(capturedSourceCreates).toHaveLength(1)
    })
})

describe('listStoreSitemapEntries (app/sitemap.ts read)', () => {
    it('groups VISIBLE sited coupons per raw site with an ::int count and MAX(updated_at), ordered by site, LIMIT-bound', async () => {
        mockRows(
            sql => sql.includes('MAX(updated_at)'),
            [
                {
                    site: 'athleta.gap.com',
                    coupon_count: 7,
                    indexability_count: 7,
                    proven_count: 7,
                    last_updated: new Date('2026-09-01T00:00:00.000Z'),
                },
                {
                    site: 'gap.com',
                    coupon_count: 30,
                    indexability_count: 30,
                    proven_count: 30,
                    // A driver handing the timestamp back as a string is
                    // normalized, not treated as drift (z.coerce.date).
                    last_updated: '2026-08-15T00:00:00.000Z',
                },
            ],
        )

        const rows = await listStoreSitemapEntries(5000)

        expect(rows).toEqual([
            {
                site: 'athleta.gap.com',
                coupon_count: 7,
                indexability_count: 7,
                proven_count: 7,
                last_updated: new Date('2026-09-01T00:00:00.000Z'),
            },
            {
                site: 'gap.com',
                coupon_count: 30,
                indexability_count: 30,
                proven_count: 30,
                last_updated: new Date('2026-08-15T00:00:00.000Z'),
            },
        ])

        // Query shape: the shared visibility predicate (the same fragment
        // every listing read inlines), sited rows only, grouped per raw site.
        expect(capturedQueries).toHaveLength(1)
        const q = capturedQueries[0]!
        // Shown count without old untested copies; the plain one is for
        // the index decision only (T-29375).
        expect(q).toMatch(
            /COUNT\(\*\) FILTER \(WHERE \(\s*coupons\.status <> 'pending'[^`]*?OR NOT EXISTS \([^`]*?\)\s*\)\)::int AS coupon_count/,
        )
        expect(q).toContain('COUNT(*)::int AS indexability_count')
        expect(q).toContain('COUNT(*) FILTER (WHERE (status IN')
        expect(q).toContain('AS proven_count')
        expect(q).toContain('MAX(updated_at) AS last_updated')
        expect(q).toContain('expired = FALSE')
        expect(q).toContain('status IN (')
        expect(q).toContain('site IS NOT NULL')
        expect(q).toContain('GROUP BY site')
        expect(q).toContain('ORDER BY site ASC')
        expect(q).toContain('LIMIT ?')
        expect(capturedValues[0]).toContain(5000)
    })

    it('a row missing coupon_count fails the zod boundary loudly (drift, not silent zeros)', async () => {
        mockRows(
            sql => sql.includes('MAX(updated_at)'),
            [{ site: 'gap.com', last_updated: new Date() }],
        )
        await expect(listStoreSitemapEntries(10)).rejects.toThrow(
            /coupons-db schema drift \[sitemap\.stores\]/,
        )
    })
})

describe('listStoreCoupons — supplier-row flag (lets the store page skip the known-store probe)', () => {
    function mockStoreList(rows: object[]) {
        mockRows(
            sql => sql.includes('FROM coupons') && sql.includes('LIMIT'),
            rows.map(row => ({ ...NO_REAL_TRY, ...row })),
        )
        mockRows(
            sql => sql.includes('COUNT(*)::int AS total'),
            [storeAggregateRow(rows.length)],
        )
    }

    it('selects the supplier marker as submission_source IS NULL in the list query only', async () => {
        mockStoreList([])

        await listStoreCoupons('example.com', 5)

        const listQuery = capturedQueries.find(q => q.includes('LIMIT'))
        const countQuery = capturedQueries.find(q =>
            q.includes('COUNT(*)::int AS total'),
        )
        expect(listQuery).toContain(
            '(submission_source IS NULL) AS "isSupplier"',
        )
        expect(countQuery).not.toContain('isSupplier')
    })

    it('hasSupplierRow is true when any returned row is a supplier row, false when all are shopper rows or none', async () => {
        mockStoreList([
            { ...couponFixture, id: 1, isSupplier: false },
            { ...couponFixture, id: 2, isSupplier: true },
        ])
        expect((await listStoreCoupons('example.com', 5)).hasSupplierRow).toBe(
            true,
        )

        rules = []
        mockStoreList([{ ...couponFixture, id: 3, isSupplier: false }])
        expect((await listStoreCoupons('example.com', 5)).hasSupplierRow).toBe(
            false,
        )

        rules = []
        mockStoreList([])
        expect((await listStoreCoupons('example.com', 5)).hasSupplierRow).toBe(
            false,
        )
    })

    it('strips the flag from the returned coupons so it never reaches a prop or an API payload', async () => {
        mockStoreList([{ ...couponFixture, isSupplier: true }])

        const { coupons } = await listStoreCoupons('example.com', 5)

        expect(coupons).toHaveLength(1)
        expect(coupons[0]).not.toHaveProperty('isSupplier')
    })

    it('a list row without the flag is schema drift and throws (the parse stays strict)', async () => {
        mockStoreList([couponFixture])

        await expect(listStoreCoupons('example.com', 5)).rejects.toThrow(
            /coupons-db schema drift \[store-page\.coupons\]/,
        )
    })
})

describe('store-matching reads bind the LOWERCASE base (site column is stored lowercase)', () => {
    it('listStoreCoupons("eNasco.com") binds enasco.com, and no LIKE pattern, in BOTH the list and the count query', async () => {
        mockRows(
            sql => sql.includes('FROM coupons') && sql.includes('LIMIT'),
            [],
        )
        mockRows(
            sql => sql.includes('COUNT(*)::int AS total'),
            [storeAggregateRow(0)],
        )

        await listStoreCoupons('eNasco.com', 5)

        expect(capturedValues).toHaveLength(2)
        for (const values of capturedValues) {
            expect(values).toContain('enasco.com')
            expect(values).not.toContain('eNasco.com')
            expect(values).not.toContain('%.enasco.com')
        }
        // The predicate itself stays plain, index-friendly equality — no
        // LOWER(site) wrapper that would defeat coupons_site_idx — and the
        // subdomain arm is the escaped reversed-prefix LIKE that
        // coupons_site_reverse_idx answers, never `site LIKE '%.' || ?`.
        for (const q of capturedQueries) {
            expect(q).toContain(onStore('site'))
            expect(q).not.toMatch(/site LIKE/i)
            expect(q).not.toMatch(/lower\(site\)/i)
        }
    })

    it('listCoupons({ baseSite: "Brooklinen.com" }) binds brooklinen.com', async () => {
        mockListPage([])

        await listCoupons({ baseSite: 'Brooklinen.com', limit: 10, skip: 0 })

        expect(capturedValues).toHaveLength(1)
        for (const values of capturedValues) {
            expect(values).toContain('brooklinen.com')
            expect(values).not.toContain('Brooklinen.com')
            expect(values).not.toContain('%.brooklinen.com')
        }
    })
})

// A production-shaped `GROUP BY site` aggregate row (listNeighbourStoreRows).
const aggregateRow = (site: string) => ({
    site,
    coupon_count: 3,
    indexability_count: 3,
    proven_count: 3,
    last_updated: '2026-09-01T00:00:00.000Z',
})

describe('listNeighbourStoreRows — the two raw-slug windows behind "More stores"', () => {
    it('issues one DESC window below and one ASC window above the base, both under the shared visibility predicate, GROUP BY site, bound LIMIT', async () => {
        mockRows(
            sql => sql.includes('site < ?'),
            [aggregateRow('gaomon.com'), aggregateRow('gamestop.com')],
        )
        mockRows(
            sql => sql.includes('site > ?'),
            [aggregateRow('gapfactory.com')],
        )

        const result = await listNeighbourStoreRows('gap.com', 15)

        expect(capturedQueries).toHaveLength(2)
        const [before, after] = capturedQueries as [string, string]
        // Same predicate every listing read uses — a neighbour is always a
        // store with ≥1 visible coupon (i.e. an indexable page).
        for (const q of [before, after]) {
            expect(q).toMatch(/status IN \(\?,\?(,\?)*\) AND expired = FALSE/)
            expect(q).toContain('site IS NOT NULL')
            expect(q).toContain('COUNT(*)::int AS indexability_count')
            expect(q).toMatch(/\)::int AS coupon_count/)
            expect(q).toContain('COUNT(*) FILTER (WHERE (status IN')
            expect(q).toContain('AS proven_count')
            expect(q).toContain('MAX(updated_at) AS last_updated')
            expect(q).toContain('GROUP BY site')
            expect(q).toMatch(/LIMIT \?/)
            // Raw-slug comparison on the indexed column — never LOWER(site).
            expect(q).not.toMatch(/lower\(site\)/i)
        }
        expect(before).toContain('site < ?')
        expect(before).toContain('ORDER BY site DESC')
        expect(after).toContain('site > ?')
        expect(after).toContain('ORDER BY site ASC')

        // The base and the limit are bound parameters of BOTH queries.
        for (const values of capturedValues) {
            expect(values).toContain('gap.com')
            expect(values).toContain(15)
        }

        // Rows parse through SiteAggregateRowSchema (Date coercion, ::int).
        expect(result.before.map(r => r.site)).toEqual([
            'gaomon.com',
            'gamestop.com',
        ])
        expect(result.after.map(r => r.site)).toEqual(['gapfactory.com'])
        expect(result.before[0]!.last_updated).toBeInstanceOf(Date)
        expect(result.before[0]!.coupon_count).toBe(3)
    })

    it('a base at either end of the catalog yields an empty window on that side, not an error', async () => {
        mockRows(sql => sql.includes('site > ?'), [aggregateRow('b.com')])
        const result = await listNeighbourStoreRows('a.com', 15)
        expect(result.before).toEqual([])
        expect(result.after.map(r => r.site)).toEqual(['b.com'])
    })
})

describe('listRecentlyWorkedCoupons (landing "Codes that just worked" read)', () => {
    it('joins coupon_signals to VISIBLE sited coupons, newest apply first however old, LIMIT-bound — and only SELECTs', async () => {
        mockRows(
            sql => sql.includes('FROM coupon_signals s'),
            [
                {
                    id: 900000017,
                    code: 'LEARN40',
                    site: 'codecademy.com',
                    title: '40% off Pro annual',
                    discount_type: 'percentage',
                    discount_amount: 40,
                    minimumOrder: null,
                    minimumOrderCurrency: null,
                    lastWorkedAt: new Date('2026-09-30T11:50:00.000Z'),
                },
                {
                    id: '900000001',
                    code: 'EBAY5',
                    site: 'ebay.com',
                    title: '$5 off',
                    discount_type: null,
                    discount_amount: null,
                    minimumOrder: null,
                    minimumOrderCurrency: null,
                    // Driver tolerance: an ISO string normalizes to a Date.
                    lastWorkedAt: '2026-09-30T02:00:00.000Z',
                },
            ],
        )

        const rows = await listRecentlyWorkedCoupons(8)

        expect(rows).toEqual([
            {
                id: '900000017',
                code: 'LEARN40',
                site: 'codecademy.com',
                title: '40% off Pro annual',
                discount_type: 'PERCENTAGE',
                discount_amount: 40,
                minimumOrder: null,
                minimumOrderCurrency: null,
                lastWorkedAt: new Date('2026-09-30T11:50:00.000Z'),
            },
            {
                id: '900000001',
                code: 'EBAY5',
                site: 'ebay.com',
                title: '$5 off',
                discount_type: null,
                discount_amount: null,
                minimumOrder: null,
                minimumOrderCurrency: null,
                lastWorkedAt: new Date('2026-09-30T02:00:00.000Z'),
            },
        ])

        expect(capturedQueries).toHaveLength(1)
        const q = capturedQueries[0]!
        // Read-only: a SELECT over the join, never a write to either table.
        expect(q.trim().startsWith('SELECT')).toBe(true)
        expect(q).not.toMatch(/\b(UPDATE|INSERT|DELETE)\b/)
        expect(q).toContain('FROM coupon_signals s')
        expect(q).toContain('JOIN coupons c ON c.id = s.coupon_id')
        // No time window since 2026-10-02 (the newest worked codes, however
        // old, so the landing strip is never near-empty on a quiet day).
        expect(q).toContain('s.last_worked_at IS NOT NULL')
        expect(q).not.toMatch(/INTERVAL/)
        // The shared visibility predicate (same fragment every listing inlines).
        expect(q).toMatch(/status IN \(\?(?:,\?)*\) AND expired = FALSE/)
        // Restricted (amber) codes never feature: a fresh tile renders Verified.
        expect(q).toMatch(/c\.status NOT IN \(\?(?:,\?)*\)/)
        for (const status of RESTRICTED_COUPON_STATUSES) {
            expect(capturedValues[0]).toContain(status)
        }
        expect(q).toContain('c.site IS NOT NULL')
        expect(q).toContain('ORDER BY s.last_worked_at DESC, s.coupon_id DESC')
        expect(q).toContain('LIMIT ?')
        expect(capturedValues[0]).toContain(8)
    })

    it('a row missing lastWorkedAt fails the zod boundary loudly (drift, not a silent undated tile)', async () => {
        mockRows(
            sql => sql.includes('FROM coupon_signals s'),
            [
                {
                    id: '1',
                    code: 'X',
                    site: 'example.com',
                    title: 'X',
                    discount_type: null,
                    discount_amount: null,
                    minimumOrder: null,
                    minimumOrderCurrency: null,
                },
            ],
        )
        await expect(listRecentlyWorkedCoupons(8)).rejects.toThrow(
            /coupons-db schema drift \[coupons\.recently-worked\]/,
        )
    })
})

describe('listCodesSubmittedByUser ("Download your data" submitted codes, T-12391)', () => {
    it('reads only the caller’s own rows, EVERY status, newest first, and never selects the id', async () => {
        mockRows(
            sql => sql.includes('FROM coupons'),
            [
                {
                    site: 'peepers.com',
                    code: 'MINE15',
                    status: 'pending',
                    expired: false,
                    submissionSource: 'manual',
                    submittedAt: new Date('2026-07-01T09:00:00.000Z'),
                },
                {
                    site: 'gap.com',
                    code: 'OLD10',
                    status: 'invalid',
                    expired: true,
                    submissionSource: 'checkout',
                    // Driver tolerance: an ISO string normalizes to a Date.
                    submittedAt: '2026-06-01T09:00:00.000Z',
                },
            ],
        )

        const rows = await listCodesSubmittedByUser('user-under-test')

        expect(rows).toEqual([
            {
                site: 'peepers.com',
                code: 'MINE15',
                status: 'pending',
                expired: false,
                submissionSource: 'manual',
                submittedAt: new Date('2026-07-01T09:00:00.000Z'),
            },
            {
                site: 'gap.com',
                code: 'OLD10',
                status: 'invalid',
                expired: true,
                submissionSource: 'checkout',
                submittedAt: new Date('2026-06-01T09:00:00.000Z'),
            },
        ])

        expect(capturedQueries).toHaveLength(1)
        const q = capturedQueries[0]!
        expect(q.trim().startsWith('SELECT')).toBe(true)
        expect(q).not.toMatch(/\b(UPDATE|INSERT|DELETE)\b/)
        // Scoped to the caller alone, the user id BOUND, never inlined.
        expect(q).toContain('WHERE submitted_by_user_id = ?')
        expect(capturedValues[0]).toEqual(['user-under-test'])
        // No visibility predicate: an export lists a code the catalog has
        // since marked invalid or expired too, with its current status.
        expect(q).not.toMatch(/status IN \(/)
        expect(q).not.toMatch(/expired = FALSE/)
        // The export never hands out catalog keys.
        expect(q).not.toMatch(/SELECT\s+id\b|,\s*id\s*,/)
        expect(q).toContain('ORDER BY created_at DESC, id DESC')
    })

    it('a row missing submittedAt fails the zod boundary loudly', async () => {
        mockRows(
            sql => sql.includes('FROM coupons'),
            [
                {
                    site: 'peepers.com',
                    code: 'MINE15',
                    status: 'pending',
                    expired: false,
                    submissionSource: 'manual',
                },
            ],
        )
        await expect(listCodesSubmittedByUser('u')).rejects.toThrow(
            /coupons-db schema drift \[account\.submitted-codes\]/,
        )
    })
})

describe('countCodesSubmittedByUser + unlinkCodesSubmittedByUser ("Delete my data", T-12392)', () => {
    it('counts only the caller’s own rows, every status, with the user id bound', async () => {
        mockRows(sql => sql.includes('FROM coupons'), [{ total: 3 }])

        await expect(
            countCodesSubmittedByUser('user-under-test'),
        ).resolves.toBe(3)
        expect(capturedQueries).toHaveLength(1)
        const q = capturedQueries[0]!
        expect(q.trim().startsWith('SELECT')).toBe(true)
        expect(q).toContain('WHERE submitted_by_user_id = ?')
        expect(capturedValues[0]).toEqual(['user-under-test'])
        // Every status: the unlink below has no visibility predicate either,
        // so the count the button reads is exactly what the delete touches.
        expect(q).not.toMatch(/status IN \(/)
        expect(q).not.toMatch(/expired = FALSE/)
    })

    it('the unlink nulls ONE column on the caller’s rows and never deletes a code', async () => {
        executeRawResult = 3

        await expect(
            unlinkCodesSubmittedByUser('user-under-test'),
        ).resolves.toBe(3)
        expect(capturedQueries).toHaveLength(1)
        const q = capturedQueries[0]!.replace(/\s+/g, ' ').trim()
        expect(q).toBe(
            'UPDATE coupons SET submitted_by_user_id = NULL WHERE submitted_by_user_id = ?',
        )
        expect(capturedValues[0]).toEqual(['user-under-test'])
    })
})

// Matchers over the composed SQL of each statement submitShopperCoupon issues.
const isDedupe = (sql: string) => sql.includes('lower(code) = lower(')
const isCap = (sql: string) => sql.includes('submitted_by_user_id = ')
const isInsert = (sql: string) => sql.includes('INSERT INTO coupons')
const isLock = (sql: string) => sql.includes('pg_advisory_xact_lock')
const isKnownStoreProbe = (sql: string) => sql.includes('AS known')

describe('submitShopperCoupon (THIRD sanctioned write: shopper-submitted codes)', () => {
    const INSERTED_ID = '900000000000000007'
    const ARGS = {
        base: 'Ebay.com',
        code: 'SaVe10',
        source: 'manual' as const,
        userId: 'user-uuid-1',
    }

    function queryIndex(match: (sql: string) => boolean) {
        return capturedQueries.findIndex(match)
    }

    // Every test below assumes a KNOWN store unless it says otherwise.
    beforeEach(() => {
        mockRows(isKnownStoreProbe, [{ known: true }])
    })

    it('(g) known-store gate: probes supplier coupons (submission_source IS NULL, no visibility rule) OR a store_configs row, with the lowercase base', async () => {
        mockRows(isCap, [{ total: 0 }])
        mockRows(isInsert, [{ id: INSERTED_ID }])

        await submitShopperCoupon(ARGS)

        const i = queryIndex(isKnownStoreProbe)
        expect(i).toBeGreaterThanOrEqual(0)
        const sql = capturedQueries[i] ?? ''
        // Supplier-sourced coupons only: shopper rows must prove nothing.
        expect(sql).toContain('FROM coupons')
        expect(sql).toContain(onStore('site'))
        expect(sql).toContain('submission_source IS NULL')
        // NOT the user column: ON DELETE SET NULL nulls it for a deleted
        // shopper's rows, which would turn those orphans into 'supplier' rows.
        expect(sql).not.toContain('submitted_by_user_id')
        // No visibility requirement: an all-expired store is still a store.
        expect(sql).not.toContain('status IN (')
        expect(sql).not.toContain('expired = FALSE')
        // The published apply-config table.
        expect(sql).toContain('FROM store_configs')
        expect(sql).toContain(onStore('store_name'))
        expect(capturedValues[i]).toEqual(Array(4).fill('ebay.com'))
    })

    it('(g) an UNKNOWN store throws UnknownStoreError after the locks and BEFORE the dedupe, the cap and the insert', async () => {
        rules = []
        mockRows(isKnownStoreProbe, [{ known: false }])

        await expect(submitShopperCoupon(ARGS)).rejects.toBeInstanceOf(
            UnknownStoreError,
        )

        expect(transactionCount).toBe(1)
        expect(capturedQueries.filter(isLock)).toHaveLength(2)
        expect(capturedQueries.some(isDedupe)).toBe(false)
        expect(capturedQueries.some(isCap)).toBe(false)
        expect(capturedQueries.some(isInsert)).toBe(false)
    })

    it('(g) the gate runs after both locks and before the dedupe', async () => {
        mockRows(isCap, [{ total: 0 }])
        mockRows(isInsert, [{ id: INSERTED_ID }])

        await submitShopperCoupon(ARGS)

        const lastLock = capturedQueries.reduce(
            (last, sql, i) => (isLock(sql) ? i : last),
            -1,
        )
        expect(lastLock).toBeGreaterThanOrEqual(0)
        expect(lastLock).toBeLessThan(queryIndex(isKnownStoreProbe))
        expect(queryIndex(isKnownStoreProbe)).toBeLessThan(queryIndex(isDedupe))
    })

    it('(g) a missing known-store row is a loud error, never "unknown" or "known"', async () => {
        rules = []

        await expect(submitShopperCoupon(ARGS)).rejects.toThrow(
            /known-store query returned no row/,
        )
        expect(capturedQueries.some(isInsert)).toBe(false)
    })

    it('(g) isKnownStore alone reports the probe result, lowercases, and rejects a base that is not a clean hostname', async () => {
        rules = []
        mockRows(isKnownStoreProbe, [{ known: true }])
        await expect(isKnownStore('EBAY.com')).resolves.toBe(true)
        expect(capturedValues[0]?.[0]).toBe('ebay.com')

        capturedQueries = []
        await expect(isKnownStore('eb%y.com')).rejects.toThrow(
            /invalid store base/,
        )
        expect(capturedQueries).toHaveLength(0)
    })

    it('(a) dedupes case-insensitively on the code, with the store page predicate AND visibility rule', async () => {
        mockRows(isInsert, [{ id: INSERTED_ID }])
        mockRows(isCap, [{ total: 0 }])

        await submitShopperCoupon(ARGS)

        const i = queryIndex(isDedupe)
        expect(i).toBeGreaterThanOrEqual(0)
        const sql = capturedQueries[i] ?? ''
        expect(sql).toContain('lower(code) = lower(')
        // The store page's own predicate (onStoreSql), not a re-written one.
        expect(sql).toContain(onStore('site'))
        // The store page's own visibility rule (visibleCouponsWhere): a code
        // the page would NOT show (invalid/expired status) is not "already listed".
        expect(sql).toContain('status IN (')
        expect(sql).toContain('expired = FALSE')
        // Bound: the code as typed, the LOWERCASE base twice
        // (equality, reversed suffix), then the visible-status list.
        expect(capturedValues[i]).toEqual([
            'SaVe10',
            'ebay.com',
            'ebay.com',
            ...VISIBLE_COUPON_STATUSES,
        ])
        expect(capturedValues[i]).not.toContain('invalid')
    })

    it('(b) returns the existing row and inserts nothing when the code is already listed', async () => {
        // A supplier row: nobody submitted it.
        mockRows(isDedupe, [{ id: '812345', submittedByUserId: null }])

        await expect(submitShopperCoupon(ARGS)).resolves.toEqual({
            couponId: '812345',
            created: false,
            submittedByUser: false,
        })
        expect(capturedQueries.some(isInsert)).toBe(false)
        // A duplicate is a hit, not a new submission: it must not burn the
        // shopper's daily allowance, so the cap is never even counted.
        expect(capturedQueries.some(isCap)).toBe(false)
    })

    it("(b) reports whether the already-listed row is this shopper's own (T-6222: only their own code may be vouched for freely)", async () => {
        mockRows(isDedupe, [
            { id: '900000000000000003', submittedByUserId: 'user-uuid-1' },
        ])
        await expect(submitShopperCoupon(ARGS)).resolves.toEqual({
            couponId: '900000000000000003',
            created: false,
            submittedByUser: true,
        })

        rules = []
        capturedQueries = []
        mockRows(isKnownStoreProbe, [{ known: true }])
        mockRows(isDedupe, [
            { id: '900000000000000004', submittedByUserId: 'someone-else' },
        ])
        await expect(submitShopperCoupon(ARGS)).resolves.toMatchObject({
            created: false,
            submittedByUser: false,
        })
        // The lookup selects the submitter alongside the id.
        const sql = capturedQueries[queryIndex(isDedupe)] ?? ''
        expect(sql).toContain('submitted_by_user_id AS "submittedByUserId"')
    })

    it("(c) counts the shopper's submissions in the last 24h and throws ShopperSubmissionLimitError at the cap", async () => {
        mockRows(isCap, [{ total: SHOPPER_DAILY_SUBMISSION_CAP }])

        await expect(submitShopperCoupon(ARGS)).rejects.toBeInstanceOf(
            ShopperSubmissionLimitError,
        )
        expect(capturedQueries.some(isInsert)).toBe(false)

        const i = queryIndex(isCap)
        const sql = capturedQueries[i] ?? ''
        expect(sql).toContain('submitted_by_user_id = ?')
        expect(sql).toContain("created_at > (NOW() AT TIME ZONE 'UTC')")
        expect(sql).toContain("INTERVAL '24 hours'")
        expect(capturedValues[i]).toEqual(['user-uuid-1'])
    })

    it('(c) one below the cap still inserts', async () => {
        mockRows(isCap, [{ total: SHOPPER_DAILY_SUBMISSION_CAP - 1 }])
        mockRows(isInsert, [{ id: INSERTED_ID }])

        await expect(submitShopperCoupon(ARGS)).resolves.toEqual({
            couponId: INSERTED_ID,
            created: true,
            submittedByUser: true,
        })
    })

    it('(d) INSERTs a pending, unexpired row whose id comes from the reserved sequence', async () => {
        mockRows(isCap, [{ total: 0 }])
        mockRows(isInsert, [{ id: INSERTED_ID }])

        const result = await submitShopperCoupon(ARGS)

        expect(result).toEqual({
            couponId: INSERTED_ID,
            created: true,
            submittedByUser: true,
        })
        const i = queryIndex(isInsert)
        const sql = capturedQueries[i] ?? ''
        expect(sql).toContain("nextval('shopper_coupon_id_seq')::text")
        expect(sql).toContain('RETURNING id')
        // Fixed literals live in the SQL text, not in bound values.
        expect(sql).toContain("'pending'")
        expect(sql).toContain('FALSE')
        expect(sql).toContain("(NOW() AT TIME ZONE 'UTC')")
        // Bound values, in column order: code as typed (case preserved), the
        // lowercase base, the empty title (shopperCouponTitle derives one at
        // read time), the description, then the attribution pair.
        expect(capturedValues[i]).toEqual([
            'SaVe10',
            'ebay.com',
            '',
            SHOPPER_COUPON_DESCRIPTION,
            'user-uuid-1',
            'manual',
        ])
    })

    it('(e) runs the lock, dedupe and insert in ONE transaction, lock first', async () => {
        mockRows(isCap, [{ total: 0 }])
        mockRows(isInsert, [{ id: INSERTED_ID }])

        await submitShopperCoupon(ARGS)

        expect(transactionCount).toBe(1)
        const lock = queryIndex(isLock)
        expect(lock).toBeGreaterThanOrEqual(0)
        // Locks first, then check, then write: that order is what makes two
        // concurrent submits of one code produce one row.
        expect(lock).toBeLessThan(queryIndex(isDedupe))
        expect(queryIndex(isDedupe)).toBeLessThan(queryIndex(isCap))
        expect(queryIndex(isCap)).toBeLessThan(queryIndex(isInsert))
    })

    it('takes the per-user lock BEFORE the code lock (fixed order), each in its own two-int class', async () => {
        mockRows(isCap, [{ total: 0 }])
        mockRows(isInsert, [{ id: INSERTED_ID }])

        await submitShopperCoupon(ARGS)

        const locks = capturedQueries
            .map((sql, i) => ({ sql, values: capturedValues[i] }))
            .filter(q => isLock(q.sql))
        expect(locks).toHaveLength(2)
        for (const lock of locks) {
            expect(lock.sql).toContain(
                'pg_advisory_xact_lock(?::int, hashtext(',
            )
        }
        // [class, key]: user lock first (key = user id), then the code lock
        // (key = lowercase base + ':' + lowercase code, so case variants share it).
        expect(locks[0]?.values).toEqual([7101, 'user-uuid-1'])
        expect(locks[1]?.values).toEqual([7102, 'ebay.com:save10'])
        // And both precede the daily-cap count they protect.
        expect(queryIndex(isCap)).toBeGreaterThan(
            capturedQueries.lastIndexOf(locks[1]?.sql ?? ''),
        )
    })

    it.each([
        ['empty', ''],
        ['too short', 'ab'],
        ['inner space', 'a b c'],
        ['markup', '<script>'],
        ['41 characters', 'a'.repeat(41)],
    ])(
        'rejects an invalid code (%s) with a plain Error before any SQL',
        async (_label, code) => {
            await expect(
                submitShopperCoupon({ ...ARGS, code }),
            ).rejects.toThrow('invalid shopper code')
            expect(transactionCount).toBe(0)
            expect(capturedQueries).toHaveLength(0)
        },
    )

    it('trims the code before storing it (the repo normalizes, not just the caller)', async () => {
        mockRows(isCap, [{ total: 0 }])
        mockRows(isInsert, [{ id: INSERTED_ID }])

        await submitShopperCoupon({ ...ARGS, code: '  SaVe10 ' })

        expect(capturedValues[queryIndex(isInsert)]?.[0]).toBe('SaVe10')
    })

    it.each([
        ['LIKE wildcard %', 'ebay%.com'],
        ['LIKE wildcard _', 'eb_y.com'],
        ['space', 'ebay .com'],
        ['path', 'ebay.com/x'],
        ['scheme', 'https://ebay.com'],
        ['empty', ''],
    ])(
        'rejects a base that is not a clean hostname (%s) before any SQL',
        async (_label, base) => {
            await expect(
                submitShopperCoupon({ ...ARGS, base }),
            ).rejects.toThrow(/invalid store base/)
            expect(transactionCount).toBe(0)
            expect(capturedQueries).toHaveLength(0)
        },
    )

    it('an invalid base is echoed into the error message truncated to 64 chars (it is untrusted input)', async () => {
        const hostile = `${'x'.repeat(64)}${'LEAK'.repeat(500)}%`

        const error = await submitShopperCoupon({
            ...ARGS,
            base: hostile,
        }).catch((e: unknown) => e)

        expect(error).toBeInstanceOf(Error)
        const message = (error as Error).message
        expect(message).toContain('x'.repeat(64))
        expect(message).not.toContain('LEAK')
        expect(message.length).toBeLessThan(150)
    })

    it('a missing daily-count row is a loud error, never "zero submissions"', async () => {
        mockRows(isCap, [])

        await expect(submitShopperCoupon(ARGS)).rejects.toThrow(
            /daily-count query returned no row/,
        )
        expect(capturedQueries.some(isInsert)).toBe(false)
    })

    it('records a checkout capture with source=checkout', async () => {
        mockRows(isCap, [{ total: 0 }])
        mockRows(isInsert, [{ id: INSERTED_ID }])

        await submitShopperCoupon({ ...ARGS, source: 'checkout' })

        const values = capturedValues[queryIndex(isInsert)] ?? []
        expect(values[values.length - 1]).toBe('checkout')
    })

    it('an INSERT that returns no row is a loud error, never a silent created:true', async () => {
        mockRows(isCap, [{ total: 0 }])
        mockRows(isInsert, [])

        await expect(submitShopperCoupon(ARGS)).rejects.toThrow(
            /submitShopperCoupon/,
        )
    })
})

describe('coupon_signals writers: the catalog existence check is folded into the one write statement', () => {
    const WRITERS = [
        {
            name: 'writeWorkedSignal',
            write: (client?: Parameters<typeof writeWorkedSignal>[1]) =>
                writeWorkedSignal('42', client),
            values: ['42', '42'],
            owns: 'last_worked_at = EXCLUDED.last_worked_at',
        },
        {
            name: 'writeFailedSignal',
            write: (client?: Parameters<typeof writeFailedSignal>[2]) =>
                writeFailedSignal('42', 'min spend', client),
            values: ['42', 'min spend', '42'],
            owns: 'fail_count = coupon_signals.fail_count + 1',
        },
        {
            name: 'writeUsageSignal',
            write: (client?: Parameters<typeof writeUsageSignal>[1]) =>
                writeUsageSignal('42', client),
            values: ['42', '42'],
            owns: 'work_count = coupon_signals.work_count + 1',
        },
    ] as const

    for (const writer of WRITERS) {
        describe(writer.name, () => {
            it('is ONE INSERT ... SELECT ... WHERE EXISTS (catalog row) ON CONFLICT ... RETURNING statement, ids bound never inlined', async () => {
                mockRows(
                    sql => sql.includes('INSERT INTO coupon_signals'),
                    [{ failWeight: 0 }],
                )

                await writer.write()

                expect(capturedQueries).toHaveLength(1)
                expect(capturedQueries[0]).toMatch(
                    /INSERT INTO coupon_signals \([^)]+\)\s+SELECT[\s\S]*WHERE EXISTS \(SELECT 1 FROM coupons WHERE id = \?::text\)\s+ON CONFLICT \(coupon_id\) DO UPDATE SET[\s\S]*RETURNING fail_weight AS "failWeight"/,
                )
                expect(capturedQueries[0]).toContain(writer.owns)
                expect(capturedValues[0]).toEqual(writer.values)
                // Status-agnostic: a hidden or expired catalog row is still a
                // catalog row, so a stale cached card's vote is not an error.
                expect(capturedQueries[0]).not.toMatch(/status|expired/i)
                // UTC wall-clock into timestamp(3) columns, like the other
                // app writes in this file.
                expect(capturedQueries[0]).toContain(
                    "(NOW() AT TIME ZONE 'UTC')",
                )
                expect(capturedQueries[0]).toContain(
                    'updated_at = EXCLUDED.updated_at',
                )
            })

            it('resolves the written row (its fail_weight) when the id is a catalog row', async () => {
                mockRows(
                    sql => sql.includes('INSERT INTO coupon_signals'),
                    [{ failWeight: 4 }],
                )

                expect(await writer.write()).toEqual({ failWeight: 4 })
            })

            it('resolves null when the statement returns no row: the id is not a catalog row and nothing was written', async () => {
                mockRows(sql => sql.includes('INSERT INTO coupon_signals'), [])

                expect(await writer.write()).toBeNull()
                expect(capturedQueries).toHaveLength(1)
            })

            it('a returned row that drifts from the schema is a loud error, never a silent write', async () => {
                mockRows(
                    sql => sql.includes('INSERT INTO coupon_signals'),
                    [{ failWeight: 'lots' }],
                )

                await expect(writer.write()).rejects.toThrow(/schema drift/)
            })

            it('runs on the transaction client it is handed, not the singleton', async () => {
                const txQueryRaw = vi.fn(async () => [{ failWeight: 0 }])

                await writer.write({ $queryRaw: txQueryRaw } as never)

                expect(txQueryRaw).toHaveBeenCalledTimes(1)
                expect(capturedQueries).toHaveLength(0)
            })
        })
    }

    it('the failed writer binds a null reason as null (typed text), never the string "null"', async () => {
        mockRows(
            sql => sql.includes('INSERT INTO coupon_signals'),
            [{ failWeight: 0 }],
        )

        await writeFailedSignal('42', null)

        expect(capturedValues[0]).toEqual(['42', null, '42'])
        expect(capturedQueries[0]).toContain('?::text')
    })
})

describe('listStoreCoupons: the last real try of each code (T-28514)', () => {
    const TRIED = '2026-12-10T08:15:30.000Z'

    async function read(rows: object[]) {
        mockRows(
            sql => sql.includes('FROM coupons') && sql.includes('LIMIT'),
            rows.map(row => ({ ...couponFixture, isSupplier: true, ...row })),
        )
        mockRows(
            sql => sql.includes('COUNT(*)::int AS total'),
            [storeAggregateRow(rows.length)],
        )
        return listStoreCoupons('example.com', 10)
    }

    it('comes back beside the rows, only for the codes that have one', async () => {
        const { coupons, lastRealTries } = await read([
            { id: 1, lastRealTryAt: TRIED, lastRealTryResult: 'refused' },
            { id: 2, ...NO_REAL_TRY },
        ])
        expect([...lastRealTries]).toEqual([
            ['1', { at: new Date(TRIED), result: 'refused' }],
        ])
        expect(coupons).toHaveLength(2)
        for (const coupon of coupons) {
            expect(Object.keys(coupon).join()).not.toMatch(/realTry/i)
        }
    })

    it('says "works" for no code of a shop that takes any code, "refused" still', async () => {
        const site = STORES_THAT_ACCEPT_ANY_CODE[0]!
        const { lastRealTries } = await read([
            { id: 1, site, lastRealTryAt: TRIED, lastRealTryResult: 'works' },
            { id: 2, site, lastRealTryAt: TRIED, lastRealTryResult: 'refused' },
        ])
        expect([...lastRealTries.keys()]).toEqual(['2'])
    })

    it('a result it does not know fails loudly', async () => {
        await expect(
            read([{ id: 1, lastRealTryAt: TRIED, lastRealTryResult: 'maybe' }]),
        ).rejects.toThrow()
    })
})
