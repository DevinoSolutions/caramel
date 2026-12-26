// The coupons pipeline's one-off word on codes the catalog already holds: when
// each was last really tried in the shop, and whether it worked (T-28514).
//
// POST /api/ingest/catalog carries the same pair, but only for a code that was
// judged again, and it writes the whole row: status, title, expiry and
// updated_at, which orders codes and dates the sitemap. This door is for filling
// in the codes nothing else has changed on. It is UPDATE-ONLY and sets
// `last_real_try_at` and `last_real_try_result`, no other column, so it cannot
// bring back an expired code, hide one or move one. A row is written only when
// the id, the site and the code all match (the identity rule of
// applyCatalogRows.ts), and only by a NEWER try than the stored one.
// A pushed id the catalog re-keyed (coupons.supplier_id) names the re-keyed row.
import { Prisma } from '@/generated/prisma/client'
import { REAL_TRY_RESULTS } from '@/lib/coupons'
import prisma from '@/lib/prisma'
import { z } from 'zod'

/** Rows per push, and per UPDATE statement; the pipeline chunks its set to this. */
export const LAST_REAL_TRIES_MAX_ROWS = 1000

/** Body cap: a full push of LAST_REAL_TRIES_MAX_ROWS rows is ~0.15 MB of JSON. */
export const LAST_REAL_TRIES_MAX_BODY_BYTES = 512 * 1024

export const LastRealTriesBodySchema = z.object({
    rows: z
        .array(
            z.object({
                // Catalog ids are the pipeline's integer ids, stored as text.
                id: z.string().regex(/^\d{1,19}$/),
                site: z.string().min(1),
                code: z.string().min(1),
                at: z.iso
                    .datetime({ offset: true })
                    .transform(value => new Date(value)),
                result: z.enum(REAL_TRY_RESULTS),
            }),
        )
        .min(1)
        .max(LAST_REAL_TRIES_MAX_ROWS),
})

type LastRealTriesBody = z.infer<typeof LastRealTriesBodySchema>

type LastRealTriesResult = {
    /** Distinct ids in the push. */
    received: number
    /** Rows that got the pushed try. */
    changed: number
    /** Rows that already hold this try or a newer one. */
    unchanged: number
    /** Ids the catalog holds with another site or code: not written. */
    otherCoupon: number
    /** Ids the catalog does not hold: not written, never inserted. */
    notFound: number
}

/**
 * Store each row's try on the catalog coupon it names. The newest try wins when
 * an id repeats. Throws on a DB failure (withRoute reports it); never swallowed.
 */
export async function applyLastRealTries(
    body: LastRealTriesBody,
): Promise<LastRealTriesResult> {
    const byId = new Map<string, LastRealTriesBody['rows'][number]>()
    for (const row of body.rows) {
        const known = byId.get(row.id)
        if (!known || known.at < row.at) byId.set(row.id, row)
    }
    const tuples = [...byId.values()].map(
        ({ id, site, code, at, result }) =>
            Prisma.sql`(${id}::text, ${site}::text, ${code}::text, ${at}::timestamp, ${result}::text)`,
    )
    const [counts] = await prisma.$queryRaw<
        { found: number; same: number; changed: number }[]
    >(Prisma.sql`
        WITH named AS (
            SELECT c.id, v.at, v.result,
                   lower(c.site) = lower(v.site) AND lower(c.code) = lower(v.code) AS same
              FROM (VALUES ${Prisma.join(tuples)}) AS v(id, site, code, at, result)
              LEFT JOIN coupons r ON r.supplier_id = v.id
              JOIN coupons c ON c.id = COALESCE(r.id, v.id)
        ), changed AS (
            UPDATE coupons AS c
               SET last_real_try_at = named.at,
                   last_real_try_result = named.result
              FROM named
             WHERE c.id = named.id
               AND named.same
               AND (c.last_real_try_at IS NULL OR c.last_real_try_at < named.at)
            RETURNING c.id
        )
        SELECT (SELECT COUNT(*) FROM named)::int AS found,
               (SELECT COUNT(*) FROM named WHERE same)::int AS same,
               (SELECT COUNT(*) FROM changed)::int AS changed
    `)
    const { found, same, changed } = counts!
    return {
        received: byId.size,
        changed,
        unchanged: same - changed,
        otherCoupon: found - same,
        notFound: byId.size - found,
    }
}
