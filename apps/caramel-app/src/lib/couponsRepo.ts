// lib/couponsRepo.ts
//
// The 10 coupon-catalog READS now run against the app's OWN published Prisma
// catalog (models Coupon/StoreConfig/Source, mapped to the coupons/
// store_configs/sources tables in DATABASE_URL) via `prisma.$queryRaw` —
// W4 of the Coupons Ownership Inversion. They deliberately use RAW SQL, not
// the Prisma query-builder: keeping the SELECT column list + aliases verbatim
// (`times_used AS "timesUsed"`, `verification_message AS "verificationMessage"`)
// means couponsDb.ts's zod row schemas + parseCouponRows() still parse every
// row unchanged, so the HTTP response shapes are byte-identical to the
// pre-W4 porsager reads. `findMany` would return camelCase model fields and
// break every schema — never use it here.
//
// Every read still zod-parses its rows through parseCouponRows() before
// returning, so a schema/type drift in the catalog throws loudly (→ Sentry
// via handleRouteError on API routes, → onRequestError on the SSR page)
// instead of silently serving malformed data. Every `::int` cast in an
// aggregate SELECT is preserved on purpose: `$queryRaw` maps Postgres
// int8/bigint → JS BigInt, which the `z.number()` count/stats schemas reject —
// the `::int` casts return int4 → JS `number`, so the casts are load-bearing.
//
// The sanctioned WRITES now run on the app's OWN Prisma tables too (W4-D2):
// expireCoupons UPDATEs the app `coupons` table and requestSource INSERTs an
// app `sources` row (both via `prisma.$executeRaw` / the Prisma query-builder,
// DATABASE_URL). The old incrementCouponUsage was RETIRED — usage telemetry
// moved OUT of the catalog into the app-owned coupon_signals table
// (couponSignals.recordUsage): an `UPDATE coupons SET times_used…` would bump
// the row's updated_at and freeze it under the ingest only-if-newer rule
// (RULING C′). No write touches the external `caramel_coupons` DB anymore.
// submitShopperCoupon (owner-directed 2026-10-02) is the THIRD app write: it
// INSERTs shopper-submitted codes with ids from a reserved sequence.
// writeWorkedSignal / writeFailedSignal / writeUsageSignal are the aggregate
// `coupon_signals` upserts couponSignals.ts calls: each is ONE INSERT ... SELECT
// ... WHERE EXISTS (catalog row) ON CONFLICT statement, so the catalog
// existence gate and the write are a single round trip.
//
// HTTP-only concerns stay OUT of this file by design: param parsing/caps,
// `getBaseDomain`/domain-validation 400s, response envelopes, cache
// headers, `hasMore`/`active` computed fields, and auth/rate-limit/origin
// gates all stay in the calling route (`withRoute` config + the route body).
import { Prisma } from '@/generated/prisma/client'
import { STORE_CONFIG_STILL_SERVED_SQL } from '@/lib/catalog/applyCatalogRows'
import { couponPlainText } from '@/lib/couponPlainText'
import {
    FAILING_MIN_FAIL_WEIGHT,
    FAILING_WINDOW_DAYS,
    IMPLAUSIBLE_PERCENT_OFF,
    KEEPS_FAILING_MIN_FAIL_WEIGHT,
    MINIMUM_SPEND_STATUS,
    PROVEN_COUPON_STATUSES,
    REAL_TRY_RESULTS,
    REFUSED_MIN_FAIL_WEIGHT,
    RESTRICTED_COUPON_STATUSES,
    SOURCE_DROPPED_MIN_DAYS,
    VISIBLE_COUPON_STATUSES,
    promisesImplausiblePercent,
    statedDiscountAmount,
} from '@/lib/coupons'
import {
    CatalogCodeRowSchema,
    CatalogStoreNameRowSchema,
    CouponIdRowSchema,
    type CouponListRow,
    CouponListRowSchema,
    CouponPageRowSchema,
    CouponSignalWriteRowSchema,
    type DiscountTypeRow,
    DiscountTypeRowSchema,
    KnownStoreRowSchema,
    type RecentStoreRow,
    RecentStoreRowSchema,
    type RecentlyWorkedCouponRow,
    RecentlyWorkedCouponRowSchema,
    ServedStoreConfigRowSchema,
    type ShopToTryRow,
    ShopToTryRowSchema,
    ShopperDedupeRowSchema,
    type SiteAggregateRow,
    SiteAggregateRowSchema,
    type SiteCountRow,
    SiteCountRowSchema,
    type SiteRow,
    SiteRowSchema,
    type SourceRow,
    SourceRowSchema,
    type StatsRow,
    StatsRowSchema,
    type StoreConfigRow,
    StoreConfigRowSchema,
    StoreCouponAggregateRowSchema,
    StoreListRowSchema,
    type SubmittedCodeRow,
    SubmittedCodeRowSchema,
    TotalCountRowSchema,
    WorkedCountRowSchema,
    parseCouponRows,
} from '@/lib/couponsDb'
import { shopperCouponTitle } from '@/lib/couponTitleText'
import { shopperVerificationText } from '@/lib/couponVerificationText'
import { likeLiteral } from '@/lib/likeLiteral'
import prisma from '@/lib/prisma'
import { KEEP_OPEN_DAYS } from '@/lib/seo/storeIndexability'
import {
    SHOPPER_COUPON_DESCRIPTION,
    SHOPPER_DAILY_SUBMISSION_CAP,
    ShopperSubmissionLimitError,
    type ShopperSubmissionSource,
    UnknownStoreError,
    normalizeShopperCode,
} from '@/lib/shopperCoupons'
import {
    REAL_TRIES_COUNT_SINCE,
    SHOPS_TO_TRY_WINDOW_DAYS,
} from '@/lib/shopsToTry'
import { storeNameDomains, storeSearchTerm } from '@/lib/storeDomain'
import {
    CHECK_DATES_SINCE,
    STORES_WITH_OLDER_CHECK_DATES,
} from '@/lib/storesWithOlderCheckDates'
import { shopperStatus } from '@/lib/unprovenStores'
import { randomUUID } from 'node:crypto'

// ---------------------------------------------------------------------------
// Coupon-domain SQL fragments (F-006), relocated here from couponsDb.ts as
// `Prisma.sql` fragments when the reads flipped onto the app-owned catalog
// (W4). Nested into a `$queryRaw` template via `${...}`, sql-template-tag
// inlines each fragment's text and merges its bound parameters into the parent
// query — so the composed query is still fully parameterized (injection-safe).
// Factories, not consts, purely to mirror the pre-W4 shape (a fragment is
// immutable data either way).

/**
 * The status half of the visibility predicate every listing read shares
 * (visibleCouponsWhere, below): verified, restriction-tagged, AND
 * not-yet-verified coupons (VISIBLE_COUPON_STATUSES), excluding expired. `Prisma.join([...VISIBLE_COUPON_STATUSES])` expands to a
 * parameterized `?,?,...` list (our own constants, never user input).
 */
const statusVisibleSql = () =>
    Prisma.sql`status IN (${Prisma.join([...VISIBLE_COUPON_STATUSES])}) AND expired = FALSE`

/**
 * False for an old untested copy of a code that also has a tested row
 * (T-29375). The catalog holds some codes twice for one store: the row a source
 * listed (`pending`, never tested) and the row the checker tested. When the
 * tested row is refused it is hidden, and the untested copy kept the refused
 * code on the page as "Unverified"; when it is not, the code was listed twice.
 *
 * Two copies stay: one a shopper submitted (it is theirs), and one the shop
 * itself took on its last real try, which outranks an older refusal.
 *
 * `coupons` is the name the surrounding query gives the table: inside the
 * subquery a bare column would mean the tested row.
 *
 * The row's own conditions stand OUTSIDE the subquery on purpose. Inside it,
 * Postgres compares every listed code with every tested one and sorts both on
 * disk; outside, only the untested rows are looked up, each through
 * coupons_site_code_tested_idx (whose WHERE must stay the one below).
 */
const notOldCopySql = (coupons: 'coupons' | 'c') => {
    const row = Prisma.raw(coupons)
    return Prisma.sql`(
        ${row}.status <> 'pending'
        OR ${row}.submission_source IS NOT NULL
        OR ${row}.last_real_try_result IS NOT DISTINCT FROM 'works'
        OR NOT EXISTS (
            SELECT 1 FROM coupons tested
            WHERE tested.site = ${row}.site
              AND LOWER(tested.code) = LOWER(${row}.code)
              AND (tested.status <> 'pending' OR tested.expired)
        )
    )`
}

const visibleCouponsWhere = (coupons: 'coupons' | 'c' = 'coupons') =>
    Prisma.sql`${statusVisibleSql()} AND ${notOldCopySql(coupons)}`

/**
 * The code count for ONE decision only: may Google index the store page
 * (storeIndexability.ts). It still counts the old copies every shown number
 * leaves out, so that hiding them closed no page: 48 of the 1,401 open pages
 * would have fallen below the three-code bar (2026-12-26, T-29375). That is for
 * now: whether those pages should close is an open question there.
 * Never show this number. Use it in a query whose WHERE is statusVisibleSql().
 */
const indexabilityCountSql = () => Prisma.sql`COUNT(*)::int`

/** The code count a visitor and Google read, in that same kind of query. */
const shownCountSql = () =>
    Prisma.sql`COUNT(*) FILTER (WHERE ${notOldCopySql('coupons')})::int`

/**
 * Shared ranking order — the list query and the marketing store page both sort
 * by this identical order.
 *
 * `id` is a TIEBREAKER, not a ranking signal, and it is load-bearing for
 * OFFSET pagination. `rating DESC, created_at DESC` alone is not a total order:
 * a store's coupons routinely share a rating (0 is the default) and can share a
 * created_at down to the ingest batch, and Postgres is free to return tied rows
 * in a different physical order per query. Two requests that differ only by
 * OFFSET are two separate queries, so a tied row could be returned by both
 * (a duplicate) or by neither (a row the shopper can never reach — the failure
 * mode a client-side dedupe cannot see). Appending the primary key makes the
 * sort total, so page N+1 resumes exactly where page N stopped.
 */
const rankingOrderSql = () => Prisma.sql`rating DESC, created_at DESC, id DESC`

/**
 * SQL twin of coupons.ts's isRecentlyFailing(): true for a coupon whose
 * coupon_signals row holds a failure quorum of at least FAILING_MIN_FAIL_WEIGHT, the latest
 * within FAILING_WINDOW_DAYS. Successes are folded into fail_weight when they
 * are reported (couponSignals.recomputeFailWeight). The numbers come from coupons.ts, so the ordering and the card's hint
 * cannot drift apart.
 *
 * A hashed uncorrelated `id IN (SELECT ...)`, not a JOIN: coupon_signals has
 * only a few hundred rows (one per coupon an extension ever reported on), so
 * the subquery is built once and probed per row, and joining would make the
 * unqualified `created_at`/`updated_at` columns of the surrounding queries
 * ambiguous. The window compares against UTC because Prisma writes these
 * timestamp-WITHOUT-time-zone columns as UTC.
 */
const failingSinkSql = () => failingSignalIdsSql(FAILING_MIN_FAIL_WEIGHT)

/**
 * SQL twin of coupons.ts's keepsFailing(): the same predicate at
 * KEEPS_FAILING_MIN_FAIL_WEIGHT. A subset of failingSinkSql(), used as the
 * SECOND ORDER BY key so the codes the web page and the popup collapse are the
 * very last rows of the list, behind the merely-failing ones: the collapsed
 * group is then one contiguous tail, however the list is paginated.
 */
