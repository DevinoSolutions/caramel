import type { CouponStatus } from './coupons'

/**
 * Stores whose checkout also accepted a made-up code (measured 2026-12-23,
 * T-24939). There "the store accepted it" proves nothing about a code, so none
 * of their codes may carry the Verified badge.
 *
 * Display only: the catalog keeps its `valid`, and the store page's index
 * verdict still counts it. New checks at such a store already store `valid`
 * only for a code that took money off. Take a store off this list once its
 * codes have been checked again that way.
 */
export const STORES_THAT_ACCEPT_ANY_CODE: readonly string[] = [
    'allivet.com',
    'bananarepublicfactory.gapfactory.com',
    'inkcartridges.com',
    'keds.com',
    'lacoste.com',
    'movavi.com',
    'rosettastone.com',
    'zgallerie.com',
]

function acceptsAnyCode(site: string): boolean {
    const host = site.toLowerCase()
    return STORES_THAT_ACCEPT_ANY_CODE.some(
        store => host === store || host.endsWith(`.${store}`),
    )
}

/** The status a shopper may see: `valid` reads as not checked where the store accepts any code. */
export function shopperStatus<S extends string>(
    site: string,
    status: S,
): S | CouponStatus {
    return status === 'valid' && acceptsAnyCode(site) ? 'unknown' : status
}
