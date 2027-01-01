// src/lib/shopperOutcomes.ts
//
// What signed-in shoppers saw over the last N days, for the coupons pipeline's
// daily email (T-23785, 2026-12-06). The email counted what the pipeline did
// and nothing about whether shoppers got a working code.
//
// Source: coupon_reports, one row per (signed-in user, coupon, outcome, UTC day),
// written by POST /api/coupons/[id]/report for BOTH outcomes. That symmetry is
// why it is read here and not coupon_signal_reporters: that table keeps a
// 'worked' row only when an established account clears an open failure quorum,
// while every failure keeps one, so a worked/failed ratio read from it is near
// zero by construction. Anonymous reports never reach coupon_reports
// (deliberate, see the report route), so every figure is signed-in only, and
// the wire says so in its key.
//
// A TRY (T-30170) is one shopper at one shop on one UTC day, however many codes
// were tried there: that is what the shopper experiences. It counts as a win when
// at least one code worked. Per-code counts cannot say this: nine refused codes
// and then a working one is a good try, not ten percent.
//
// AGGREGATES ONLY: counts, never a user id, coupon id or code.
import { Prisma } from '@/generated/prisma/client'
import prisma from '@/lib/prisma'
import { z } from 'zod'

export const ShopperOutcomesQuerySchema = z.object({
    days: z.coerce.number().int().min(1).max(90).default(7),
})

export type ShopperOutcomesQuery = z.infer<typeof ShopperOutcomesQuerySchema>

// COUNT() is int8 and arrives as a string or bigint; a missing column is a
// drift and must throw, not become 0.
const count = z.coerce.number().int().nonnegative()
const ShopperOutcomesRowSchema = z.object({
    worked: count,
    failed: count,
    shoppers_with_a_win: count,
    shoppers_reporting: count,
    tries: count,
    tries_with_a_win: count,
})

export type ShopperOutcomesWire = {
    days: number
    signedIn: {
        worked: number
        failed: number
        shoppersWithAWin: number
        shoppersReporting: number
        tries: number
        triesWithAWin: number
    }
}

export async function readShopperOutcomes(
    query: ShopperOutcomesQuery,
): Promise<ShopperOutcomesWire> {
    const since = new Date(Date.now() - query.days * 24 * 60 * 60 * 1000)
    const rows = await prisma.$queryRaw<unknown[]>(Prisma.sql`
        WITH reports AS (
            SELECT r.user_id, r.outcome, c.site,
                   date_trunc('day', r.created_at) AS day
              FROM coupon_reports r
              JOIN coupons c ON c.id = r.coupon_id
             WHERE r.created_at > ${since}
               AND r.user_id IS NOT NULL
        ), tries AS (
            SELECT bool_or(outcome = 'worked') AS won
              FROM reports
             GROUP BY user_id, site, day
        )
        SELECT COUNT(*) FILTER (WHERE outcome = 'worked') AS worked,
               COUNT(*) FILTER (WHERE outcome = 'failed') AS failed,
               COUNT(DISTINCT user_id) FILTER (WHERE outcome = 'worked')
                   AS shoppers_with_a_win,
               COUNT(DISTINCT user_id) AS shoppers_reporting,
               (SELECT COUNT(*) FROM tries) AS tries,
               (SELECT COUNT(*) FILTER (WHERE won) FROM tries)
                   AS tries_with_a_win
          FROM reports
    `)
    const [row] = z.array(ShopperOutcomesRowSchema).length(1).parse(rows)
    return {
        days: query.days,
        signedIn: {
            worked: row.worked,
            failed: row.failed,
            shoppersWithAWin: row.shoppers_with_a_win,
            shoppersReporting: row.shoppers_reporting,
            tries: row.tries,
            triesWithAWin: row.tries_with_a_win,
        },
    }
}