const keepsFailingSql = () => failingSignalIdsSql(KEEPS_FAILING_MIN_FAIL_WEIGHT)

/**
 * SQL twin of coupons.ts's isRecentlyRefused(): the same predicate at
 * REFUSED_MIN_FAIL_WEIGHT. proofTierSql orders it INSIDE a proof tier, so a
 * code a store refused goes after the unrefused codes of its own tier and
 * never crosses into another (T-13810).
 */
const refusedInTierSql = () => failingSignalIdsSql(REFUSED_MIN_FAIL_WEIGHT)

const failingSignalIdsSql = (minFailWeight: number) => Prisma.sql`(id IN (
    SELECT s.coupon_id FROM coupon_signals s
    WHERE s.fail_weight >= ${minFailWeight}
      AND s.last_failed_at > (NOW() AT TIME ZONE 'UTC') - (${FAILING_WINDOW_DAYS}::int * INTERVAL '1 day')
))`

/**
 * True for a code PROVEN to work from a minimum spend: the pipeline saw it
 * refused under that minimum and accepted above it, and pushed both the amount
 * and its currency. The status alone (a store's "spend more" sentence) is not
 * proof, and such a row stays unverified.
 */
const provenMinimumSpendSql = () =>
    Prisma.sql`(status = ${MINIMUM_SPEND_STATUS} AND minimum_order IS NOT NULL AND minimum_order_currency IS NOT NULL)`

/** The two columns every coupon read hands to coupons.ts minimumSpendText: null unless the minimum is proven. */
const minimumSpendColumnsSql = () =>
    Prisma.sql`CASE WHEN ${provenMinimumSpendSql()} THEN minimum_order END AS "minimumOrder", CASE WHEN ${provenMinimumSpendSql()} THEN minimum_order_currency END AS "minimumOrderCurrency"`

/**
 * The ONE definition of a proven code: PROVEN_COUPON_STATUSES, or a minimum
 * spend proven with its amount. Ranking and the thin-page count both read it.
 */
const provenSql = () =>
    Prisma.sql`(status IN (${Prisma.join([...PROVEN_COUPON_STATUSES])}) OR ${provenMinimumSpendSql()})`

/**
 * Proof before rating, inside one store's list: codes the verification service
 * proved working first (provenSql), then the restricted ones, then
 * the unverified rest. `rating` is the SCRAPER SOURCE's score, and most sources
 * leave it 0 (~144k of the catalog's rows on 2026-10-29), so on its own it ranked
 * shopmicas.com's codes verified that morning (SARA12, ANGE12) below 20
 * unverified or one-time ones rated 3.9-4. The extension fetches page 1 (20
 * codes) and tries about 8, so it never reached them: "Auto-apply didn't stick"
 * on a store holding 62 proven codes, while the same build applied SARA12
 * ($50.00 -> $44.00) the moment it was served first. Across the catalog, 298 of
 * the 1,697 stores holding a proven code ranked their first one below 8th.
 *
 * Among proven codes the most recently proven lead. `updated_at` is the
 * pipeline row's own timestamp (the ingest's only-if-newer key) and a verdict
 * is what moves it on a proven row, so it is the freshest proof we hold. The
 * tier alone was not enough on shopmicas: its 20 highest-rated codes were also
 * `valid`, but one-time referral codes last proven 2026-10-27, and they still
 * filled page 1 ahead of the codes proven that day.
 *
 * Inside each tier, a code a store refused (refusedInTierSql) goes after the
 * ones no store refused, before freshness of proof (T-13810). The proven and
 * restricted keys come first because they are disjoint: together they name
 * the tier, so the refused key can never move a code out of its own.
 *
 * Before the refused key, an unverified code every coupon site stopped listing
 * (sourceDroppedSql) goes after the unverified codes a site still lists. It
 * only ever matches unverified rows, so it too stays inside its tier: a code
 * no site lists any more is a much worse bet than one a site still lists.
 */
const proofTierSql = () => {
    return Prisma.sql`${provenSql()} DESC, (status IN (${Prisma.join([...RESTRICTED_COUPON_STATUSES])})) DESC, ${sourceDroppedSql()} ASC, ${refusedInTierSql()} ASC, CASE WHEN ${provenSql()} THEN updated_at END DESC NULLS LAST`
}

/**
 * An UNVERIFIED code (neither proven nor restricted) that every coupon site
 * stopped listing at least SOURCE_DROPPED_MIN_DAYS ago (coupons.source_dropped_at,
 * set by the pipeline through POST /api/ingest/source-listing). NULL (still
 * listed, or never reported) never matches. Proven and restricted codes are
 * never "dropped": a verdict outranks a source's listing.
 */
const sourceDroppedSql = () =>
    Prisma.sql`(NOT ${provenSql()} AND status NOT IN (${Prisma.join([...RESTRICTED_COUPON_STATUSES])}) AND source_dropped_at IS NOT NULL AND source_dropped_at < (NOW() AT TIME ZONE 'UTC') - (${SOURCE_DROPPED_MIN_DAYS}::int * INTERVAL '1 day'))`

/**
 * The extension's store listing (listCoupons with a site) leaves out a code
 * that is BOTH dropped at every source (sourceDroppedSql) AND refused by a
 * shopper's try at the store (refusedInTierSql). Neither half alone filters:
 * a refusal can come from anyone (an anonymous report weighs the same as a
 * forged one, couponSignals.ts), but the drop date is the pipeline's own scrape
 * record, so the most a forged refusal can remove is a code no site lists any
 * more. The store page (listStoreCoupons) never filters; it only orders.
 */
const deadAtSourceSql = () =>
    Prisma.sql`NOT (${sourceDroppedSql()} AND ${refusedInTierSql()})`

/**
 * The order of ONE store's codes: recently-failing codes sink below the rest
 * (false sorts first), and the keeps-failing ones (collapsed by the page and the
 * popup) sink below those; inside each group proven codes lead (proofTierSql),
 * then rankingOrderSql() breaks ties. A shopper's failure report outranks the
 * pipeline's proof: a code proven yesterday that shoppers report failing today
 * still sinks. Sunk, never hidden: the visibility predicate is untouched. It
 * lives in SQL, not as a post-fetch sort, because these lists are paginated
 * (store page: first 20, then /api/coupons pages) and a sort after the fetch
 * could only reorder one page — a failing code on page 1 would still outrank a
 * good one on page 2.
 *
 * Every list uses it. The site-less one (/coupons) kept rankingOrderSql() alone
 * until 2026-12-26, to spare a sort over the whole catalog. No index serves that
 * order, so the sort was always paid, and none of its first 150 codes was a
 * proven one while the catalog held 24,288.
 */
const storeRankingOrderSql = () =>
    Prisma.sql`${failingSinkSql()} ASC, ${keepsFailingSql()} ASC, ${proofTierSql()}, ${rankingOrderSql()}`

/**
 * A search that names a store puts that store's codes first: "nike" listed 17
 * other stores' codes before the first nike.com one. Empty for other searches.
 */
const searchedStoreFirstSql = (search: string | undefined) => {
    const name = search ? storeSearchTerm(search) : ''
    if (!/^[a-z0-9][a-z0-9.-]*$/.test(name)) return Prisma.empty
    // IS TRUE: a code without a store compares as NULL, which DESC puts first.
    return Prisma.sql`(site = ${name} OR site LIKE ${`${likeLiteral(name)}.%`}) IS TRUE DESC, `
}

/**
 * coupons/stats/route.ts's census predicate. Deliberately NOT
 * visibleCouponsWhere(): stats reports a trust census (total vs. expired)
 * among *verified* ('valid') coupons specifically, so it must INCLUDE
 * expired ones (to count them) and EXCLUDE pending/restricted ones (not
 * yet a verified fact) — the opposite shape from the visibility predicate.
 * A code proven only from a minimum spend is left out too: a bare count has
 * no room for the minimum it must be stated with.
 */
const verifiedCensusSql = () => Prisma.sql`status = 'valid'`

/**
 * `COUNT(*)::int` of the PROVEN rows (provenSql), for the
 * thin-page bar (storeIndexability.ts). One fragment so the store page and
 * the sitemap read the same definition of "verified".
 */
const provenCountSql = () =>
    Prisma.sql`COUNT(*) FILTER (WHERE ${provenSql()})::int`

/** Valid codes whose own try in the shop is still open: the last real try is not
 *  "works", or it is an older one at a store on the older-dates list. */
const openChecksSql = () =>
    Prisma.sql`COUNT(*) FILTER (WHERE status = 'valid' AND (
        last_real_try_result IS DISTINCT FROM 'works'
        OR (last_real_try_at < ${CHECK_DATES_SINCE}
            AND site IN (${Prisma.join([...STORES_WITH_OLDER_CHECK_DATES])}))
    ))::int`

/**
 * The store FAQ's coupon kinds (storeFaq.ts), close to coupon-card.tsx's
 * badge rule. Percent-off: discount_type PERCENTAGE (the read boundary
 * upper-cases the producer's open vocabulary, so the SQL does too) with an
 * amount above 0 and below IMPLAUSIBLE_PERCENT_OFF. The card states no number
 * from there on (statedDiscountAmount), so those rows fall into the FAQ's
 * "other offers". Fixed amount: any other type WITH an
 * amount, which the card badges "$N".
 */
const percentOffSql = () =>
    Prisma.sql`UPPER(discount_type) = 'PERCENTAGE' AND discount_amount > 0 AND discount_amount < ${IMPLAUSIBLE_PERCENT_OFF}`
const fixedAmountOffSql = () =>
    Prisma.sql`UPPER(discount_type) IS DISTINCT FROM 'PERCENTAGE' AND discount_amount > 0`

/**
 * A coupon belongs to a store when its `site` IS the store or one of its
 * subdomains: `site` equals the store, or ends in `'.' || store`. Every
 * character of the store matches only itself. The `site LIKE '%.' || store`
 * this replaced read `_` and `%` as wildcards: `a_cd.com` owned
 * shop.abcd.com's codes. The callers bind resolveStoreDomain output, which
 * cannot hold either character, so that was never reachable. This keeps it so
 * without relying on the callers (2026-09-27, fleet ILIKE sweep).
 *
 * The suffix arm is a PREFIX match on the reversed text:
 * `reverse(site) LIKE reverse('.' || store) || '%'`, with the store's LIKE
 * metacharacters (`\`, `%`, `_`) escaped in SQL (so it holds for a column
 * `store` too) and an explicit ESCAPE clause. That form is what
 * coupons_site_reverse_idx (`reverse(site) text_pattern_ops`) can answer, so a
 * bound store makes Postgres BitmapOr coupons_site_idx (exact) with that index
 * (subdomains). The `right(site, length(store) + 1) = '.' || store` this
 * replaced was equivalent but unsargable: the OR forced a Parallel Seq Scan
 * over every coupon on every store read (prod, 2026-10-10: ~40-65 ms x2 per
 * store page). A mere suffix never matches: `notebay.com` does not end in
 * `.ebay.com`. tests/integration/coupons-store-index.itest.ts pins both the
 * semantics and the index use.
 *
 * Case-sensitive on purpose: `site` is stored lowercase, callers lowercase the
 * store, and plain equality keeps using coupons_site_idx. It is the ONE copy of
 * the predicate, so the store page, /api/coupons, the followed-store counts
 * and the shopper-submission known-store probe and dedupe cannot disagree about
 * which rows a store owns. `store` is a bound value or a
 * column expression, and `site` names the coupons column (aliased in a join).
 */
