// src/lib/storeDemand.ts
//
// Which stores shoppers actually run Caramel on, for the coupons pipeline
// (2026-12-03). The pipeline's verify queue is far longer than what it can prove
// in a day and was ordered newest-scrape-first, with no idea where shoppers are,
// so stores shoppers use could sit with no proven code while their codes waited.
// This read gives the pipeline the demand signal so it can verify those first.
//
// Source: coupon_signal_reporters (one row per coupon x outcome x reporter,
// written when the extension reports a code worked or failed). AGGREGATES ONLY:
// the wire carries a per-store count of distinct reporters, never a reporter
// hash, user id or coupon id, so nothing here identifies a shopper.
import { Prisma } from '@/generated/prisma/client'
import prisma from '@/lib/prisma'
import { z } from 'zod'

export const StoreDemandQuerySchema = z.object({
    days: z.coerce.number().int().min(1).max(90).default(30),
    limit: z.coerce.number().int().min(1).max(5000).default(1000),
})

export type StoreDemandQuery = z.infer<typeof StoreDemandQuerySchema>

// Raw-query driver types: COUNT() is int8 and arrives as a string or bigint, so
// coerce. A missing site is a drift and must throw, not become "null".
const StoreDemandRowSchema = z.object({
    site: z.string().min(1),
    shoppers: z.coerce.number().int().nonnegative(),
    failed: z.coerce.number().int().nonnegative(),
    worked: z.coerce.number().int().nonnegative(),
})

export type StoreDemandWire = z.infer<typeof StoreDemandRowSchema>

/**
 * Stores ranked by distinct shoppers who reported a code there in the last
 * `days` days, busiest first. `failed`/`worked` count reporter rows per outcome.
 */
export async function listStoreDemand(
    query: StoreDemandQuery,
): Promise<StoreDemandWire[]> {
    const since = new Date(Date.now() - query.days * 24 * 60 * 60 * 1000)
    const rows = await prisma.$queryRaw<unknown[]>(Prisma.sql`
        SELECT c.site AS site,
               COUNT(DISTINCT r.reporter_hash) AS shoppers,
               COUNT(*) FILTER (WHERE r.outcome = 'failed') AS failed,
               COUNT(*) FILTER (WHERE r.outcome = 'worked') AS worked
          FROM coupon_signal_reporters r
          JOIN coupons c ON c.id = r.coupon_id
         WHERE r.last_at > ${since}
         GROUP BY c.site
         ORDER BY shoppers DESC, c.site ASC
         LIMIT ${query.limit}
    `)
    return z.array(StoreDemandRowSchema).parse(rows)
}
