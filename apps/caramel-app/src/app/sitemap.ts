import {
    AGENT_GUIDES,
    AGENT_SETUP_PATH,
} from '@/lib/agentSetup/agentSetup.config'
import { listActiveSources, listStoreSitemapEntries } from '@/lib/couponsRepo'
import { BASE_URL } from '@/lib/env.client'
import { DOCS_PATH } from '@/lib/marketing/docsContent'
import { CODE_REFUSED_PATH } from '@/lib/seo/codeRefusedGuide'
import { COUPON_API_PATH } from '@/lib/seo/couponApiGuide'
import { COUPON_BADGE_PATH } from '@/lib/seo/couponBadgeGuide'
import { COUPON_MCP_PATH } from '@/lib/seo/couponMcpGuide'
import { COUPON_SAVINGS_PATH } from '@/lib/seo/couponSavingsGuide'
import { COUPON_SUBMIT_PATH } from '@/lib/seo/couponSubmitGuide'
import { COMPARISON_PATH } from '@/lib/seo/extensionComparison'
import { FIREFOX_GUIDE_PATH } from '@/lib/seo/firefoxExtensionGuide'
import { HONEY_GUIDE_PATH } from '@/lib/seo/honeyExtensionGuide'
import {
    STORE_SITEMAP_ROW_LIMIT,
    collapseStoreRows,
    storeLastModified,
} from '@/lib/seo/sitemapStores'
import { bucketStoresByLetter, directoryPath } from '@/lib/seo/storeDirectory'
import { listRecentlyOpenStorePages } from '@/lib/seo/storePageOpenings'
import { STORE_REQUEST_PATH } from '@/lib/seo/storeRequestGuide'
import { SYRUP_GUIDE_PATH } from '@/lib/seo/syrupArchivedGuide'
import * as Sentry from '@sentry/nextjs'
import type { MetadataRoute } from 'next'

// The store half of this sitemap reads the coupon catalog from Postgres, and
// the production image builds against a deliberately unreachable placeholder
// DATABASE_URL (see the Dockerfile's `.invalid` builder env) — so this route
// must be rendered per-request, never prerendered at build time. Crawlers hit
// it rarely and the read is a single indexed GROUP BY, so per-request is cheap.
export const dynamic = 'force-dynamic'

const origin = BASE_URL.replace(/\/+$/, '')

type StaticRoute = {
    path: string
    changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency']
    priority: number
}

// Public marketing routes. Auth pages ((auth)/login, signup, verify) and
// /profile are deliberately absent — they are disallowed in robots.ts.
// /support is indexable and header-linked, so it belongs here (it was missing
// until 2026-09; GSC saw it only through links).
const STATIC_ROUTES: ReadonlyArray<StaticRoute> = [
    { path: '/', changeFrequency: 'weekly', priority: 1 },
    { path: '/coupons', changeFrequency: 'daily', priority: 0.9 },
    { path: '/supported-stores', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/apps', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/faq', changeFrequency: 'monthly', priority: 0.7 },
    { path: DOCS_PATH, changeFrequency: 'monthly', priority: 0.7 },
    { path: COMPARISON_PATH, changeFrequency: 'monthly', priority: 0.7 },
    { path: HONEY_GUIDE_PATH, changeFrequency: 'monthly', priority: 0.7 },
    { path: FIREFOX_GUIDE_PATH, changeFrequency: 'monthly', priority: 0.7 },
    { path: SYRUP_GUIDE_PATH, changeFrequency: 'monthly', priority: 0.5 },
    { path: CODE_REFUSED_PATH, changeFrequency: 'monthly', priority: 0.7 },
    { path: COUPON_API_PATH, changeFrequency: 'monthly', priority: 0.6 },
    { path: COUPON_MCP_PATH, changeFrequency: 'monthly', priority: 0.6 },
    { path: COUPON_SAVINGS_PATH, changeFrequency: 'monthly', priority: 0.6 },
    { path: COUPON_SUBMIT_PATH, changeFrequency: 'monthly', priority: 0.6 },
    { path: COUPON_BADGE_PATH, changeFrequency: 'monthly', priority: 0.6 },
    { path: STORE_REQUEST_PATH, changeFrequency: 'monthly', priority: 0.6 },
    { path: AGENT_SETUP_PATH, changeFrequency: 'monthly', priority: 0.6 },
    ...AGENT_GUIDES.map(guide => ({
        path: `${AGENT_SETUP_PATH}/${guide.id}`,
        changeFrequency: 'monthly' as const,
        priority: 0.5,
    })),
    { path: '/pricing', changeFrequency: 'monthly', priority: 0.7 },
    { path: '/support', changeFrequency: 'monthly', priority: 0.5 },
    { path: '/privacy', changeFrequency: 'yearly', priority: 0.3 },
    { path: '/terms', changeFrequency: 'yearly', priority: 0.3 },
]

