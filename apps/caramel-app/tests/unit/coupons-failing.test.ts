import {
    FAILING_MIN_FAIL_WEIGHT,
    FAILING_WINDOW_DAYS,
    isRecentlyFailing,
    isRecentlyRefused,
    KEEPS_FAILING_MIN_FAIL_WEIGHT,
    keepsFailing,
    MAX_LOW_TRUST_FAIL_WEIGHT,
    PROVEN_COUPON_STATUSES,
    REFUSED_MIN_FAIL_WEIGHT,
    RESTRICTED_COUPON_STATUSES,
    SOURCE_DROPPED_MIN_DAYS,
} from '@/lib/coupons'
import { listCoupons, listStoreCoupons } from '@/lib/couponsRepo'
import { formatFailedAgo } from '@/lib/relativeTime'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// #288 first slice: a code that keeps failing SINKS below the rest and is never
// hidden. Three layers are pinned here:
//   * isRecentlyFailing — the one TS predicate (edge cases: no signal, one
//     failure, a later success, an old failure).
//   * the SQL twin in couponsRepo — composed into ORDER BY on store-scoped
//     reads only, never into the WHERE (sink, not hide), with the same numbers.
//   * formatFailedAgo — the card's truthful "Reported not working" wording.
// The repo tests mock `@/lib/prisma` and assert on the composed `.sql` string
// (docs/agent/gotchas.md: a nested Prisma.sql fragment inlines into the parent).
const NOW = Date.parse('2026-10-10T12:00:00.000Z')
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

function ago(ms: number): string {
    return new Date(NOW - ms).toISOString()
}

describe('keepsFailing (the collapse threshold, a stricter isRecentlyFailing)', () => {
    it('the collapse threshold is above the sink threshold', () => {
        expect(FAILING_MIN_FAIL_WEIGHT).toBe(4)
        expect(KEEPS_FAILING_MIN_FAIL_WEIGHT).toBe(6)
        expect(KEEPS_FAILING_MIN_FAIL_WEIGHT).toBeGreaterThan(
            FAILING_MIN_FAIL_WEIGHT,
        )
    })

    it('no signal, or a sink-only quorum → false', () => {
        expect(keepsFailing({}, NOW)).toBe(false)
        expect(keepsFailing({ failWeight: 0, lastFailedAt: null }, NOW)).toBe(
            false,
        )
        expect(
            keepsFailing(
                {
                    failWeight: FAILING_MIN_FAIL_WEIGHT,
                    lastFailedAt: ago(HOUR),
                },
                NOW,
            ),
        ).toBe(false)
    })

    it('the threshold itself (a recent quorum, no success) → true', () => {
        expect(
            keepsFailing(
                {
                    failWeight: KEEPS_FAILING_MIN_FAIL_WEIGHT,
                    lastFailedAt: ago(HOUR),
                },
                NOW,
            ),
        ).toBe(true)
        expect(
            keepsFailing(
                {
                    failWeight: KEEPS_FAILING_MIN_FAIL_WEIGHT - 1,
                    lastFailedAt: ago(HOUR),
                },
                NOW,
            ),
        ).toBe(false)
    })

    it('a worked stamp alone never clears it: a success clears failures only through the worked quorum folded into failWeight (couponSignals.recomputeFailWeight)', () => {
        expect(
            keepsFailing(
                {
                    failWeight: 50,
                    lastFailedAt: ago(2 * DAY),
                    lastWorkedAt: ago(DAY),
                },
                NOW,
            ),
        ).toBe(true)
        expect(
            keepsFailing(
                {
                    failWeight: 8,
                    lastFailedAt: ago(DAY),
                    lastWorkedAt: ago(5 * DAY),
                },
                NOW,
            ),
        ).toBe(true)
        // A cleared quorum is failWeight 0: nothing left to collapse.
        expect(
            keepsFailing(
                {
                    failWeight: 0,
                    lastFailedAt: ago(2 * DAY),
                    lastWorkedAt: ago(DAY),
                },
                NOW,
            ),
        ).toBe(false)
    })

    it('failures outside the 30-day window no longer count', () => {
        expect(
            keepsFailing(
                {
                    failWeight: 10,
                    lastFailedAt: ago((FAILING_WINDOW_DAYS + 1) * DAY),
                },
                NOW,
            ),
        ).toBe(false)
        expect(
            keepsFailing(
                {
                    failWeight: 10,
                    lastFailedAt: ago((FAILING_WINDOW_DAYS - 1) * DAY),
                },
                NOW,
            ),
        ).toBe(true)
    })

    it('an unparseable timestamp is "no signal", never "keeps failing"', () => {
        expect(
            keepsFailing({ failWeight: 9, lastFailedAt: 'not a date' }, NOW),
        ).toBe(false)
    })
})