const onStoreSql = (
    store: string | Prisma.Sql,
    site: Prisma.Sql = Prisma.sql`site`,
) => {
    // Backslash first, so the escapes added for % and _ are not re-escaped.
    // The doubled backslashes below are JS escapes: the SQL sees one.
    const escapedReversedSuffix = Prisma.sql`replace(replace(replace(reverse('.' || ${store}), '\\', '\\\\'), '%', '\\%'), '_', '\\_')`
    return Prisma.sql`(${site} = ${store} OR reverse(${site}) LIKE ${escapedReversedSuffix} || '%' ESCAPE '\\')`
}

// ---------------------------------------------------------------------------
// Reads

export type ListCouponsOpts = {
    /** Already-resolved base domain (post getBaseDomain() — the route 400s before calling this on an invalid raw `site`). */
    baseSite?: string
    search?: string
    type?: string
    keyWords?: string
    limit: number
    skip: number
}

/** api/coupons/route.ts GET — the main paginated listing. */
export async function listCoupons(
    opts: ListCouponsOpts,
): Promise<{ coupons: CouponListRow[]; total: number }> {
    const { baseSite, search, type, keyWords, limit, skip } = opts

    // Visible-status predicate (verified, restriction-tagged, and
    // not-yet-verified coupons) — see lib/coupons.ts's
    // VISIBLE_COUPON_STATUSES doc comment for the full rationale.
    const conditions: Prisma.Sql[] = [visibleCouponsWhere()]

    if (baseSite) {
        // `site` is stored lowercase (applyCatalogRows + the
        // lowercase_coupon_sites migration) and this predicate is case-
        // sensitive on purpose — plain equality keeps using coupons_site_idx.
        // Lowercasing the bound value is the one-line guard that keeps a
        // mixed-case caller from matching nothing.
        conditions.push(onStoreSql(baseSite.toLowerCase()))
        // The extension tries this list in order: a code every coupon site
        // dropped AND a shopper's try refused is only a wasted try.
        conditions.push(deadAtSourceSql())
    }

    if (search) {
        const s = `%${likeLiteral(search)}%`
        conditions.push(
            Prisma.sql`(site ILIKE ${s} OR title ILIKE ${s} OR description ILIKE ${s} OR code ILIKE ${s})`,
        )
    }

    if (keyWords) {
        const patterns = keyWords
            .split(',')
            .map(k => k.trim())
            .filter(k => k.length > 0)
            .map(k => `%${likeLiteral(k)}%`)
        if (patterns.length > 0) {
            // Prisma's raw layer won't reliably bind a JS array to an
            // array-typed parameter, so build `ANY(ARRAY[?,?,...]::text[])`
            // explicitly (same pattern as catalog/applyCatalogRows.ts's
            // pgTextArray) instead of the porsager `ANY(${patterns})` form.
            conditions.push(
                Prisma.sql`description ILIKE ANY(ARRAY[${Prisma.join(patterns)}]::text[])`,
            )
        }
    }

    if (type && type !== 'all') {
        // Case-insensitive match: the external producer writes discount_type
        // in varying casing (the read boundary uppercase-normalizes it — see
        // couponsDb.ts's CouponListRowSchema), so a case-sensitive `=`
        // silently dropped lowercase rows (e.g. 'percentage') from filtered
        // listings. Normalize both sides.
        conditions.push(Prisma.sql`UPPER(discount_type) = UPPER(${type})`)
    }

    const whereClause = Prisma.join(conditions, ' AND ')
    const order = Prisma.sql`${searchedStoreFirstSql(search)}${storeRankingOrderSql()}`

    // Filter once, sort a few narrow columns, count the same rows, then read the
    // page's own rows. The list and its total used to filter the whole catalog
    // separately; sorting whole rows (texts included) went to disk.
    const [page] = parseCouponRows(
        CouponPageRowSchema,
        await prisma.$queryRaw(Prisma.sql`
            WITH listed AS MATERIALIZED (
                SELECT id, site, status, rating, created_at, updated_at,
                       source_dropped_at, minimum_order, minimum_order_currency
                FROM coupons
                WHERE ${whereClause}
            )
            SELECT ARRAY(
                       SELECT id FROM listed
                       ORDER BY ${order} LIMIT ${limit} OFFSET ${skip}
                   ) AS ids,
                   (SELECT COUNT(*) FROM listed)::int AS total
        `),
        'coupons.page',
    )
    if (!page || page.ids.length === 0) {
        return { coupons: [], total: page?.total ?? 0 }
    }

    const rawCoupons = await prisma.$queryRaw(Prisma.sql`
        SELECT id, code, site, title, description, rating,
               discount_type, discount_amount, expiry, expired,
               times_used AS "timesUsed",
               status, verification_message AS "verificationMessage",
               (new_customers_only IS TRUE) AS "newCustomersOnly",
               ${minimumSpendColumnsSql()}
        FROM coupons
        WHERE id IN (${Prisma.join(page.ids)})
        ORDER BY ${order}
    `)
    const coupons = forShoppers(
        parseCouponRows(CouponListRowSchema, rawCoupons, 'coupons.list'),
    )
    return { coupons, total: page.total }
}

/**
 * One coupon by id, under the same visibility predicate and shopper text
 * cleanup as listCoupons, or null when it does not exist or is not visible.
 * The MCP `get_coupon` tool (src/lib/mcp/tools/coupons.ts) is the reader.
 */
export async function getVisibleCoupon(
    couponId: string,
): Promise<CouponListRow | null> {
    const rawCoupons = await prisma.$queryRaw(Prisma.sql`
        SELECT id, code, site, title, description, rating,
               discount_type, discount_amount, expiry, expired,
               times_used AS "timesUsed",
               status, verification_message AS "verificationMessage",
               (new_customers_only IS TRUE) AS "newCustomersOnly",
               ${minimumSpendColumnsSql()}
        FROM coupons
        WHERE ${visibleCouponsWhere()} AND id = ${couponId}::text
        LIMIT 1
    `)
    const [coupon] = forShoppers(
        parseCouponRows(CouponListRowSchema, rawCoupons, 'coupons.get'),
    )
    return coupon ?? null
}

/** What the store page's FAQ may state about a store, all read from the
 *  catalog in the count query below (never per-store invented copy). */
export type StoreCouponFacts = {
    percentOffCodes: number
    /** Largest percent-off amount, or null when there is no percent-off code. */
    bestPercentOff: number | null
    fixedAmountCodes: number
    /** Visible codes the verifier proved working (provenSql), SQL-counted. */
    provenCodes: number
    /** Newest `updated_at` among the store's visible codes. */
    lastUpdated: Date | null
    /** Only for the robots rule, never shown: see indexabilityCountSql. */
    indexabilityCodes: number
    /** Only for the robots rule: the page met the bar within KEEP_OPEN_DAYS. */
    pageWasOpen: boolean
}

/** The last time a code was really tried in the shop: the shop took it, or the
 *  shop itself said no. An inconclusive check is neither, so `at` can be older
 *  than the code's last check and `result` can disagree with its status. */
type LastRealTry = {
    at: Date
    result: (typeof REAL_TRY_RESULTS)[number]
}

/** (marketing)/coupons/[store]/page.tsx — SSR store page, fixed PAGE_SIZE, no pagination/search/type/keyword.
 *
 *  `hasSupplierRow`: at least one RETURNED row is a supplier row (not
 *  shopper-submitted), which already proves the store is known, so the page can
 *  skip isKnownStore's probe. False does not mean unknown: the supplier rows may
 *  sit beyond `limit` or be invisible, or the store may be known only through a
 *  store_configs row.
 *
 *  `lastRealTries`: coupon id -> its last real try, for the returned rows that
 *  have one (T-28514). Beside the rows, not on them: CouponListRow is also what
 *  GET /api/coupons (the extension), the MCP tools and the card get.
 *
 *  `openChecks`: valid codes of the WHOLE store (not only the returned rows)
 *  whose own try is still open (openChecksSql). Above 0, the page says "it
 *  worked" about no code (withLastRealTries.ts). */
export async function listStoreCoupons(
    baseSite: string,
    limit: number,
): Promise<{
    coupons: CouponListRow[]
    total: number
    facts: StoreCouponFacts
    hasSupplierRow: boolean
    lastRealTries: Map<string, LastRealTry>
    openChecks: number
}> {
    // Match /api/coupons: same visibility predicate, so SSR HTML and the
    // client fetch agree (no hydration flash) — see lib/coupons.ts's
    // VISIBLE_COUPON_STATUSES doc comment for the full rationale.
    const visible = visibleCouponsWhere()
    // Same one-line guard as listCoupons: the column is lowercase, the
    // predicate is case-sensitive (index-friendly), so the bound base must be
    // lowercase too. resolveStoreDomain already lowercases for the page; this
    // makes the read correct for any caller.
    const base = baseSite.toLowerCase()
    const [rawCoupons, rawTotalRow] = await Promise.all([
        prisma.$queryRaw(Prisma.sql`
            SELECT id, code, site, title, description, rating,
                   discount_type, discount_amount, expiry, expired,
                   times_used AS "timesUsed",
                   status, verification_message AS "verificationMessage",
                   (new_customers_only IS TRUE) AS "newCustomersOnly",
                   ${minimumSpendColumnsSql()},
                   (submission_source IS NULL) AS "isSupplier",
                   last_real_try_at AS "lastRealTryAt",
                   last_real_try_result AS "lastRealTryResult"
            FROM coupons
            WHERE ${visible}
              AND ${onStoreSql(base)}
            ORDER BY ${storeRankingOrderSql()}
            LIMIT ${limit}
        `),
        // One aggregate: the count every store page needs, plus the facts
        // its FAQ states, so the store's rows are read once, not twice.
        prisma.$queryRaw(Prisma.sql`
            SELECT COUNT(*)::int AS total,
                   COUNT(*) FILTER (WHERE ${percentOffSql()})::int AS percent_off_codes,
                   MAX(discount_amount) FILTER (WHERE ${percentOffSql()}) AS best_percent_off,
                   COUNT(*) FILTER (WHERE ${fixedAmountOffSql()})::int AS fixed_amount_codes,
                   ${provenCountSql()} AS proven_codes,
                   ${openChecksSql()} AS open_checks,
                   MAX(updated_at) AS last_updated,
                   (SELECT ${indexabilityCountSql()} FROM coupons
                    WHERE ${statusVisibleSql()} AND ${onStoreSql(base)}
                   ) AS indexability_count,
                   EXISTS (
                       SELECT 1 FROM store_page_openings
                       WHERE base = ${base}
                         AND last_open_at > now() - make_interval(days => ${KEEP_OPEN_DAYS}::int)
                   ) AS was_open_recently
            FROM coupons
            WHERE ${visible}
              AND ${onStoreSql(base)}
        `),
    ])
    const listRows = parseCouponRows(
        StoreListRowSchema,
        rawCoupons,
        'store-page.coupons',
    )
    const hasSupplierRow = listRows.some(row => row.isSupplier)
    const lastRealTries = new Map<string, LastRealTry>()
    // Strip what only this read selects: it goes no further on the row itself
    // (StoreListRowSchema).
    const coupons = forShoppers(
        listRows.map(
            ({
                isSupplier: _isSupplier,
                lastRealTryAt: at,
                lastRealTryResult: result,
                ...row
            }) => {
                // Where the shop takes any code, `forShoppers` hides a
                // `valid`; its "works" is worth as little.
                const provesNothing =
                    result === 'works' &&
                    shopperStatus(row.site, 'valid') !== 'valid'
                if (at && result && !provesNothing) {
                    lastRealTries.set(row.id, { at, result })
                }
                return row
            },
        ),
    )
    const [aggregate] = parseCouponRows(
        StoreCouponAggregateRowSchema,
        rawTotalRow,
        'store-page.count',
    )

    return {
        coupons,
        total: aggregate?.total ?? 0,
        facts: {
            percentOffCodes: aggregate?.percent_off_codes ?? 0,
            bestPercentOff: aggregate?.best_percent_off ?? null,
            fixedAmountCodes: aggregate?.fixed_amount_codes ?? 0,
            provenCodes: aggregate?.proven_codes ?? 0,
            lastUpdated: aggregate?.last_updated ?? null,
            indexabilityCodes: aggregate?.indexability_count ?? 0,
            pageWasOpen: aggregate?.was_open_recently ?? false,
        },
        hasSupplierRow,
        lastRealTries,
        openChecks: aggregate?.open_checks ?? 0,
    }
}

