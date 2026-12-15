// The coupons pipeline's record of which codes the coupon sites still list.
//
// POST /api/ingest/source-listing carries, per catalog coupon id, the date every
// coupon site the pipeline scrapes stopped listing it (`droppedSince`), or null
// when a site lists it (again). It is UPDATE-ONLY: an id the catalog does not
// hold is ignored, never inserted, so this door can never add a code; only
// POST /api/ingest/catalog can. couponsRepo.ts reads the column
// (sourceDroppedSql): a dropped unverified code orders after listed ones, and
// the extension's store listing leaves it out once a shopper's try refused it.
// A pushed id the catalog re-keyed (coupons.supplier_id, see
// applyCatalogRows.ts) updates the re-keyed row instead of the id's holder.
import { Prisma } from '@/generated/prisma/client'
import prisma from '@/lib/prisma'
import { z } from 'zod'

/** Rows per push; the pipeline chunks its set to this. */
export const SOURCE_LISTING_MAX_ROWS = 5000

/** Body cap: a full push of SOURCE_LISTING_MAX_ROWS rows is ~0.4 MB of JSON. */
export const SOURCE_LISTING_MAX_BODY_BYTES = 1024 * 1024

/** Rows per UPDATE statement inside one push. */
const WRITE_CHUNK = 1000

export const SourceListingBodySchema = z.object({
    rows: z
        .array(
            z.object({
                // Catalog ids are the pipeline's integer ids, stored as text.
                id: z.string().regex(/^\d{1,19}$/),
                droppedSince: z.iso.datetime({ offset: true }).nullable(),
            }),
        )
        .min(1)
        .max(SOURCE_LISTING_MAX_ROWS),
})

export type SourceListingBody = z.infer<typeof SourceListingBodySchema>

export type SourceListingResult = {
    /** Distinct ids in the push. */
    received: number
    /** Of those, rows whose stored value actually changed. */
    changed: number
}

/**
 * Store each row's `droppedSince` on the catalog coupon with that id. Rows whose
 * stored value is already the pushed one are not rewritten, so a repeated push
 * is a no-op and `changed` counts only real moves. The last row wins when an id
 * repeats. Throws on a DB failure (withRoute reports it); never swallowed.
 */
export async function applySourceListing(
    body: SourceListingBody,
): Promise<SourceListingResult> {
    const byId = new Map<string, Date | null>()
    for (const row of body.rows) {
        byId.set(row.id, row.droppedSince ? new Date(row.droppedSince) : null)
    }
    const entries = [...byId.entries()]
    let changed = 0
    for (let start = 0; start < entries.length; start += WRITE_CHUNK) {
        const tuples = entries
            .slice(start, start + WRITE_CHUNK)
            .map(
                ([id, droppedSince]) =>
                    Prisma.sql`(${id}::text, ${droppedSince}::timestamp)`,
            )
        // A pushed id the catalog re-keyed (supplier_id, T-27546) names the
        // re-keyed row, never the different coupon that holds the id itself.
        changed += await prisma.$executeRaw(Prisma.sql`
            UPDATE coupons AS c
               SET source_dropped_at = t.dropped_since
              FROM (
                    SELECT COALESCE(r.id, v.id) AS id, v.dropped_since
                      FROM (VALUES ${Prisma.join(tuples)}) AS v(id, dropped_since)
                      LEFT JOIN coupons r ON r.supplier_id = v.id
                   ) AS t
             WHERE c.id = t.id
               AND c.source_dropped_at IS DISTINCT FROM t.dropped_since
        `)
    }
    return { received: entries.length, changed }
}
