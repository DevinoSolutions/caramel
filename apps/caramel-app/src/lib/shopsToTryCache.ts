// In-process cache behind the welcome page's "Try it now" block.
//
// The page is rendered per request (it reads the install facts from the URL),
// so without a cache every install would run the read. Ten minutes old is fine:
// the question is whether a code worked there this week. Same shape as
// recentlyWorkedCouponsCache.ts: concurrent cold callers share ONE read, and a
// rebuild that throws keeps the previous list and reports to Sentry.
import { couponInputNamesOtherField } from '@/lib/catalog/storeConfigSanity'
import { isCodesOnlyStore } from '@/lib/codesOnlyStores'
import { listShopsToTry } from '@/lib/couponsRepo'
import { requiredCapabilityFor } from '@/lib/extensionCapabilityGates'
import { SPELLED_STORE_LABELS, storeDisplayName } from '@/lib/seo/storeMetadata'
import {
    KNOWN_SHOP_LABELS,
    NOT_A_FIRST_SUGGESTION,
    SHOPS_TO_TRY_LIMIT,
    type ShopToTry,
} from '@/lib/shopsToTry'
import { resolveStoreDomain } from '@/lib/storeDomain'
import { shopperStatus } from '@/lib/unprovenStores'
import * as Sentry from '@sentry/nextjs'

export const SHOPS_TO_TRY_TTL_MS = 10 * 60 * 1000

// The read asks for more than are shown, because the rules below drop some.
const CANDIDATES = 30

let cached: { shops: ShopToTry[]; builtAt: number } | null = null
let inFlight: Promise<ShopToTry[]> | null = null

async function build(): Promise<ShopToTry[]> {
    const rows = await listShopsToTry(
        CANDIDATES,
        [...SPELLED_STORE_LABELS, ...KNOWN_SHOP_LABELS].filter(
            label => !NOT_A_FIRST_SUGGESTION.has(label),
        ),
    )
    return rows
        .filter(
            row =>
                // Shown as an address, so only a shop's own domain: a
                // subdomain would carry the name of the shop above it.
                resolveStoreDomain(row.site) === row.site &&
                // The rest of what makes the extension fill in a code there
                // (supportedStoresCache.ts), and a store where it never tries.
                !couponInputNamesOtherField(row.couponInput) &&
                requiredCapabilityFor(row.site) === null &&
                !isCodesOnlyStore(row.site) &&
                // Where the shop takes any code, "it worked" proves nothing.
                shopperStatus(row.site, 'valid') === 'valid',
        )
        .slice(0, SHOPS_TO_TRY_LIMIT)
        .map(row => ({
            domain: row.site,
            name: storeDisplayName(row.site),
            lastWorkedAt: row.lastWorkedAt.toISOString(),
        }))
}

/** At most SHOPS_TO_TRY_LIMIT shops, best first; possibly none. */
export async function getShopsToTry(
    now: number = Date.now(),
): Promise<ReadonlyArray<ShopToTry>> {
    if (cached && now - cached.builtAt < SHOPS_TO_TRY_TTL_MS) {
        return cached.shops
    }
    if (!inFlight) {
        inFlight = build()
            .then(shops => {
                cached = { shops, builtAt: Date.now() }
                return shops
            })
            .finally(() => {
                inFlight = null
            })
    }
    try {
        return await inFlight
    } catch (err) {
        if (!cached) throw err
        Sentry.captureException(err, {
            tags: { area: 'shopsToTryCache.rebuild' },
        })
        return cached.shops
    }
}

/** Drop the cached list (tests). */
export function resetShopsToTryCache(): void {
    cached = null
    inFlight = null
}