/**
 * How many of one store's visible codes a shopper's checkout applied
 * successfully (coupon_signals.last_worked_at) within the last `days` days.
 * Read-only. The T-7856 pilot's freshness note ("3 worked in the last 7 days",
 * storeIntentPilot.ts) is the only caller: it counts the whole store, not just
 * the 20 rows the page lists. The window compares against UTC because Prisma
 * writes the timestamp-WITHOUT-time-zone column as UTC (see failingSinkSql).
 */
export async function countStoreCodesWorkedWithinDays(
    baseSite: string,
    days: number,
): Promise<number> {
    if (!Number.isInteger(days) || days <= 0) {
        throw new Error(
            `countStoreCodesWorkedWithinDays: days must be a positive integer, got ${days}`,
        )
    }
    const [row] = parseCouponRows(
        WorkedCountRowSchema,
        await prisma.$queryRaw(Prisma.sql`
            SELECT COUNT(*)::int AS worked
            FROM coupon_signals s
            JOIN coupons c ON c.id = s.coupon_id
            WHERE ${visibleCouponsWhere('c')}
              AND ${onStoreSql(baseSite.toLowerCase())}
              AND s.last_worked_at > (NOW() AT TIME ZONE 'UTC') - (${days}::int * INTERVAL '1 day')
        `),
        'store-page.worked-count',
    )
    return row?.worked ?? 0
}

/** The description, or nothing where it promises a saving no store was seen to give (coupons.ts IMPLAUSIBLE_PERCENT_OFF). */
function descriptionForShoppers(raw: string): string {
    const text = couponPlainText(raw)
    return promisesImplausiblePercent(text) ? '' : text
}

/**
 * The coupon rows a shopper-facing surface may render: the verifier's
 * `verification_message` is replaced by what a shopper may read of it, which
 * is usually nothing (couponVerificationText.ts has the prod vocabulary that
 * made this necessary), and a title that is only a button label or scraped
 * page chrome is replaced by one built from the row (couponTitleText.ts).
 * The title and description are decoded to plain text first: the supplier
 * stores some HTML-escaped (couponPlainText.ts).
 * A `valid` at a store that accepts any code reads as unverified
 * (unprovenStores.ts).
 * Both listing reads go through it, so /api/coupons (the extension popup,
 * agents) and the SSR pages agree.
 */
function forShoppers(rows: CouponListRow[]): CouponListRow[] {
    return rows.map(row => ({
        ...row,
        title: shopperCouponTitle({
            ...row,
            title: couponPlainText(row.title),
        }),
        discount_amount: statedDiscountAmount(row),
        description: descriptionForShoppers(row.description),
        status: shopperStatus(row.site, row.status),
        verificationMessage: shopperVerificationText(
            row.status,
            row.verificationMessage,
        ),
    }))
}

/** api/coupons/stats/route.ts GET — trust census (verifiedCensusSql, NOT visibleCouponsWhere — see the fragment doc comment). Falls back to a zeroed row (no `{total:0,expired:0}` shaping left for the route). */
export async function getCouponStats(): Promise<StatsRow> {
    const rawRows = await prisma.$queryRaw(Prisma.sql`
        SELECT
            COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE expired = TRUE)::int AS expired
        FROM coupons
        WHERE ${verifiedCensusSql()}
    `)
    const rows = parseCouponRows(StatsRowSchema, rawRows, 'coupons.stats')
    return rows[0] ?? { total: 0, expired: 0 }
}

/**
 * api/account/overview GET — live "12 codes right now" counts for the stores a
 * user follows, one query for the whole list.
 *
 * Lives here rather than in the account route for the same reason every other
 * catalog read does: it must share `visibleCouponsWhere()` and the
 * `onStoreSql()` store-matching predicate with listStoreCoupons, or the count
 * under a favorite would disagree with the store page that favorite links to.
 * A second hand-written copy of either predicate is exactly the F-006 drift
 * this module exists to prevent.
 *
 * `stores` are already-normalized registrable domains (resolveStoreDomain
 * output, the same vocabulary favorite_stores.store_name stores). UNNEST turns
 * the array into rows so a LEFT JOIN can report a genuine 0 for a followed
 * store with no live codes — the caller distinguishes "0 codes" from "no count
 * available" and the UI renders neither as a placeholder.
 */
export async function countCouponsForStores(
    stores: string[],
): Promise<Map<string, number>> {
    if (stores.length === 0) return new Map()
    const rawRows = await prisma.$queryRaw(Prisma.sql`
        SELECT f.store AS site, COUNT(c.id)::int AS coupon_count
        FROM UNNEST(${stores}::text[]) AS f(store)
        LEFT JOIN coupons c
               ON ${onStoreSql(Prisma.sql`f.store`, Prisma.sql`c.site`)}
              AND ${visibleCouponsWhere('c')}
        GROUP BY f.store
    `)
    const rows = parseCouponRows(
        SiteCountRowSchema,
        rawRows,
        'account.favorite-counts',
    )
    const counts = new Map<string, number>()
    for (const row of rows) {
        if (row.site) counts.set(row.site, row.coupon_count)
    }
    return counts
}

/** api/coupons/stores/route.ts GET — store-name autocomplete; q-present/absent branch is a genuinely different query (ILIKE vs. no filter), not just an optional param. */
export async function listStoreOptions(
    q: string,
    limit: number,
): Promise<SiteRow[]> {
    const rawRows = q
        ? await prisma.$queryRaw(Prisma.sql`
              SELECT DISTINCT site FROM coupons
              WHERE ${visibleCouponsWhere()}
                AND (site ILIKE ${'%' + likeLiteral(q) + '%'} OR site ILIKE ${likeLiteral(q) + '%'})
              ORDER BY site ASC
              LIMIT ${limit}
          `)
        : await prisma.$queryRaw(Prisma.sql`
              SELECT DISTINCT site FROM coupons
              WHERE ${visibleCouponsWhere()}
              ORDER BY site ASC
              LIMIT ${limit}
          `)
    return parseCouponRows(SiteRowSchema, rawRows, 'coupons.stores')
}

/**
 * app/sitemap.ts — one aggregate row per RAW `coupons.site` among VISIBLE
 * coupons: its visible-coupon count and its newest `updated_at`.
 *
 * Deliberately NOT collapsed to the registrable domain here: the slug→base
 * rule lives in exactly one place (src/lib/storeDomain.ts's resolveStoreDomain,
 * Public-Suffix-List backed) and src/lib/seo/sitemapStores.ts applies it plus
 * the shared indexability policy to these rows. That keeps this read a plain
 * indexed GROUP BY (no SQL re-implementation of the PSL) and keeps the sitemap's
 * "which base, is it indexable" decisions testable without a database.
 *
 * `MAX(updated_at)` is the sitemap's `<lastmod>` source — a real catalog
 * timestamp (the producer's last-write stamp), never an invented date.
 * `coupon_count` is the number the store page shows, `indexability_count` the
 * one its robots rule reads (indexabilityCountSql), so
 * a site that appears here has ≥1 visible coupon under that raw slug.
 * `site IS NOT NULL` makes the row's `site` non-null (SiteAggregateRowSchema).
 */
export async function listStoreSitemapEntries(
    limit: number,
): Promise<SiteAggregateRow[]> {
    const rawRows = await prisma.$queryRaw(Prisma.sql`
        SELECT site,
               ${shownCountSql()} AS coupon_count,
               ${indexabilityCountSql()} AS indexability_count,
               ${provenCountSql()} AS proven_count,
               MAX(updated_at) AS last_updated
        FROM coupons
        WHERE ${statusVisibleSql()} AND site IS NOT NULL
        GROUP BY site
        ORDER BY site ASC
        LIMIT ${limit}
    `)
    return parseCouponRows(SiteAggregateRowSchema, rawRows, 'sitemap.stores')
}

/** The two raw-slug windows around a store, for the store page's "More stores" links. */
export type NeighbourStoreRowsResult = {
    /** `site < base`, nearest first (ORDER BY site DESC). */
    before: SiteAggregateRow[]
    /** `site > base`, nearest first (ORDER BY site ASC). */
    after: SiteAggregateRow[]
}

/**
 * (marketing)/coupons/[store]/page.tsx's "More stores" section — the `limit`
 * visible sites alphabetically just before and just after `base`, as the same
 * per-site aggregate rows the sitemap reads (count + newest updated_at), so
 * src/lib/seo/storeDirectory.ts's pickNeighbourStores can collapse them with
 * the sitemap's own collapseStoreRows and show real coupon counts.
 *
 * Why this exists: every store page linking to its alphabetical neighbours
 * turns ~4,262 sitemap-only orphans into one crawl chain across the whole
 * catalog (audit 2026-09-11: 8 store pages had any internal inbound link).
 *
 * Two range scans, not one: `site < base ORDER BY site DESC LIMIT n` and
 * `site > base ORDER BY site ASC LIMIT n` each walk `coupons_site_idx` from
 * the boundary and stop after n groups — a single query would need a window
 * function over every site. Comparison is on the RAW slug (the index's
 * collation order); the caller collapses subdomain/mixed-case slugs to their
 * base afterwards, which is why it over-fetches (NEIGHBOUR_FETCH_LIMIT).
 * `visibleCouponsWhere()` keeps every row here a store with ≥1 visible coupon,
 * i.e. an indexable page worth linking to.
 */
export async function listNeighbourStoreRows(
    base: string,
    limit: number,
): Promise<NeighbourStoreRowsResult> {
    const [beforeRaw, afterRaw] = await Promise.all([
        prisma.$queryRaw(Prisma.sql`
            SELECT site,
                   ${shownCountSql()} AS coupon_count,
                   ${indexabilityCountSql()} AS indexability_count,
                   ${provenCountSql()} AS proven_count,
                   MAX(updated_at) AS last_updated
            FROM coupons
            WHERE ${statusVisibleSql()} AND site IS NOT NULL AND site < ${base}
            GROUP BY site
            ORDER BY site DESC
            LIMIT ${limit}
        `),
        prisma.$queryRaw(Prisma.sql`
            SELECT site,
                   ${shownCountSql()} AS coupon_count,
                   ${indexabilityCountSql()} AS indexability_count,
                   ${provenCountSql()} AS proven_count,
                   MAX(updated_at) AS last_updated
            FROM coupons
            WHERE ${statusVisibleSql()} AND site IS NOT NULL AND site > ${base}
            GROUP BY site
            ORDER BY site ASC
            LIMIT ${limit}
        `),
    ])
    return {
        before: parseCouponRows(
            SiteAggregateRowSchema,
            beforeRaw,
            'store.neighbours.before',
        ),
        after: parseCouponRows(
            SiteAggregateRowSchema,
            afterRaw,
            'store.neighbours.after',
        ),
    }
}