describe('isRecentlyFailing', () => {
    it('no signal at all → false (absent is never "failing")', () => {
        expect(isRecentlyFailing({}, NOW)).toBe(false)
        expect(
            isRecentlyFailing(
                { failWeight: 0, lastFailedAt: null, lastWorkedAt: null },
                NOW,
            ),
        ).toBe(false)
    })

    it('one forged anonymous trio (weight 3) is noise → false; the threshold itself → true', () => {
        expect(
            isRecentlyFailing(
                {
                    failWeight: FAILING_MIN_FAIL_WEIGHT - 1,
                    lastFailedAt: ago(HOUR),
                },
                NOW,
            ),
        ).toBe(false)
        expect(
            isRecentlyFailing(
                {
                    failWeight: FAILING_MIN_FAIL_WEIGHT,
                    lastFailedAt: ago(HOUR),
                },
                NOW,
            ),
        ).toBe(true)
    })

    it('failures with no success ever → true', () => {
        expect(
            isRecentlyFailing(
                { failWeight: 5, lastFailedAt: ago(DAY), lastWorkedAt: null },
                NOW,
            ),
        ).toBe(true)
    })

    it('a worked stamp AFTER the last failure does not reset it by itself (one forged success must not undo the quorum) → true; a cleared quorum (failWeight 0) → false', () => {
        expect(
            isRecentlyFailing(
                {
                    failWeight: 9,
                    lastFailedAt: ago(2 * DAY),
                    lastWorkedAt: ago(DAY),
                },
                NOW,
            ),
        ).toBe(true)
        expect(
            isRecentlyFailing(
                {
                    failWeight: 0,
                    lastFailedAt: ago(2 * DAY),
                    lastWorkedAt: ago(DAY),
                },
                NOW,
            ),
        ).toBe(false)
    })

    it('a success BEFORE the last failure does not save it → true', () => {
        expect(
            isRecentlyFailing(
                {
                    failWeight: 4,
                    lastFailedAt: ago(DAY),
                    lastWorkedAt: ago(5 * DAY),
                },
                NOW,
            ),
        ).toBe(true)
    })

    it('a failure older than the window expires → false; just inside → true', () => {
        const windowMs = FAILING_WINDOW_DAYS * DAY
        expect(
            isRecentlyFailing(
                { failWeight: 10, lastFailedAt: ago(windowMs + 1) },
                NOW,
            ),
        ).toBe(false)
        expect(
            isRecentlyFailing(
                { failWeight: 10, lastFailedAt: ago(windowMs - 1) },
                NOW,
            ),
        ).toBe(true)
    })

    it('an unparseable or far-future lastFailedAt → false', () => {
        expect(
            isRecentlyFailing({ failWeight: 4, lastFailedAt: 'garbage' }, NOW),
        ).toBe(false)
        expect(
            isRecentlyFailing(
                {
                    failWeight: 4,
                    lastFailedAt: new Date(NOW + DAY).toISOString(),
                },
                NOW,
            ),
        ).toBe(false)
    })

    it('accepts Date values as well as ISO strings', () => {
        expect(
            isRecentlyFailing(
                {
                    failWeight: 4,
                    lastFailedAt: new Date(NOW - HOUR),
                    lastWorkedAt: new Date(NOW - 3 * DAY),
                },
                NOW,
            ),
        ).toBe(true)
    })
})

describe('formatFailedAgo', () => {
    it('absent / unparseable → null', () => {
        expect(formatFailedAgo(null, NOW)).toBeNull()
        expect(formatFailedAgo(undefined, NOW)).toBeNull()
        expect(formatFailedAgo('nope', NOW)).toBeNull()
    })

    it('under an hour → "just now" (never "0h ago")', () => {
        expect(formatFailedAgo(ago(0), NOW)).toBe(
            'Reported not working just now',
        )
        expect(formatFailedAgo(ago(HOUR - 1), NOW)).toBe(
            'Reported not working just now',
        )
    })

    it('hours, then days', () => {
        expect(formatFailedAgo(ago(3 * HOUR), NOW)).toBe(
            'Reported not working 3h ago',
        )
        expect(formatFailedAgo(ago(DAY), NOW)).toBe(
            'Reported not working 1d ago',
        )
        expect(formatFailedAgo(ago(20 * DAY), NOW)).toBe(
            'Reported not working 20d ago',
        )
    })
})

