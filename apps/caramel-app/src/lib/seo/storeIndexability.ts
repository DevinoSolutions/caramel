import { STORES_KEPT_OPEN } from '@/lib/seo/storesKeptOpen'

// src/lib/seo/storeIndexability.ts
//
// THE ONE indexability policy for `/coupons/[store]` pages. Both consumers —
// the sitemap (src/app/sitemap.ts, via sitemapStores.ts) and the page's own
// generateMetadata ((marketing)/coupons/[store]/page.tsx) — consult THIS
// function, so "is this store page in the sitemap" and "does this store page
// carry noindex" can never disagree again.
//
// Why it exists (GSC, 2026-09-11): the sitemap listed 4,317 store URLs and
// Google knew 4,289 of them as "unknown". Three independent computations had
// drifted apart: the sitemap emitted raw `coupons.site` slugs (84 subdomains
// like athleta.gap.com, 2 mixed-case like eNasco.com, 1 non-domain), the page
// canonicalized every slug to its registrable base, and the page's noindex
// rule ran on a count the sitemap never looked at — so the sitemap happily
// listed pages whose canonical pointed elsewhere and pages that served
// `noindex`. See caramel-artifact/seo-2026-09-11/audit-findings.md §Sitemap.
//
// Pure by design: no DB, no env, no I/O. The caller resolves the slug through
// resolveStoreDomain() and counts visible coupons; this function only decides.

/** Why a store page is NOT indexable. `null` means it is. */
export type StoreIndexabilityReason =
    'not-a-store' | 'no-coupons' | 'thin' | null

export type StoreIndexabilityInput = {
    /**
     * The registrable domain the page canonicalizes to — resolveStoreDomain()
     * output. `null`/'' means the slug names no real store (a bare public
     * suffix like `co.uk`, a garbage path like `dhl.com-us-en-home.html`, an
     * unregistrable TLD) and the page can only render its empty state.
     */
    base: string | null | undefined
    /**
     * Visible coupons (visibleCouponsWhere) for that base — the SAME number
     * the page's prose renders. Zero-coupon pages are soft-404 bloat.
     */
    visibleCouponCount: number
    /**
     * How many of those visible coupons the verification service PROVED on the
     * store (PROVEN_COUPON_STATUSES, status 'valid'). Counted in SQL by the same
     * query that counts `visibleCouponCount`, never derived from a page of rows.
     */
    provenCouponCount: number
    /**
     * The codes a visitor sees on the page, without the old copies the count
     * above includes. Only the "stays open" part reads it. Left out, the count
     * above stands in.
     */
    shownCouponCount?: number
    /** The page met the bar within KEEP_OPEN_DAYS (storePageOpenings.ts). */
    wasOpenRecently?: boolean
}

/**
 * THIN-PAGE BAR (2026-12-03 SEO plan, task C3). A store page is indexable only
 * when it lists at least this many visible coupons AND at least
 * MIN_INDEXABLE_PROVEN_COUPONS of them are verified. Below the bar the page
 * still renders, is `noindex, follow`, and is absent from the sitemap.
 *
 * Why: ~3,400 store pages share one template, and a page whose codes are all
 * unverified or whose whole content is one or two codes adds nothing a
 * shopper cannot get elsewhere. Measured on 2026-12-03 (see the plan's C3
 * table), 3 codes with 1 verified keeps the pages that have something to
 * verify and removes the rest. Both numbers are SQL-counted facts, so the
 * sitemap and the page's robots meta cannot disagree.
 */
export const MIN_INDEXABLE_COUPONS = 3
export const MIN_INDEXABLE_PROVEN_COUPONS = 1

/**
 * The bar decides when a page OPENS. A page that met it within this many days
 * stays open while it shows at least one code: marks and codes come and go with
 * every check, and a page must not leave Google and return with them.
 */
export const KEEP_OPEN_DAYS = 90

export type StoreIndexability = {
    indexable: boolean
    reason: StoreIndexabilityReason
}

/** The bar alone: enough codes, one of them verified. */
export function meetsStorePageBar(
    input: Pick<
        StoreIndexabilityInput,
        'visibleCouponCount' | 'provenCouponCount'
    >,
): boolean {
    return (
        Number.isFinite(input.provenCouponCount) &&
        input.provenCouponCount >= MIN_INDEXABLE_PROVEN_COUPONS &&
        input.visibleCouponCount >= MIN_INDEXABLE_COUPONS
    )
}

/**
 * A store page is indexable exactly when it names a real store AND lists at
 * least MIN_INDEXABLE_COUPONS visible coupons, MIN_INDEXABLE_PROVEN_COUPONS of
 * them verified. Everything else is `noindex, follow` on the page and absent
 * from the sitemap. Two exceptions: a page that met the bar within
 * KEEP_OPEN_DAYS needs one coupon that is shown, and the named list in
 * storesKeptOpen.ts needs one visible coupon.
 *
 * HISTORY: until 2026-12-03 ONE visible coupon was enough ("a page with a
 * single live code is still a real answer"), to avoid churning URLs in and out
 * of the sitemap as counts move. The November 2026 core-update demotion
 * (report_4) made thin near-duplicate pages the cost, so the bar was raised
 * on purpose. Churn is bounded: 'valid' is a status the verifier assigns, it
 * does not flap with each scrape.
 */
export function evaluateStorePageIndexability(
    input: StoreIndexabilityInput,
): StoreIndexability {
    const base = typeof input.base === 'string' ? input.base.trim() : ''
    if (!base) return { indexable: false, reason: 'not-a-store' }
    if (
        !Number.isFinite(input.visibleCouponCount) ||
        input.visibleCouponCount < 1
    ) {
        return { indexable: false, reason: 'no-coupons' }
    }
    if (meetsStorePageBar(input)) return { indexable: true, reason: null }
    const shown = input.shownCouponCount ?? input.visibleCouponCount
    const staysOpen =
        STORES_KEPT_OPEN.has(base.toLowerCase()) ||
        (input.wasOpenRecently === true && shown >= 1)
    return staysOpen
        ? { indexable: true, reason: null }
        : { indexable: false, reason: 'thin' }
}