/** api/coupons/filters/route.ts GET — sites half. The route's `includeSites` gate stays there (calls this only when true); this fn only owns its own `sitesLimit<=0` short-circuit. */
export async function listFilterSites(sitesLimit: number): Promise<SiteRow[]> {
    if (sitesLimit <= 0) return []
    // F-006 — unified to the same visibleCouponsWhere() predicate every
    // other coupon read route uses. Previously this route alone used a
    // narrower 'valid'-only + expired=FALSE filter, an accidental drift
    // that made these dropdowns under-represent sites/types whose
    // coupons are pending/restricted-but-real (visible in /api/coupons
    // and the store page, but absent from these filter options).
    // Deliberate, flagged behavior change: broadens the site/type
    // filter lists to match the listing they filter. Rollback (if ever
    // needed): swap visibleCouponsWhere() back to `status = 'valid'`
    // (+ `AND expired = FALSE`) in both queries below.
    const rawSites = await prisma.$queryRaw(Prisma.sql`
        SELECT DISTINCT site FROM coupons
        WHERE ${visibleCouponsWhere()} AND site IS NOT NULL
        ORDER BY site ASC
        LIMIT ${sitesLimit}
    `)
    return parseCouponRows(SiteRowSchema, rawSites, 'coupons.filters.sites')
}

/** api/coupons/filters/route.ts GET — types half, always runs (no gate). */
export async function listFilterDiscountTypes(): Promise<DiscountTypeRow[]> {
    const rawDiscountTypes = await prisma.$queryRaw(Prisma.sql`
        SELECT DISTINCT discount_type FROM coupons
        WHERE ${visibleCouponsWhere()} AND discount_type IS NOT NULL
    `)
    return parseCouponRows(
        DiscountTypeRowSchema,
        rawDiscountTypes,
        'coupons.filters.types',
    )
}

/** api/sites/top-sites/route.ts GET — fixed LIMIT 4, no `.filter(Boolean)` (pre-existing behavior, preserved as-is). */
export async function listTopSites(): Promise<SiteCountRow[]> {
    const rawRows = await prisma.$queryRaw(Prisma.sql`
        SELECT site, COUNT(*)::int AS coupon_count
        FROM coupons
        WHERE ${visibleCouponsWhere()}
        GROUP BY site
        ORDER BY coupon_count DESC
        LIMIT 4
    `)
    return parseCouponRows(SiteCountRowSchema, rawRows, 'sites.top-sites')
}

/**
 * supported-stores/page.tsx — the newest `limit` stores to become supported,
 * newest first. See RecentStoreRowSchema for why `store_configs.created_at` is
 * the signal and `MIN(coupons.created_at)` is not.
 *
 * The EXISTS gate is not decoration: `store_configs` and the page's store
 * universe are different populations (the page searches `coupons.site`, and
 * every tile links to `/coupons/<site>`), so a config whose store has no
 * visible coupons would render a tile that claims coupons and lands the
 * shopper on an empty page. Gating on the SAME visibility predicate every
 * other listing read uses keeps the two in step by construction. Measured on
 * prod: 28ms, index-only probes via `coupons_site_idx`, against the 145ms the
 * page's existing listTopSites read already costs — and the page issues both
 * concurrently, so first paint waits on the slower one, unchanged.
 *
 * Unqualified `status`/`expired` inside the subquery resolve to `coupons` (its
 * innermost FROM); `store_configs` has neither column, so there is nothing for
 * them to bind to in the outer scope either.
 */
export async function listRecentlyAddedStores(
    limit: number,
): Promise<RecentStoreRow[]> {
    const rawRows = await prisma.$queryRaw(Prisma.sql`
        SELECT sc.store_name, sc.created_at AS added_at
        FROM store_configs sc
        WHERE EXISTS (
            SELECT 1 FROM coupons c
            WHERE c.site = sc.store_name AND ${visibleCouponsWhere('c')}
        )
        ORDER BY sc.created_at DESC
        LIMIT ${limit}
    `)
    return parseCouponRows(
        RecentStoreRowSchema,
        rawRows,
        'sites.recently-added',
    )
}

/**
 * api/coupons/recently-worked GET (via recentlyWorkedCouponsCache.ts) — the
 * landing page's "Codes that just worked": the newest `limit` VISIBLE coupons a
 * shopper applied successfully, newest first, however long ago (owner,
 * 2026-10-02: a 24h window left the section near-empty on quiet days; the
 * tile shows the age, and Verified only inside WORKED_VERIFIED_WINDOW_HOURS).
 * Read-only: it joins the app-owned `coupon_signals` (written only by
 * couponSignals.recordWorked) to the catalog and writes neither.
 *
 * A SQL join rather than attachSignals()'s app-side merge because the
 * question runs the other way: attachSignals decorates coupons a listing
 * already picked, while this read picks coupons BY their signal — which only
 * the join can do without pulling every signal row into memory. Both tables
 * live in the app's own Postgres since the ownership inversion.
 *
 * Plan: ORDER BY last_worked_at DESC + LIMIT walks
 * `coupon_signals_last_worked_at_idx` (DESC) newest-first, each row probing
 * `coupons_pkey`, and stops once `limit` visible rows are found — no catalog
 * scan. `visibleCouponsWhere()`'s
 * unqualified `status`/`expired` resolve to `coupons` (coupon_signals has
 * neither column). `s.coupon_id DESC` makes the order total so ties on the
 * same millisecond cannot reorder between cache rebuilds.
 */
// Restriction-tagged codes are left out: a landing tile inside the proof window
// renders the proven-by-use Verified badge, and couponBadge() keeps restricted
// codes amber, so featuring one would show a badge its store page contradicts.
export async function listRecentlyWorkedCoupons(
    limit: number,
): Promise<RecentlyWorkedCouponRow[]> {
    const rawRows = await prisma.$queryRaw(Prisma.sql`
        SELECT c.id, c.code, c.site, c.title,
               c.discount_type, c.discount_amount,
               ${minimumSpendColumnsSql()},
               s.last_worked_at AS "lastWorkedAt"
        FROM coupon_signals s
        JOIN coupons c ON c.id = s.coupon_id
        WHERE s.last_worked_at IS NOT NULL
          AND ${visibleCouponsWhere('c')}
          AND c.status NOT IN (${Prisma.join([...RESTRICTED_COUPON_STATUSES])})
          AND c.site IS NOT NULL
        ORDER BY s.last_worked_at DESC, s.coupon_id DESC
        LIMIT ${limit}
    `)
    // Same shopper-facing title as the listing reads (forShoppers), so a tile
    // and the store page it links to name the code the same way.
    return parseCouponRows(
        RecentlyWorkedCouponRowSchema,
        rawRows,
        'coupons.recently-worked',
    ).map(row => ({
        ...row,
        discount_amount: statedDiscountAmount(row),
        title: shopperCouponTitle({
            ...row,
            title: couponPlainText(row.title),
        }),
    }))
}

/**
 * The welcome page's "Try it now" block (shopsToTryCache.ts): shops where the
 * extension fills in the code itself AND a code that is `valid` now worked the
 * last time it was tried there, within SHOPS_TO_TRY_WINDOW_DAYS. Shops where
 * that happened on the most DIFFERENT carts come first, so a visitor's own cart
 * has the best chance. The number of codes alone says little about that: hundreds
 * of codes can all have worked on one and the same item and on nothing else.
 *
 * - A shopper's checkout is a cart of its own; the pipeline names its cart in
 *   verification_message ("cart 1 item / 45.00 USD"). A shop whose message names
 *   none still stands, behind the ones that do.
 *
 * - `labels` are the shops people may know (shopsToTryCache.ts): the part of the
 *   domain in front of the first dot. The caller keeps registrable domains only,
 *   so that part is the brand. It is filtered here, before the LIMIT, because most
 *   qualifying shops are ones hardly anybody has heard of.
 * - The join is the condition GET /api/extension/supported-stores serves a store
 *   under (listSupportedStoreConfigs), on the exact host the link opens. The rest
 *   of that rule is TypeScript and lives with the caller.
 * - "Tried" is either a shopper's checkout (coupon_signals) or the pipeline's own
 *   try (coupons.last_real_try_*). The newest of all of them has to be a "works".
 * - A pipeline "works" counts from REAL_TRIES_COUNT_SINCE on; a "refused" always.
 */
export async function listShopsToTry(
    limit: number,
    labels: readonly string[],
): Promise<ShopToTryRow[]> {
    const rawRows = await prisma.$queryRaw(Prisma.sql`
        SELECT c.site,
               store_configs.coupon_input_xpath AS "couponInput",
               MAX(tried.worked_at) AS "lastWorkedAt"
        FROM coupons c
        JOIN store_configs ON store_configs.store_name = c.site
        LEFT JOIN coupon_signals s ON s.coupon_id = c.id
        CROSS JOIN LATERAL (
            SELECT GREATEST(
                       s.last_worked_at,
                       CASE WHEN c.last_real_try_result = 'works'
                             AND c.last_real_try_at >= (${REAL_TRIES_COUNT_SINCE.toISOString()}::timestamptz AT TIME ZONE 'UTC')
                            THEN c.last_real_try_at END
                   ) AS worked_at,
                   GREATEST(
                       s.last_failed_at,
                       CASE WHEN c.last_real_try_result = 'refused'
                            THEN c.last_real_try_at END
                   ) AS refused_at
        ) tried
        WHERE c.status = 'valid'
          AND split_part(c.site, '.', 1) = ANY(${[...labels]}::text[])
          AND ${visibleCouponsWhere('c')}
          AND store_configs.coupon_input_xpath IS NOT NULL
          AND store_configs.apply_button_xpath IS NOT NULL
          AND ${STORE_CONFIG_STILL_SERVED_SQL}
          AND tried.worked_at > (NOW() AT TIME ZONE 'UTC') - (${SHOPS_TO_TRY_WINDOW_DAYS}::int * INTERVAL '1 day')
          AND (tried.refused_at IS NULL OR tried.refused_at < tried.worked_at)
        GROUP BY c.site, store_configs.coupon_input_xpath
        ORDER BY COUNT(DISTINCT substring(c.verification_message FROM 'cart [0-9]+ items? / ([0-9.]+ [A-Z]+)'))
                 + COUNT(*) FILTER (WHERE s.last_worked_at > (NOW() AT TIME ZONE 'UTC') - (${SHOPS_TO_TRY_WINDOW_DAYS}::int * INTERVAL '1 day')) DESC,
                 COUNT(*) DESC, MAX(tried.worked_at) DESC, c.site
        LIMIT ${limit}
    `)
    return parseCouponRows(ShopToTryRowSchema, rawRows, 'welcome.shops-to-try')
}

/** api/sites/search-supported/route.ts POST — fixed LIMIT 20. The route's empty-query early return (`{sites:[]}` without querying) stays there; this fn assumes a non-empty `q`. */
export async function searchSupportedSites(q: string): Promise<SiteRow[]> {
    // Ranked before the LIMIT, or an exact store loses its slot to longer
    // names that merely contain it: `on.com` sorts after 20 `…on.com` stores
    // alphabetically. Exact match, then prefix, then shortest name. The outer
    // SELECT exists because Postgres only lets a DISTINCT query ORDER BY
    // expressions in its select list.
    const rawRows = await prisma.$queryRaw(Prisma.sql`
        SELECT site FROM (
            SELECT DISTINCT site FROM coupons
            WHERE ${visibleCouponsWhere()}
              AND site ILIKE ${'%' + likeLiteral(q) + '%'}
        ) matches
        ORDER BY (site = ${q}) DESC, (site ILIKE ${likeLiteral(q) + '%'}) DESC,
                 length(site) ASC, site ASC
        LIMIT 20
    `)
    return parseCouponRows(SiteRowSchema, rawRows, 'sites.search-supported')
}