// The sourceDroppedSql() fragment as it renders (couponsRepo.ts), for RegExp use.
// Proven = a green-tier status, or a minimum spend proven with its amount (T-28514).
const PROVEN = String.raw`\(status IN \(\?\) OR \(status = \? AND minimum_order IS NOT NULL AND minimum_order_currency IS NOT NULL\)\)`
const DROPPED = String.raw`\(NOT ${PROVEN} AND status NOT IN \(\?(,\s*\?)*\) AND source_dropped_at IS NOT NULL AND source_dropped_at < \(NOW\(\) AT TIME ZONE 'UTC'\) - \(\?::int \* INTERVAL '1 day'\)\)`

let capturedQueries: { sql: string; values: unknown[] }[] = []

vi.mock('@/lib/prisma', () => ({
    default: {
        $queryRaw: (arg: { sql: string; values: unknown[] }) => {
            capturedQueries.push({ sql: arg.sql, values: arg.values })
            return Promise.resolve([])
        },
    },
}))

beforeEach(() => {
    capturedQueries = []
})

function listQuery() {
    const q = capturedQueries.find(
        c => c.sql.includes('FROM coupons') && c.sql.includes('LIMIT'),
    )
    expect(q, 'a list query was issued').toBeDefined()
    return q!
}

/** The text after ORDER BY (the whole tail of the list query). */
function orderBy(sql: string): string {
    return sql.slice(sql.indexOf('ORDER BY'))
}

/** The text before ORDER BY, i.e. the SELECT + WHERE. */
function beforeOrderBy(sql: string): string {
    return sql.slice(0, sql.indexOf('ORDER BY'))
}

/** Which rows a query keeps: its innermost WHERE, without the columns it reads. */
function rowFilter(sql: string): string {
    const until = sql.includes('ORDER BY') ? beforeOrderBy(sql) : sql
    expect(until).toContain('WHERE')
    return until.slice(until.lastIndexOf('WHERE'))
}

