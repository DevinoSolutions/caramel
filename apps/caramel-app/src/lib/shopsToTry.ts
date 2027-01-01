// lib/shopsToTry.ts
//
// The welcome page's "Try it now" block: which shops may stand there, and the
// shape one of them has. The read is couponsRepo.listShopsToTry, the cache
// shopsToTryCache.ts, the block components/ShopsToTry.tsx.

/** Most shops the block shows. Fewer is fine; none means no block at all. */
export const SHOPS_TO_TRY_LIMIT = 3

/** How long ago a code may last have worked in a shop that is shown. */
export const SHOPS_TO_TRY_WINDOW_DAYS = 7

/** The pipeline's own "works" results are counted from here on. */
export const REAL_TRIES_COUNT_SINCE = new Date('2026-12-31T10:08:17Z')

export type ShopToTry = {
    /** Registrable domain: the shop's address and the host the link opens. */
    domain: string
    /** "Soak and Sleep" where we know the spelling (storeDisplayName). */
    name: string
    /** ISO time a code last worked there. */
    lastWorkedAt: string
}