/**
 * api/extension/supported-stores/route.ts GET — one row per store with the
 * xpaths the extension's apply engine needs. W4 remap (RULING B): the app's
 * `store_configs` is the FLATTENED published shape — one row per store_name,
 * the 8 xpaths as columns, and NONE of the pipeline-internal
 * is_active/priority/store_id/metadata that the pre-W4 external query joined
 * across store_verification_configs ⋈ verification_stores. That selection
 * logic (highest-priority active config, extension_compatible verdict) is
 * PRE-RESOLVED at ingest time, so this read is a plain one-row-per-store
 * projection. The only predicate kept is the business filter the extension
 * genuinely can't work without: coupon_input + apply_button non-null
 * (coupon-apply.js fills the input then clicks apply and bails with no
 * fallback if either is missing; the other xpaths all have generic fallbacks).
 * Still parses under StoreConfigRowSchema (identical column names).
 */
export async function listSupportedStoreConfigs(): Promise<StoreConfigRow[]> {
    const rawRows = await prisma.$queryRaw(Prisma.sql`
        SELECT store_name,
               show_input_xpath,
               dismiss_button_xpath,
               coupon_input_xpath,
               apply_button_xpath,
               price_container_xpath,
               success_indicator_xpath,
               error_indicator_xpath,
               coupon_remove_xpath,
               origin
        FROM store_configs
        WHERE coupon_input_xpath IS NOT NULL
          AND apply_button_xpath IS NOT NULL
          AND ${STORE_CONFIG_STILL_SERVED_SQL}
        ORDER BY store_name
    `)
    return parseCouponRows(
        StoreConfigRowSchema,
        rawRows,
        'extension.supported-stores',
    )
}

/**
 * api/sources/route.ts GET — the published `sources` rows (id/source/websites/
 * status), each LEFT JOINed to its coupons for the per-source aggregates.
 * sources owns no coupon-aggregate columns and there is no FK to coupons; the
 * one real relationship is sources.websites[] (the domains a source covers)
 * against coupons.site (each coupon's own domain) — an array-membership join,
 * not a scalar FK. A source with an empty/no-match websites[] correctly
 * aggregates to zero. Every aggregate keeps its `::int` cast so `$queryRaw`
 * returns JS `number`, not BigInt (which SourceRowSchema's z.number() rejects).
 */
export async function listActiveSources(): Promise<SourceRow[]> {
    const rawRows = await prisma.$queryRaw(Prisma.sql`
        SELECT
            s.id,
            s.source,
            s.websites,
            s.status,
            COALESCE(COUNT(c.id), 0)::int AS total_coupons,
            COALESCE(SUM(c.times_used), 0)::int AS total_used,
            COALESCE(SUM(CASE WHEN c.expired THEN 1 ELSE 0 END), 0)::int AS total_expired
        FROM sources s
        LEFT JOIN coupons c ON c.site = ANY(s.websites)
        WHERE s.status = 'ACTIVE'
        GROUP BY s.id, s.source, s.websites, s.status
    `)
    return parseCouponRows(SourceRowSchema, rawRows, 'sources.list')
}

// ---------------------------------------------------------------------------
// Writes — the sanctioned mutations of the app-owned published catalog (W4-D2).
// They run on the app's OWN Postgres (DATABASE_URL) via prisma, NOT the external
// read-only caramel_coupons DB. No zod on these: they preserve the pre-existing
// plain-count (expire) / void (sources insert) shapes rather than introducing
// new validation as a drive-by. (incrementCouponUsage was retired — usage
// telemetry now lives in couponSignals.recordUsage; see RULING C′.)

/**
 * api/coupons/expire/route.ts POST — bulk-expire, COUPONS_ADMIN_SECRET-gated.
 * Caller has already deduped/validated/capped `ids` (numeric strings — the app
 * Coupon.id is a string). `$executeRaw` returns the affected-row count directly,
 * which — with the `AND expired = FALSE` guard — is exactly the number of
 * FALSE→TRUE transitions (the old RETURNING-id `rows.length` semantics).
 *
 * The `updated_at = NOW()` bump is the deliberate admin-override "last-writer-
 * wins": a later pipeline push carrying an OLDER updated_at won't un-expire the
 * row under the ingest only-if-newer rule (intended). `IN ()` is invalid SQL, so
 * an empty `ids` short-circuits to 0 (the route also guards this).
 */
export async function expireCoupons(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0
    const affected = await prisma.$executeRaw(Prisma.sql`
        UPDATE coupons
        SET expired = TRUE,
            expiry = NOW()::text,
            updated_at = NOW()
        WHERE id IN (${Prisma.join(ids)}) AND expired = FALSE
    `)
    return affected
}

/**
 * The slice of the Prisma client the coupon_signals writers below need: the
 * singleton and an interactive-transaction client both satisfy it, so
 * couponSignals.ts runs the same statement inside a caller's transaction.
 */
type CouponSignalSqlClient = Pick<Prisma.TransactionClient, '$queryRaw'>

/** The UTC wall-clock `now` the coupon_signals timestamps are stamped with. */
const SIGNAL_NOW_UTC = Prisma.sql`(NOW() AT TIME ZONE 'UTC')`

/**
 * ONE statement: `INSERT INTO coupon_signals (...) SELECT ... WHERE EXISTS
 * (SELECT 1 FROM coupons WHERE id = $id) ON CONFLICT (coupon_id) DO UPDATE ...
 * RETURNING fail_weight`. The three public writers below supply the column
 * list, the SELECT list and the DO UPDATE SET; this adds the existence gate.
 *
 * Why the gate rides in the write: coupon_signals carries no FK to `coupons` on
 * purpose (an aggregate may outlive a tombstoned coupon), so an ungated upsert
 * mints a row for ANY numeric id: unbounded table growth, and a failure count
 * pre-seeded on an id the catalog (or the shopper sequence) has not issued yet.
 * A separate existence SELECT before the write doubled the statements on the
 * extension's highest-volume path (it fires "used" and "worked" together on
 * every apply). With the check inside the INSERT, an id that is not a catalog
 * row selects zero rows, inserts nothing, never reaches ON CONFLICT and
 * RETURNS no row: that is how a caller tells "unknown coupon" (null) from a
 * write (the row's fail_weight after it).
 *
 * Status-agnostic on purpose: any `coupons` row counts, hidden ('invalid'),
 * 'expired' and `expired = TRUE` rows included. A signal never changes
 * visibility (DESIGN.md (q): it only reorders what visibleCouponsWhere() already
 * lists), so one on a hidden row is harmless and bounded by the catalog size,
 * while refusing it would 404 an honest shopper whose cached store page (or an
 * in-flight apply) predates a tombstone, and drop the evidence if ingest later
 * revives the row. Only an id that is not a catalog row at all is refused.
 *
 * Timestamps are UTC wall-clock (`NOW() AT TIME ZONE 'UTC'`) because the
 * columns are `timestamp(3)` without a zone that Prisma always writes in UTC;
 * bare NOW() would shift them on a non-UTC session. `updated_at` is bumped by
 * hand: `@updatedAt` is Prisma-client behaviour and raw SQL bypasses it.
 */
async function writeCouponSignal(
    client: CouponSignalSqlClient,
    couponId: string,
    statement: {
        insertColumns: Prisma.Sql
        selectList: Prisma.Sql
        onConflictSet: Prisma.Sql
    },
    queryLabel: string,
): Promise<{ failWeight: number } | null> {
    const rows = parseCouponRows(
        CouponSignalWriteRowSchema,
        await client.$queryRaw(Prisma.sql`
            INSERT INTO coupon_signals (${statement.insertColumns})
            SELECT ${statement.selectList}
            WHERE EXISTS (SELECT 1 FROM coupons WHERE id = ${couponId}::text)
            ON CONFLICT (coupon_id) DO UPDATE SET ${statement.onConflictSet}
            RETURNING fail_weight AS "failWeight"
        `),
        queryLabel,
    )
    return rows[0] ?? null
}

/**
 * couponSignals.recordWorked's aggregate write: stamp `last_worked_at` (this
 * writer owns that field only). Returns the row's `fail_weight` after the
 * write, or null when `couponId` is not a catalog row (nothing was written).
 *
 * `stamp: false` is the existence gate WITHOUT the stamp: a LOW-TRUST reporter's
 * "worked" must never move `last_worked_at` (Verified, "Codes that just
 * worked"; couponSignals.ts recordWorked decides who is low-trust). The
 * statement still returns the catalog check and the row's fail_weight; a new
 * signal row is created with a NULL last_worked_at and an existing one is left
 * exactly as it was.
 */
export async function writeWorkedSignal(
    couponId: string,
    client: CouponSignalSqlClient = prisma,
    options: { stamp: boolean } = { stamp: true },
): Promise<{ failWeight: number } | null> {
    if (!options.stamp) {
        return writeCouponSignal(
            client,
            couponId,
            {
                insertColumns: Prisma.sql`coupon_id, created_at, updated_at`,
                selectList: Prisma.sql`${couponId}::text, ${SIGNAL_NOW_UTC}, ${SIGNAL_NOW_UTC}`,
                // A no-op update, not DO NOTHING: only DO UPDATE RETURNS the
                // existing row's fail_weight, which the caller reads.
                onConflictSet: Prisma.sql`updated_at = coupon_signals.updated_at`,
            },
            'coupon-signal.write-worked-unstamped',
        )
    }
    return writeCouponSignal(
        client,
        couponId,
        {
            insertColumns: Prisma.sql`coupon_id, last_worked_at, created_at, updated_at`,
            selectList: Prisma.sql`${couponId}::text, ${SIGNAL_NOW_UTC}, ${SIGNAL_NOW_UTC}, ${SIGNAL_NOW_UTC}`,
            onConflictSet: Prisma.sql`last_worked_at = EXCLUDED.last_worked_at, updated_at = EXCLUDED.updated_at`,
        },
        'coupon-signal.write-worked',
    )
}

/**
 * couponSignals.recordFailed's aggregate write: raw `fail_count`,
 * `last_failed_at` and the bounded `last_fail_reason` (the caller recomputes
 * fail_weight from the reporter rows afterwards). Returns the row's
 * `fail_weight` after the write, or null when `couponId` is not a catalog row
 * (nothing was written).
 */
export async function writeFailedSignal(
    couponId: string,
    reason: string | null,
    client: CouponSignalSqlClient = prisma,
): Promise<{ failWeight: number } | null> {
    return writeCouponSignal(
        client,
        couponId,
        {
            insertColumns: Prisma.sql`coupon_id, fail_count, last_failed_at, last_fail_reason, created_at, updated_at`,
            selectList: Prisma.sql`${couponId}::text, 1, ${SIGNAL_NOW_UTC}, ${reason}::text, ${SIGNAL_NOW_UTC}, ${SIGNAL_NOW_UTC}`,
            onConflictSet: Prisma.sql`fail_count = coupon_signals.fail_count + 1, last_failed_at = EXCLUDED.last_failed_at, last_fail_reason = EXCLUDED.last_fail_reason, updated_at = EXCLUDED.updated_at`,
        },
        'coupon-signal.write-failed',
    )
}