describe('failing codes sink in SQL on store-scoped reads (sink, never hide)', () => {
    it('listStoreCoupons orders the failing flag first, then the ranking order', async () => {
        await listStoreCoupons('example.com', 20)

        const { sql, values } = listQuery()
        const order = orderBy(sql)
        expect(order).toMatch(/^ORDER BY \(id IN \(\s*SELECT s\.coupon_id/)
        expect(order).toContain('FROM coupon_signals s')
        expect(order).toContain('s.fail_weight >= ?')
        expect(order).toContain('s.last_failed_at >')
        // A success is NOT compared here: it clears failures through the worked
        // quorum folded into fail_weight, so one forged success cannot un-sink.
        expect(order).not.toContain('last_worked_at')
        // false (not failing) sorts first; proof, then the ranking order, break ties.
        expect(order).toMatch(
            new RegExp(
                String.raw`\)\) ASC, ${PROVEN} DESC, \(status IN \(\?(,\s*\?)*\)\) DESC, ${DROPPED} ASC, \(id IN \(\s*SELECT s\.coupon_id[\s\S]*?\)\) ASC, CASE WHEN ${PROVEN} THEN updated_at END DESC NULLS LAST, rating DESC, created_at DESC, id DESC\s+LIMIT`,
            ),
        )
        // The thresholds are the coupons.ts constants, bound as parameters.
        expect(values).toContain(FAILING_MIN_FAIL_WEIGHT)
        expect(values).toContain(FAILING_WINDOW_DAYS)
    })

    it('keeps-failing is the SECOND ordering key: merely-failing codes precede it, ranking breaks ties', async () => {
        await listStoreCoupons('example.com', 20)

        const { sql, values } = listQuery()
        const order = orderBy(sql)
        // Three coupon_signals subqueries (sink, then collapse, then refused
        // inside the proof tier, T-13810), all ASC, then ranking.
        expect(order.match(/FROM coupon_signals s/g)).toHaveLength(3)
        expect(order).toMatch(
            /\)\) ASC,\s*\(id IN \(\s*SELECT s\.coupon_id[\s\S]*\)\) ASC, \(\(?status IN [\s\S]* DESC NULLS LAST, rating DESC, created_at DESC, id DESC\s+LIMIT/,
        )
        // Each subquery binds its own fail_weight threshold, in sink-then-collapse order.
        expect(values.indexOf(FAILING_MIN_FAIL_WEIGHT)).toBeGreaterThanOrEqual(
            0,
        )
        expect(values.indexOf(KEEPS_FAILING_MIN_FAIL_WEIGHT)).toBeGreaterThan(
            values.indexOf(FAILING_MIN_FAIL_WEIGHT),
        )
    })

    it('proven codes lead each group, freshest proof first, then restricted ones, BEFORE rating (shopmicas.com, 2026-10-29: codes proven that day ranked below 20 older or unverified ones)', async () => {
        await listStoreCoupons('example.com', 20)

        const { sql, values } = listQuery()
        const order = orderBy(sql)
        // After both failing sinks, before the rating order.
        expect(order).toMatch(
            new RegExp(
                String.raw`\)\) ASC, ${PROVEN} DESC, \(status IN \(\?(,\s*\?)*\)\) DESC, ${DROPPED} ASC, \(id IN \(\s*SELECT s\.coupon_id[\s\S]*?\)\) ASC, CASE WHEN ${PROVEN} THEN updated_at END DESC NULLS LAST, rating DESC, created_at DESC, id DESC\s+LIMIT`,
            ),
        )
        // Among proven codes, the most recently proven lead (updated_at is
        // the pipeline row's own timestamp, moved by each verdict).
        // The statuses come from coupons.ts, bound as parameters, proven first.
        const proven = values.indexOf(PROVEN_COUPON_STATUSES[0])
        expect(PROVEN_COUPON_STATUSES).toEqual(['valid'])
        expect(proven).toBeGreaterThanOrEqual(0)
        for (const status of RESTRICTED_COUPON_STATUSES) {
            expect(values.lastIndexOf(status)).toBeGreaterThan(proven)
        }
        // Proof only ORDERS: the WHERE (and so the count) is unchanged.
        expect(beforeOrderBy(sql)).not.toMatch(/\) DESC/)
    })

    it('a code a store refused goes after the unrefused codes of its OWN proof tier, never across one (T-13810)', async () => {
        await listStoreCoupons('example.com', 20)

        const { sql, values } = listQuery()
        const order = orderBy(sql)
        // proven DESC, restricted DESC (together: the tier), then dropped at
        // every source ASC (unverified rows only), then refused ASC, then
        // freshness of proof: both keys sit strictly inside a tier.
        expect(order).toMatch(
            new RegExp(
                String.raw`${PROVEN} DESC, \(status IN \(\?(,\s*\?)*\)\) DESC, ${DROPPED} ASC, \(id IN \(\s*SELECT s\.coupon_id\s+FROM coupon_signals s\s+WHERE s\.fail_weight >= \?`,
            ),
        )
        // Its threshold is coupons.ts's, bound after the sink and collapse ones.
        expect(REFUSED_MIN_FAIL_WEIGHT).toBe(1)
        expect(values.lastIndexOf(REFUSED_MIN_FAIL_WEIGHT)).toBeGreaterThan(
            values.indexOf(KEEPS_FAILING_MIN_FAIL_WEIGHT),
        )
    })

    it('listCoupons with a site uses the same sinking order', async () => {
        await listCoupons({ baseSite: 'example.com', limit: 20, skip: 20 })

        const { sql } = listQuery()
        expect(orderBy(sql)).toMatch(
            /^ORDER BY \(id IN \(\s*SELECT s\.coupon_id/,
        )
        expect(orderBy(sql)).toContain(
            'DESC NULLS LAST, rating DESC, created_at DESC, id DESC',
        )
    })

    it('listCoupons WITHOUT a site (browse/search) ranks like a store page: proven codes first', async () => {
        await listCoupons({ limit: 10, skip: 0 })
        const browse = orderBy(listQuery().sql)
        capturedQueries.length = 0
        await listCoupons({ limit: 10, skip: 0, baseSite: 'example.com' })

        expect(browse).toBe(orderBy(listQuery().sql))
    })

    it('a search that names a store puts that store first, another search does not', async () => {
        await listCoupons({ limit: 10, skip: 0, search: 'Nike' })
        const named = listQuery()
        expect(orderBy(named.sql)).toMatch(
            /^ORDER BY \(site = \? OR site LIKE \?\) IS TRUE DESC, \(id IN/,
        )
        expect(named.values).toEqual(expect.arrayContaining(['nike', 'nike.%']))

        capturedQueries.length = 0
        await listCoupons({ limit: 10, skip: 0, search: 'me@mail.com' })
        expect(orderBy(listQuery().sql)).not.toContain('site LIKE')
    })

    it('the store page never filters: coupon_signals appears in ORDER BY only, and the count is untouched', async () => {
        await listStoreCoupons('example.com', 20)

        for (const q of capturedQueries) {
            expect(beforeOrderBy(q.sql)).not.toContain('coupon_signals')
            expect(beforeOrderBy(q.sql)).not.toContain('source_dropped_at')
        }
        const counts = capturedQueries.filter(q => !q.sql.includes('LIMIT'))
        expect(counts.length).toBeGreaterThan(0)
        for (const q of counts) {
            expect(q.sql).not.toContain('coupon_signals')
        }
    })

    it('the extension store listing leaves out ONLY a code both dropped at every source AND refused, in the list and its count alike', async () => {
        await listCoupons({ baseSite: 'example.com', limit: 20, skip: 0 })

        // The list and its count come from the same rows of one read.
        expect(capturedQueries).toHaveLength(1)
        for (const q of capturedQueries) {
            expect(q.sql).toMatch(/SELECT id FROM listed/)
            expect(q.sql).toMatch(/SELECT COUNT\(\*\) FROM listed/)
            const where = beforeOrderBy(q.sql)
            // One filter, and it is the conjunction: neither half alone removes a code.
            expect(where.match(/FROM coupon_signals s/g)).toHaveLength(1)
            expect(where).toMatch(
                new RegExp(
                    String.raw`NOT \(${DROPPED} AND \(id IN \(\s*SELECT s\.coupon_id\s+FROM coupon_signals s\s+WHERE s\.fail_weight >= \?`,
                ),
            )
            expect(q.values).toContain(SOURCE_DROPPED_MIN_DAYS)
            expect(q.values).toContain(REFUSED_MIN_FAIL_WEIGHT)
        }
    })

    it('a listing WITHOUT a site (browse/search) filters nothing on sources or signals', async () => {
        await listCoupons({ limit: 10, skip: 0 })

        for (const q of capturedQueries) {
            expect(rowFilter(q.sql)).not.toContain('source_dropped_at')
            expect(rowFilter(q.sql)).not.toContain('coupon_signals')
        }
    })

    it('a code must be dropped for a month before it counts as dropped', () => {
        expect(SOURCE_DROPPED_MIN_DAYS).toBe(30)
    })
})

describe('isRecentlyRefused: one step inside the tier, never more (T-13810)', () => {
    const now = Date.parse('2026-11-04T12:00:00Z')
    const hourAgo = new Date(now - 60 * 60 * 1000).toISOString()

    it('one distinct reporter of any trust is enough to order a code after its unrefused peers', () => {
        expect(
            isRecentlyRefused({ failWeight: 1, lastFailedAt: hourAgo }, now),
        ).toBe(true)
        // The whole low-trust pool weighs exactly this much, so no swarm of
        // anonymous reports reaches the sink: refused is all it can do.
        expect(MAX_LOW_TRUST_FAIL_WEIGHT).toBe(REFUSED_MIN_FAIL_WEIGHT)
        expect(MAX_LOW_TRUST_FAIL_WEIGHT).toBeLessThan(FAILING_MIN_FAIL_WEIGHT)
        expect(
            isRecentlyFailing({ failWeight: 1, lastFailedAt: hourAgo }, now),
        ).toBe(false)
    })

    it('a cleared quorum, a stale failure or no timestamp is not refused', () => {
        expect(
            isRecentlyRefused({ failWeight: 0, lastFailedAt: hourAgo }, now),
        ).toBe(false)
        const stale = new Date(
            now - (FAILING_WINDOW_DAYS + 1) * 24 * 60 * 60 * 1000,
        ).toISOString()
        expect(
            isRecentlyRefused({ failWeight: 3, lastFailedAt: stale }, now),
        ).toBe(false)
        expect(
            isRecentlyRefused({ failWeight: 3, lastFailedAt: null }, now),
        ).toBe(false)
    })

    it('every sunk code is also refused, so the tier order never contradicts the sink', () => {
        for (const failWeight of [4, 6, 12])
            expect(
                isRecentlyRefused({ failWeight, lastFailedAt: hourAgo }, now),
            ).toBe(true)
    })
})
