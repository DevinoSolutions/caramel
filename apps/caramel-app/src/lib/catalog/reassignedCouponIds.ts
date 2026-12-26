// src/lib/catalog/reassignedCouponIds.ts
//
// The reserved id range for supplier coupons the catalog re-keyed (T-27546).
// A pipeline id in the 2026-08 seed range can already hold a DIFFERENT coupon
// here (see the identity guard in applyCatalogRows.ts). An insert-only push
// that sets `reassignCollidingIds` gets such a coupon inserted under an id from
// the Postgres sequence `catalog_reassigned_coupon_id_seq` (migration
// 20261215060000_catalog_reassigned_coupon_ids). The row keeps the pushed id in
// `supplier_id`, so every later push of that id reaches it (applyCatalogRows
// readRekeyedIds, sourceListing.ts) and the producer needs no id map of its own.
//
// The sequence and these two numbers must agree: change them in both places or
// not at all (tests/unit/applyCatalogRows-reassign.test.ts reads the migration).

/** First id of the reserved range (inclusive). The sequence starts here. */
export const REASSIGNED_COUPON_ID_FLOOR = BigInt('1000000000000000')

/** End of the reserved range (exclusive). The sequence's MAXVALUE is one below. */
export const REASSIGNED_COUPON_ID_CEILING = BigInt('2000000000000000')

/** The sequence that mints the reassigned ids. */
export const REASSIGNED_COUPON_ID_SEQUENCE = 'catalog_reassigned_coupon_id_seq'

/** True when `id` (a catalog coupon id) was minted by the reassignment sequence. */
export function isReassignedCouponId(id: string): boolean {
    if (!/^\d{1,18}$/.test(id)) return false
    const value = BigInt(id)
    return (
        value >= REASSIGNED_COUPON_ID_FLOOR &&
        value < REASSIGNED_COUPON_ID_CEILING
    )
}

/**
 * The pushed ids that can name a DIFFERENT coupon here: the catalog was seeded
 * with ids up to the ceiling, the pipeline re-minted its own from the floor
 * (both inclusive; COLLIDING_ID_BAND in caramel-coupons). A row outside the band
 * is the pipeline's own coupon of that id; only one inside it can have no owner.
 */
const COLLIDING_SEED_ID_FLOOR = BigInt(74351)
const COLLIDING_SEED_ID_CEILING = BigInt(103514)

/** Is this a seed row the pipeline may know under no id of its own? */
export function isCollidingSeedId(id: string): boolean {
    if (!/^\d+$/.test(id)) return false
    const n = BigInt(id)
    return n >= COLLIDING_SEED_ID_FLOOR && n <= COLLIDING_SEED_ID_CEILING
}