/**
 * The catalog code of coupon `couponId`, or null when it is not a catalog row.
 * Read by couponSignals.redactedStoreReason so a store's failure text can keep
 * the code being reported while every other code-shaped token is redacted.
 * Status-agnostic, like the signal writers.
 */
export async function readCatalogCode(
    couponId: string,
    client: CouponSignalSqlClient = prisma,
): Promise<string | null> {
    const rows = parseCouponRows(
        CatalogCodeRowSchema,
        await client.$queryRaw(Prisma.sql`
            SELECT code FROM coupons WHERE id = ${couponId}::text
        `),
        'coupon-signal.read-catalog-code',
    )
    return rows[0]?.code ?? null
}

/**
 * couponSignals.recordUsage's write: bump `work_count` (this writer owns that
 * counter only; no timestamp, a use is not a "worked at" stamp). Returns the
 * row's `fail_weight` after the write, or null when `couponId` is not a
 * catalog row (nothing was written).
 */
export async function writeUsageSignal(
    couponId: string,
    client: CouponSignalSqlClient = prisma,
): Promise<{ failWeight: number } | null> {
    return writeCouponSignal(
        client,
        couponId,
        {
            insertColumns: Prisma.sql`coupon_id, work_count, created_at, updated_at`,
            selectList: Prisma.sql`${couponId}::text, 1, ${SIGNAL_NOW_UTC}, ${SIGNAL_NOW_UTC}`,
            onConflictSet: Prisma.sql`work_count = coupon_signals.work_count + 1, updated_at = EXCLUDED.updated_at`,
        },
        'coupon-signal.write-usage',
    )
}

/** The window the source-request limit counts in. */
const SOURCE_REQUEST_WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * Most REQUESTED `sources` rows the anonymous "request a store" endpoint
 * accepts per rolling 24 hours, over all callers (T-6225): an unauthenticated
 * caller must not be able to grow the table without bound.
 *
 * Per DAY, never over all rows: nothing in the app or the pipeline moves a row
 * out of REQUESTED, so a limit on all of them would one day refuse everybody
 * for good.
 */
export const MAX_SOURCE_REQUESTS_PER_DAY = 500

export type RequestSourceResult =
    /** `earlierToday`: accepted requests of the last 24 h before this one. */
    | { kind: 'created'; earlierToday: number }
    | { kind: 'duplicate' }
    | { kind: 'over_daily_cap' }

/**
 * api/sources/route.ts POST — "request a store"; caller has already reduced
 * the input to a validated lowercase HOSTNAME (never the raw typed string).
 * Inserts an app `sources` row in the same REQUESTED shape the pipeline uses
 * (empty websites[]). `Source.id` has no DB default, so mint a uuid app-side
 * (mirrors the pre-W4 gen_random_uuid()::text); created_at/updated_at fill via
 * their @default(now()).
 *
 * Bounded (T-6225): a host that already has a row (any status) is a
 * `duplicate` and writes nothing; over MAX_SOURCE_REQUESTS_PER_DAY the answer
 * is `over_daily_cap`. The unique index on `source` closes the
 * check-then-insert race: a concurrent insert throws P2002, caught as
 * `duplicate`.
 */
export async function requestSource(
    host: string,
    now: Date = new Date(),
): Promise<RequestSourceResult> {
    const existing = await prisma.source.findUnique({
        where: { source: host },
        select: { id: true },
    })
    if (existing) return { kind: 'duplicate' }
    const earlierToday = await prisma.source.count({
        where: {
            status: 'REQUESTED',
            createdAt: {
                gte: new Date(now.getTime() - SOURCE_REQUEST_WINDOW_MS),
            },
        },
    })
    if (earlierToday >= MAX_SOURCE_REQUESTS_PER_DAY) {
        return { kind: 'over_daily_cap' }
    }
    try {
        await prisma.source.create({
            data: {
                id: randomUUID(),
                source: host,
                websites: [],
                status: 'REQUESTED',
            },
        })
    } catch (error) {
        if (
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002'
        ) {
            return { kind: 'duplicate' }
        }
        throw error
    }
    return { kind: 'created', earlierToday }
}

// Advisory-lock classes: the first int of pg_advisory_xact_lock(int, int).
const SHOPPER_USER_LOCK_CLASS = 7101
const SHOPPER_CODE_LOCK_CLASS = 7102

/**
 * Take the per-shopper advisory lock (the same one submitShopperCoupon holds)
 * for the rest of the caller's transaction, so two concurrent requests of one
 * account line up behind each other. checkoutWorkedStamp.ts takes it so its
 * per-account daily count and its write cannot race.
 */