// /sources renders a table of ACTIVE sources. With none (prod had 0 on
// 2026-09-11 — `/api/sources` returned `[]`) it is an empty shell that the page
// itself noindexes ((marketing)/sources/page.tsx), so it is listed only when
// there is something to index. Same read the page uses.
const SOURCES_ROUTE: StaticRoute = {
    path: '/sources',
    changeFrequency: 'weekly',
    priority: 0.6,
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    // One aggregate row per raw `coupons.site` (visible coupons only), then
    // collapsed to the CANONICAL registrable domain the page canonicalizes to
    // and filtered by the SAME indexability policy the page's robots meta
    // uses (src/lib/seo/storeIndexability.ts) — so every store <loc> here is
    // its own canonical and never a noindexed page. `lastModified` is the
    // newest `coupons.updated_at` folded into that base, or the store page's
    // own last revision (STORE_PAGE_REVISED_AT) when that is newer: both are
    // real changes to the page, the freshness signal Google needs to recrawl.
    const [storeRows, activeSources, openRecently] = await Promise.all([
        listStoreSitemapEntries(STORE_SITEMAP_ROW_LIMIT),
        listActiveSources(),
        listRecentlyOpenStorePages(),
    ])
    // The read is capped (STORE_SITEMAP_ROW_LIMIT grouped `site` rows, ordered
    // by site). Hitting the cap means every store sorted after the last row is
    // silently missing from the sitemap, so say so loudly instead of serving a
    // quietly truncated file (CLAUDE.md: no silent failures).
    if (storeRows.length >= STORE_SITEMAP_ROW_LIMIT) {
        Sentry.captureException(
            new Error(
                `sitemap: ${storeRows.length} grouped store rows reached STORE_SITEMAP_ROW_LIMIT (${STORE_SITEMAP_ROW_LIMIT}); stores after "${storeRows[storeRows.length - 1]?.site}" are missing. Replace the cap with a sitemap index.`,
            ),
        )
    }
    const stores = collapseStoreRows(storeRows, openRecently)

    const staticRoutes: StaticRoute[] =
        activeSources.length > 0
            ? [...STATIC_ROUTES, SOURCES_ROUTE]
            : [...STATIC_ROUTES]

    // The A–Z directory: its index plus ONLY the letter pages that have
    // stores, bucketed from the SAME collapsed entries as the store URLs
    // below (a letter with no stores is a 404, never an empty page). The
    // directory is the crawl path into the store pages — 8 of ~4,262 had any
    // internal inbound link before it — so it is listed with the hubs'
    // weight. Page 2+ of a split letter is noindex and deliberately absent.
    const letterPages: StaticRoute[] =
        stores.length > 0
            ? [
                  {
                      path: directoryPath(),
                      changeFrequency: 'weekly',
                      priority: 0.8,
                  },
                  ...bucketStoresByLetter(stores).map(bucket => ({
                      path: directoryPath(bucket.letter),
                      changeFrequency: 'weekly' as const,
                      priority: 0.6,
                  })),
              ]
            : []

    return [
        ...[...staticRoutes, ...letterPages].map(route => ({
            url: `${origin}${route.path}`,
            changeFrequency: route.changeFrequency,
            priority: route.priority,
        })),
        ...stores.map(store => ({
            url: `${origin}/coupons/${encodeURIComponent(store.base)}`,
            lastModified: storeLastModified(store.lastModified),
            changeFrequency: 'daily' as const,
            priority: 0.7,
        })),
    ]
}
