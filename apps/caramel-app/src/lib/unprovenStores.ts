import type { CouponStatus } from './coupons'

/**
 * Stores where our check also accepted a made-up code (measured 2026-12-23,
 * T-24939; six more on 2026-12-24 and six on 2026-12-25). There "accepted"
 * proves nothing about a code, so none of their codes may carry the Verified
 * badge.
 *
 * A store belongs here only when EVERY `valid` it has is unproven, because the
 * list works per store. Left out for that reason, although their check accepts
 * anything too: hellofresh.com, petcarerx.com and wearewild.com (some codes
 * passed a different check, in the store's own cart API), ford.com,
 * beginningboutique.com and spirithalloween.com (codes there took money off in
 * an earlier check). Their unproven codes need a new check instead.
 *
 * Display only: the catalog keeps its `valid`, and the store page's index
 * verdict still counts it. New checks at such a store already store `valid`
 * only for a code that took money off. Take a store off this list once its
 * codes have been checked again that way. Taken off on 2026-12-30: movavi.com (6 of
 * 6) and zgallerie.com (39 of 39), every `valid` there took money off.
 */
export const STORES_THAT_ACCEPT_ANY_CODE: readonly string[] = [
    'allivet.com',
    'autodoc.co.uk',
    'bananarepublic.ca',
    'bananarepublicfactory.gapfactory.com',
    'benefitcosmetics.com',
    'brownies.com',
    'crewclothing.co.uk',
    'harrys.com',
    'inkcartridges.com',
    'jensonusa.com',
    'jjill.com',
    'keds.com',
    'lacoste.com',
    'lulus.com',
    'regatta.com',
    'rosettastone.com',
    'smartbuyglasses.com',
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