export async function lockShopperUser(
    tx: Pick<Prisma.TransactionClient, '$executeRaw'>,
    userId: string,
): Promise<void> {
    await tx.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(${SHOPPER_USER_LOCK_CLASS}::int, hashtext(${userId}::text))`,
    )
}
// A clean lowercase hostname: no LIKE wildcards (% _), no spaces, no slashes.
const SHOPPER_STORE_BASE_PATTERN = /^[a-z0-9.-]+$/

/**
 * Is `base` a store Caramel actually knows? A store is known when EITHER
 *   (1) a SUPPLIER-sourced coupon exists for it (`submission_source IS NULL`),
 *       with NO visibility requirement: an all-expired store is still a real
 *       store, or
 *   (2) the supplier published a `store_configs` row for it (the apply config of
 *       a store Caramel supports, whether or not it has coupons yet).
 * `submission_source`, NOT `submitted_by_user_id`, is what marks a supplier row:
 * the FK is ON DELETE SET NULL, so a deleted shopper's rows become
 * `submitted_by_user_id IS NULL` while `submission_source` stays set, and those
 * orphans must not start counting as supplier rows. Only the shopper write path
 * sets `submission_source`; ingest never does.
 * Shopper-submitted rows deliberately prove nothing: otherwise the first shopper
 * row for `my-spam-site.xyz` would make that domain a "store" for the second,
 * and for the indexability policy (a visible coupon makes /coupons/<base>
 * indexable and sitemap-listed). resolveStoreDomain only proves the string is a
 * registrable domain; THIS is what proves it is one of ours.
 *
 * `base` is matched with the store page's own predicate (onStoreSql: exact
 * or any subdomain, compared as text) on both tables, and it must be a clean
 * lowercase hostname (throws a plain Error otherwise, like
 * submitShopperCoupon). `client` lets submitShopperCoupon run the probe inside
 * its own transaction.
 */
export async function isKnownStore(
    base: string,
    client: Pick<Prisma.TransactionClient, '$queryRaw'> = prisma,
): Promise<boolean> {
    const lowered = base.toLowerCase()
    if (!SHOPPER_STORE_BASE_PATTERN.test(lowered)) {
        throw new Error(
            `isKnownStore: invalid store base "${base.slice(0, 64)}"`,
        )
    }
    const [row] = parseCouponRows(
        KnownStoreRowSchema,
        await client.$queryRaw(Prisma.sql`
            SELECT (
                EXISTS (
                    SELECT 1 FROM coupons
                    WHERE ${onStoreSql(lowered)}
                      AND submission_source IS NULL
                )
                OR EXISTS (
                    SELECT 1 FROM store_configs
                    WHERE ${onStoreSql(lowered, Prisma.sql`store_name`)}
                )
            ) AS known
        `),
        'shopper-coupon.known-store',
    )
    if (!row) {
        throw new Error('isKnownStore: known-store query returned no row')
    }
    return row.known
}

/**
 * The store a bare NAME means: `nike` and `Best Buy` are nike.com and
 * bestbuy.com. Only a store Caramel carries counts; null for any other name.
 * Read by the store page (/coupons/nike) and the MCP tools.
 */
export async function findKnownStoreByName(
    name: string,
): Promise<string | null> {
    for (const domain of storeNameDomains(name)) {
        if (await isKnownStore(domain)) return domain
    }
    return null
}

// The hyphen-joined checkout prefixes the extension's own host match accepts
// (store-detect.js HYPHEN_CHECKOUT_PREFIXES: `secure-athleta.gap.com` serves
// `athleta.gap.com`).
const SERVED_HYPHEN_PREFIXES = ['secure', 'checkout', 'www', 'shop', 'store']
const SHOPIFY_HOST_SUFFIX = '.myshopify.com'

/**
 * Store names whose served config the extension would apply on `host`: the
 * host itself and every parent domain of 2+ labels (www./checkout.<domain>),
 * plus the domain behind a hyphen checkout prefix, each also with a `www.` in
 * front (the extension reads a `www.x.com` row as the store `x.com`).
 * Over-inclusive on purpose: a false "served" only means an auto-detected box
 * is not saved.
 */
function servedConfigCandidates(host: string): string[] {
    const labels = host.split('.')
    const out = new Set<string>()
    for (let i = 0; i <= labels.length - 2; i++) {
        out.add(labels.slice(i).join('.'))
    }
    const [first = '', ...rest] = labels
    const dash = first.indexOf('-')
    if (dash > 0 && SERVED_HYPHEN_PREFIXES.includes(first.slice(0, dash))) {
        out.add([first.slice(dash + 1), ...rest].join('.'))
    }
    for (const name of Array.from(out)) {
        if (!name.startsWith('www.')) out.add(`www.${name}`)
    }
    return Array.from(out)
}

/**
 * Does `host` have a SERVED store config: a `store_configs` row with the
 * coupon input and apply xpaths, i.e. exactly what GET
 * /api/extension/supported-stores lists (listSupportedStoreConfigs' filter)?
 * The coupon-box save (couponBoxSave.ts) never writes for such a store, so
 * the extension keeps behaving byte-for-byte on it. A `<shop>.myshopify.com` host
 * counts as served when any served store's first label is `<shop>` (the
 * extension's own Shopify-host rule). `host` must be a clean lowercase
 * hostname (throws a plain Error otherwise).
 */
export async function hasServedStoreConfig(host: string): Promise<boolean> {
    const lowered = host.toLowerCase()
    if (!SHOPPER_STORE_BASE_PATTERN.test(lowered)) {
        throw new Error(
            `hasServedStoreConfig: invalid host "${host.slice(0, 64)}"`,
        )
    }
    const shop = lowered.endsWith(SHOPIFY_HOST_SUFFIX)
        ? lowered.slice(0, -SHOPIFY_HOST_SUFFIX.length)
        : ''
    const shopLabel = shop && !shop.includes('.') ? shop : null
    const [row] = parseCouponRows(
        ServedStoreConfigRowSchema,
        await prisma.$queryRaw(Prisma.sql`
            SELECT EXISTS (
                SELECT 1 FROM store_configs
                WHERE coupon_input_xpath IS NOT NULL
                  AND apply_button_xpath IS NOT NULL
                  AND ${STORE_CONFIG_STILL_SERVED_SQL}
                  AND (
                      store_name = ANY(${servedConfigCandidates(lowered)}::text[])
                      OR split_part(store_name, '.', 1) = ${shopLabel}
                  )
            ) AS served
        `),
        'coupon-box-save.served-config',
    )
    if (!row) {
        throw new Error('hasServedStoreConfig: query returned no row')
    }
    return row.served
}

/**
 * Which of `names` are stores Caramel knows (the isKnownStore notion, but by
 * EXACT name: a supplier-sourced coupon whose `site` is the name, or a
 * `store_configs` row named it), plus, when `shopLabel` is set, every known
 * store whose first label is `shopLabel` (the extension's
 * `<shop>.myshopify.com` rule). The coupon-box save (couponBoxSave.ts) picks
 * the store an auto-detected box belongs to from these. Every name must be a
 * clean lowercase hostname (throws a plain Error otherwise). The shop-label
 * match reads every catalog row, so it is only asked for a myshopify host.
 */
export async function findCatalogStoreNames(
    names: readonly string[],
    shopLabel: string | null,
): Promise<string[]> {
    for (const name of [...names, ...(shopLabel ? [shopLabel] : [])]) {
        if (!SHOPPER_STORE_BASE_PATTERN.test(name)) {
            throw new Error(
                `findCatalogStoreNames: invalid store name "${name.slice(0, 64)}"`,
            )
        }
    }
    if (names.length === 0 && !shopLabel) return []
    const byName =
        names.length === 0
            ? Prisma.empty
            : Prisma.sql`
                SELECT n.name
                FROM (VALUES ${Prisma.join(names.map(name => Prisma.sql`(${name})`))}) AS n(name)
                WHERE EXISTS (
                        SELECT 1 FROM coupons
                        WHERE site = n.name AND submission_source IS NULL
                    )
                   OR EXISTS (
                        SELECT 1 FROM store_configs WHERE store_name = n.name
                    )
            `
    const byShopLabel = shopLabel
        ? Prisma.sql`
            SELECT site AS name FROM coupons
            WHERE split_part(site, '.', 1) = ${shopLabel}
              AND submission_source IS NULL
            UNION
            SELECT store_name AS name FROM store_configs
            WHERE split_part(store_name, '.', 1) = ${shopLabel}
        `
        : Prisma.empty
    const union =
        names.length > 0 && shopLabel ? Prisma.sql`UNION` : Prisma.empty
    const rows = parseCouponRows(
        CatalogStoreNameRowSchema,
        await prisma.$queryRaw(Prisma.sql`
            ${byName}
            ${union}
            ${byShopLabel}
        `),
        'coupon-box-save.catalog-store-names',
    )
    return Array.from(new Set(rows.map(row => row.name)))
}

/**
 * api/account/export GET — the codes this shopper submitted
 * (submitShopperCoupon), newest first, for "Download your data" (T-12391).
 * Read-only.
 *
 * EVERY status, deliberately without visibleCouponsWhere(): the export answers
 * "what did I give you", so a code since marked invalid or expired is still the
 * shopper's and is still listed, with its current status. Scoped by
 * `submitted_by_user_id = userId` alone, which the (submitted_by_user_id,
 * created_at) index answers; supplier rows carry NULL there and never match.
 * No `id` is selected: the export never hands out catalog keys.
 */
export async function listCodesSubmittedByUser(
    userId: string,
): Promise<SubmittedCodeRow[]> {
    const rawRows = await prisma.$queryRaw(Prisma.sql`
        SELECT site, code, status, expired,
               submission_source AS "submissionSource",
               created_at AS "submittedAt"
        FROM coupons
        WHERE submitted_by_user_id = ${userId}
        ORDER BY created_at DESC, id DESC
    `)
    return parseCouponRows(
        SubmittedCodeRowSchema,
        rawRows,
        'account.submitted-codes',
    )
}

/**
 * api/account/overview GET — how many catalog codes still carry this shopper's
 * account (submitShopperCoupon), so the danger zone knows "Delete my data" has
 * something to do and can say what (T-12392). Read-only, and the SAME predicate
 * unlinkCodesSubmittedByUser writes with, so the button and the route cannot
 * disagree. Every status: an expired code still names the shopper.
 */
export async function countCodesSubmittedByUser(
    userId: string,
): Promise<number> {
    const [row] = parseCouponRows(
        TotalCountRowSchema,
        await prisma.$queryRaw(Prisma.sql`
            SELECT COUNT(*)::int AS total
            FROM coupons
            WHERE submitted_by_user_id = ${userId}
        `),
        'account.submitted-codes-count',
    )
    return row?.total ?? 0
}

/**
 * api/account/data/delete POST — "Delete my data" takes the shopper off the
 * codes they submitted (submitShopperCoupon). Owner-directed 2026-11-03
 * (T-12392): the codes stay in the catalog for everyone, only the link to the
 * person goes. It is the same state deleting the ACCOUNT already leaves them in
 * (the foreign key is ON DELETE SET NULL): `submission_source` stays set, so
 * the row still reads as shopper-submitted, never as a supplier row.
 *
 * A sanctioned catalog write (CLAUDE.md, Hard boundaries), and the narrowest
 * one: one column, only on the caller's own rows, only ever to NULL. Returned
 * UNAWAITED so the route runs it inside its one transaction with the other
 * deletes; awaited on its own, a failure after them would tell the shopper
 * nothing was removed while their savings were already gone.
 */
export function unlinkCodesSubmittedByUser(
    userId: string,
): Prisma.PrismaPromise<number> {
    return prisma.$executeRaw(Prisma.sql`
        UPDATE coupons
        SET submitted_by_user_id = NULL
        WHERE submitted_by_user_id = ${userId}
    `)
}

export type SubmitShopperCouponArgs = {
    /** Already-resolved store domain (resolveStoreDomain); lowercased here. */
    base: string
    /** Already-validated code (normalizeShopperCode), stored as typed. */
    code: string
    source: ShopperSubmissionSource
    /** The signed-in shopper's `users.id`. */
    userId: string
}

export type SubmitShopperCouponResult = {
    /** The new row's id, or the existing row's id when the code was already listed. */
    couponId: string
    /** false = the code was already listed for this store; nothing was written. */
    created: boolean
    /**
     * true when the returned row was submitted by this same user (a new row, or
     * their own earlier submission); false when somebody else listed it, which
     * includes every supplier row. The checkout worked-stamp policy
     * (checkoutWorkedStamp.ts) reads it: a shopper may vouch for their own code
     * freely, but vouching for a code another party listed needs reputation.
     */
    submittedByUser: boolean
}

/**
 * THIRD sanctioned app write (owner-directed 2026-10-02): shopper-submitted
 * codes. Ids come from the reserved shopper sequence, which ingest refuses, so a
 * supplier push can never overwrite these rows.
 *
 * One transaction: (1) two advisory locks, ALWAYS taken in this order: the
 * shopper's (so their daily-cap count + insert serialise and concurrent
 * different-code submits cannot overshoot the cap), then store + lowercase code
 * (so two concurrent submits of one code serialise and the second sees the
 * first's row instead of inserting a duplicate); (1b) the known-store gate
 * (isKnownStore; an unknown store throws UnknownStoreError); (2) the dedupe, using the
 * store page's own visibility rule (visibleCouponsWhere) and site predicate, so
 * a code only counts as "already listed" if the store page would actually show
 * it (a known-dead invalid/expired row does not: the shopper gets a fresh row
 * they can see); (3) the shopper's rolling-24h new-row count against
 * SHOPPER_DAILY_SUBMISSION_CAP; (4) the INSERT.
 *
 * Validates its own inputs (a repo write must not trust its caller): the code
 * must pass normalizeShopperCode and the base must be a clean lowercase
 * hostname with no LIKE wildcards; either failure throws a plain Error.
 *
 * Dedupe runs BEFORE the cap on purpose: re-submitting a code that is already
 * listed (the supplier's, or another shopper's) is a free hit, not a new
 * submission, so it never burns the allowance and never trips the limit. The
 * caller treats `created: false` as success (a checkout capture still records
 * "worked" on the existing row).
 *
 * The row is `pending` (renders "Unverified"; a checkout capture's separate
 * recordWorked is what promotes it to "Just worked"), with an EMPTY title:
 * shopperCouponTitle derives "<site> promo code CODE" at read time, so the
 * wording can change without a data migration. Timestamps are UTC wall-clock
 * (`NOW() AT TIME ZONE 'UTC'`) because created_at/updated_at are `timestamp(3)`
 * without a zone that Prisma always writes in UTC; bare NOW() would shift them
 * on a non-UTC session and skew the 24h window.
 *
 * Throws ShopperSubmissionLimitError at the cap. Every other failure
 * propagates as thrown; nothing is swallowed.
 */
export async function submitShopperCoupon(
    args: SubmitShopperCouponArgs,
): Promise<SubmitShopperCouponResult> {
    const { source, userId } = args
    const code = normalizeShopperCode(args.code)
    if (code === null) {
        throw new Error('submitShopperCoupon: invalid shopper code')
    }
    const base = args.base.toLowerCase()
    // The base is bound into a LIKE pattern ('%.' + base), so '%' and '_' (and
    // anything else outside a hostname) must never reach it.
    if (!SHOPPER_STORE_BASE_PATTERN.test(base)) {
        throw new Error(
            // Untrusted input: bounded so a hostile base cannot bloat the
            // error message (and the Sentry event that carries it).
            `submitShopperCoupon: invalid store base "${args.base.slice(0, 64)}"`,
        )
    }

    return prisma.$transaction(async tx => {
        // Two-int advisory locks: the first int is a fixed class so these keys
        // cannot collide with any other advisory-lock user in this database.
        // Order matters (user, then code) and must never be reversed.
        await lockShopperUser(tx, userId)
        await tx.$executeRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(${SHOPPER_CODE_LOCK_CLASS}::int, hashtext(${`${base}:${code.toLowerCase()}`}::text))`,
        )

        // Known-store gate, before the dedupe and the cap: an unknown domain
        // must neither match anything nor spend allowance.
        if (!(await isKnownStore(base, tx))) throw new UnknownStoreError()

        const existing = parseCouponRows(
            ShopperDedupeRowSchema,
            await tx.$queryRaw(Prisma.sql`
                SELECT id, submitted_by_user_id AS "submittedByUserId" FROM coupons
                WHERE lower(code) = lower(${code})
                  AND ${onStoreSql(base)}
                  AND ${visibleCouponsWhere()}
                ORDER BY created_at, id
                LIMIT 1
            `),
            'shopper-coupon.dedupe',
        )
        if (existing[0]) {
            return {
                couponId: existing[0].id,
                created: false,
                submittedByUser: existing[0].submittedByUserId === userId,
            }
        }

        const [recent] = parseCouponRows(
            TotalCountRowSchema,
            await tx.$queryRaw(Prisma.sql`
                SELECT COUNT(*)::int AS total FROM coupons
                WHERE submitted_by_user_id = ${userId}
                  AND created_at > (NOW() AT TIME ZONE 'UTC') - INTERVAL '24 hours'
            `),
            'shopper-coupon.daily-count',
        )
        if (!recent) {
            throw new Error(
                'submitShopperCoupon: daily-count query returned no row',
            )
        }
        if (recent.total >= SHOPPER_DAILY_SUBMISSION_CAP) {
            throw new ShopperSubmissionLimitError()
        }

        const inserted = parseCouponRows(
            CouponIdRowSchema,
            await tx.$queryRaw(Prisma.sql`
                INSERT INTO coupons (
                    id, code, site, title, description, status, expired,
                    created_at, updated_at,
                    submitted_by_user_id, submission_source
                ) VALUES (
                    nextval('shopper_coupon_id_seq')::text, ${code}, ${base},
                    ${''}, ${SHOPPER_COUPON_DESCRIPTION}, 'pending', FALSE,
                    (NOW() AT TIME ZONE 'UTC'), (NOW() AT TIME ZONE 'UTC'),
                    ${userId}, ${source}
                )
                RETURNING id
            `),
            'shopper-coupon.insert',
        )
        const row = inserted[0]
        if (!row) {
            throw new Error(
                `submitShopperCoupon: INSERT returned no row for store "${base}"`,
            )
        }
        return { couponId: row.id, created: true, submittedByUser: true }
    })
}
