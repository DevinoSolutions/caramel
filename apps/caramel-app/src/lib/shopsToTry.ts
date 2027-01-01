// lib/shopsToTry.ts
//
// The welcome page's "Try it now" block: which shops may stand there, and the
// shape one of them has. The read is couponsRepo.listShopsToTry, the cache
// shopsToTryCache.ts, the block components/ShopsToTry.tsx.

/** Most shops the block shows. Fewer is fine; none means no block at all. */
export const SHOPS_TO_TRY_LIMIT = 3

/**
 * Well-known shops whose name needs no spelling of its own (storeMetadata.ts):
 * the label in front of the public suffix, title-cased, is the brand. Together
 * with the spelled ones they are the only shops the block shows, so a new user
 * sees names they may know, written the way the shop writes them.
 */
export const KNOWN_SHOP_LABELS: readonly string[] = ['bombas', 'cariloha']

/**
 * Spelled shops that stay out of the block: nothing wrong with them in the
 * catalogue, but what they sell should not be the first thing a new user sees.
 */
export const NOT_A_FIRST_SUGGESTION: ReadonlySet<string> = new Set([
    'ejuiceconnect',
    'elementvape',
    'hempbombs',
    'smokecartel',
    'thecbdistillery',
])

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
