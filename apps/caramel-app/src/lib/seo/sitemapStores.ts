// src/lib/seo/sitemapStores.ts
//
// Collapses the catalog's per-`site` aggregate rows into the CANONICAL store
// entries the sitemap emits — one entry per registrable domain, the same key
// the page canonicalizes to (resolveStoreDomain), gated by the same policy the
// page's robots meta uses (evaluateStorePageIndexability). Pure: no DB, no env.
//
// Measured on the served sitemap 2026-09-11: 4,311 raw `coupons.site` slugs
// collapse to 4,262 canonical bases — 84 subdomain slugs (athleta.gap.com,
// au.shein.com, shop.nhl.com …) fold into their base, 2 mixed-case slugs
// (Brooklinen.com, eNasco.com) fold into their lowercase twin, 40 bases were
// listed under several slugs at once (gap.com ×4, shein.com ×4, att.com ×3),
// 38 canonical targets (mattel.com, nfl.com, enasco.com, w3schools.com …) were
// missing entirely, and 1 slug (dhl.com-us-en-home.html) is not a domain.
import {
    evaluateStorePageIndexability,
    meetsStorePageBar,
} from '@/lib/seo/storeIndexability'
import { resolveStoreDomain } from '@/lib/storeDomain'

/**
 * Upper bound on grouped `coupons.site` rows feeding `/coupons/[store]`
 * entries — shared by the sitemap and the A–Z directory so both read the same
 * window of the catalog. The sitemap spec caps a single file at 50,000 URLs;
 * this stays well under it and bounds the query. If the catalog ever outgrows
 * it, the fix is a sitemap index, not a bigger number.
 */
export const STORE_SITEMAP_ROW_LIMIT = 5000

/**
 * When the store page itself last changed in a way Google reads: its title,
 * H1, meta description or main content (not a styling or tooling change). A
 * store's sitemap `lastmod` is never older than this.
 *
 * Why (T-7856, 2026-11-06): `lastmod` used to be the catalog date alone, so a
 * store whose codes had not changed since August kept telling Google "nothing
 * new since August" after the 2026-09-30 titles and the 2026-10-24 intent
 * pilot rewrote its page. Google did not recrawl those pages (coursera.org and
 * dominos.com: last crawl 2026-09-19) and kept ranking the old version.
 *
 * Bump it, to the go-live time, with any PR that changes what the store page
 * says. Current value: #491 (1caee022), the search-intent titles, H1s and
 * freshness line, live 2026-10-24 18:42 UTC.
 */
export const STORE_PAGE_REVISED_AT = new Date('2026-10-24T18:42:40Z')

/** A store's sitemap `lastmod`: its newest code change, or the store page's
 * own last revision when that is newer. */
export function storeLastModified(catalogUpdatedAt: Date | null): Date {
    return (
        newerOf(catalogUpdatedAt, STORE_PAGE_REVISED_AT) ??
        STORE_PAGE_REVISED_AT
    )
}

/** One `GROUP BY site` row from couponsRepo.listStoreSitemapEntries. */
export type StoreSitemapRow = {
    site: string | null
    coupon_count: number
    /** The count the indexability rule reads, never shown (couponsRepo.ts). */
    indexability_count: number
    /** Of `coupon_count`, how many are `valid` (verified). */
    proven_count: number
    last_updated: Date | null
}

/** One canonical `/coupons/<base>` sitemap entry. */
export type StoreSitemapEntry = {
    base: string
    couponCount: number
    /** Newest `coupons.updated_at` across every slug folded into this base. */
    lastModified: Date | null
}

function newerOf(a: Date | null, b: Date | null): Date | null {
    if (!a) return b
    if (!b) return a
    return b.getTime() > a.getTime() ? b : a
}

/**
 * Group rows by their registrable domain, summing counts and keeping the
 * newest timestamp, then keep only the bases the indexability policy admits.
 * Rows whose `site` resolves to no store (null, '', a bare public suffix, a
 * non-domain string) are dropped — the page would `noindex` them anyway.
 * Output is sorted by base for a stable, diffable sitemap.
 *
 * `openRecently` holds the bases that stay open below the bar
 * (storePageOpenings.ts); the store page reads the same table for itself.
 */
export function collapseStoreRows(
    rows: ReadonlyArray<StoreSitemapRow>,
    openRecently: ReadonlySet<string>,
): StoreSitemapEntry[] {
    const { byBase, provenByBase, indexabilityByBase } = groupStoreRows(rows)
    return Array.from(byBase.values())
        .filter(
            entry =>
                evaluateStorePageIndexability({
                    base: entry.base,
                    visibleCouponCount: indexabilityByBase.get(entry.base) ?? 0,
                    provenCouponCount: provenByBase.get(entry.base) ?? 0,
                    shownCouponCount: entry.couponCount,
                    wasOpenRecently: openRecently.has(entry.base),
                }).indexable,
        )
        .sort((a, b) => (a.base < b.base ? -1 : a.base > b.base ? 1 : 0))
}

/** The bases whose page meets the bar by itself right now, sorted. */
export function storesMeetingTheBar(
    rows: ReadonlyArray<StoreSitemapRow>,
): string[] {
    const { byBase, provenByBase, indexabilityByBase } = groupStoreRows(rows)
    return Array.from(byBase.keys())
        .filter(base =>
            meetsStorePageBar({
                visibleCouponCount: indexabilityByBase.get(base) ?? 0,
                provenCouponCount: provenByBase.get(base) ?? 0,
            }),
        )
        .sort()
}

function groupStoreRows(rows: ReadonlyArray<StoreSitemapRow>) {
    const byBase = new Map<string, StoreSitemapEntry>()
    const provenByBase = new Map<string, number>()
    const indexabilityByBase = new Map<string, number>()
    for (const row of rows) {
        if (!row.site) continue
        const base = resolveStoreDomain(row.site)
        if (!base) continue
        const count = Number.isFinite(row.coupon_count)
            ? Math.max(0, row.coupon_count)
            : 0
        const proven = Number.isFinite(row.proven_count)
            ? Math.max(0, row.proven_count)
            : 0
        provenByBase.set(base, (provenByBase.get(base) ?? 0) + proven)
        const forIndexability = Number.isFinite(row.indexability_count)
            ? Math.max(0, row.indexability_count)
            : 0
        indexabilityByBase.set(
            base,
            (indexabilityByBase.get(base) ?? 0) + forIndexability,
        )
        const existing = byBase.get(base)
        if (existing) {
            existing.couponCount += count
            existing.lastModified = newerOf(
                existing.lastModified,
                row.last_updated,
            )
        } else {
            byBase.set(base, {
                base,
                couponCount: count,
                lastModified: row.last_updated,
            })
        }
    }

    return { byBase, provenByBase, indexabilityByBase }
}
