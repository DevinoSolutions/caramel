// lib/coupons.ts
//
// SINGLE source of truth for the coupon status vocabulary (F-006). Pure —
// no server imports — so it's importable by the 'use client' coupon-card.tsx
// component AND by the extension codegen script
// (scripts/generate-coupon-constants.ts), neither of which can pull in a
// server-only DB client (@/lib/prisma). couponsRepo.ts's SQL fragments
// import VISIBLE_COUPON_STATUSES from here, not the other way around — no
// cycle.
//
// Before this module existed, "which statuses are visible" was hand-copied
// across 6 SQL call sites and had already drifted into 3 different
// definitions (coupons/route.ts's 7-status list, filters/route.ts's
// 'valid'-only list, stats/route.ts's 'valid'-only-without-expired-filter —
// see coupons-visibility.test.ts's pre-F-006 pins for the verbatim drift).
// The status->label/tier map was independently re-declared in the app
// (coupon-card.tsx's STATUS_BADGE) and the extension (popup.js's BADGE +
// shared-utils.js's RESTRICTED_STATUSES). STATUS_TABLE below is now the only
// place a coupon status is defined; every one of those sites derives from
// it instead.
const STATUS_TABLE = [
    {
        status: 'valid',
        label: '✓ Verified',
        tier: 'green',
        // Machine-verified by the Python verification service.
        visible: true,
        restricted: false,
    },
    {
        status: 'valid_with_warning',
        label: 'Verified · may vary',
        tier: 'amber',
        visible: true,
        restricted: true,
    },
    {
        status: 'product_restriction',
        label: 'Restrictions apply',
        tier: 'amber',
        visible: true,
        restricted: true,
    },
    {
        status: 'category_restricted',
        label: 'Category-limited',
        tier: 'amber',
        visible: true,
        restricted: true,
    },
    {
        status: 'seller_specific',
        label: 'Seller-specific',
        tier: 'amber',
        visible: true,
        restricted: true,
    },
    {
        status: 'pending',
        label: 'Unverified',
        tier: 'grey',
        // The bulk of the catalog: scraped, not yet run through
        // verification. Still shown with a neutral badge.
        visible: true,
        restricted: false,
    },
    {
        status: 'retry',
        label: 'Unverified',
        tier: 'grey',
        // Mid-verification in the DB (a prior attempt failed transiently) —
        // but presented as plain "Unverified", the same badge as `pending`.
        // The old "Checking…" label promised live activity, and while the
        // verification pipeline is paused (post-cutover hold, 2026-08-10)
        // rows sat on that promise for days. "Unverified" is true in both
        // worlds: pipeline running or not, the code has no proof yet.
        visible: true,
        restricted: false,
    },
    // The verification pipeline's INCONCLUSIVE outcomes (owner decision
    // 2026-12-14, seo-aeo/caramel-flow): the code was tried and the run proved
    // nothing either way, so to a shopper it is exactly as unproven as a
    // `pending` one. Before this they were missing from the table, so every
    // listing hid them (~32k codes on prod, 2026-12-14: udemy.com showed 2 of
    // 118, macys.com 17 of 132). They render the same grey "Unverified" badge,
    // rank with pending/retry below proven and restricted codes, and are never
    // counted as verified (PROVEN_COUPON_STATUSES stays 'valid' only). The
    // producer spells them in caramel-coupons verification/db/
    // status_vocabulary.py; tests/unit/coupon-status-pipeline-contract.test.ts
    // pins that whole vocabulary so a new pipeline status cannot vanish again.
    {
        // A verifier holds the code this minute (transient claim state).
        status: 'running',
        label: 'Unverified',
        tier: 'grey',
        visible: true,
        restricted: false,
    },
    {
        // The store answered, but not in a way the verifier could read.
        status: 'unknown',
        label: 'Unverified',
        tier: 'grey',
        visible: true,
        restricted: false,
    },
    {
        // Our own verification run failed (errors/timeouts), not the code.
        status: 'failed',
        label: 'Unverified',
        tier: 'grey',
        visible: true,
        restricted: false,
    },
    {
        // The store needs a signed-in account before it takes a code.
        status: 'auth_required',
        label: 'Unverified',
        tier: 'grey',
        visible: true,
        restricted: false,
    },
    {
        // The store needs a saved session the verifier did not have.
        status: 'session_required',
        label: 'Unverified',
        tier: 'grey',
        visible: true,
        restricted: false,
    },
    {
        // The verifier's seeded cart was below the code's minimum spend, so
        // the code was neither accepted nor refused on its own terms. The one
        // exception is a row whose minimum was PROVEN (minimumSpendText below):
        // it counts as proven and its badge names the minimum.
        status: 'minimum_order_not_met',
        label: 'Unverified',
        tier: 'grey',
        visible: true,
        restricted: false,
    },
    {
        status: 'invalid',
        label: 'Not valid',
        tier: 'red',
        // Known-dead — never surfaced in a listing.
        visible: false,
        restricted: false,
    },
    {
        status: 'expired',
        label: 'Expired',
        tier: 'red',
        visible: false,
        restricted: false,
    },
] as const

/** The 4 presentation tiers a status can render as. Tier->color (Tailwind classes app-side, hex popup-side) stays local to each platform — genuinely platform-specific and, being only 4 values, cannot drift on the status axis the way the status vocabulary itself did. */
export type CouponStatusTier = (typeof STATUS_TABLE)[number]['tier']

export type CouponStatus = (typeof STATUS_TABLE)[number]['status']

/** All 15 statuses (the pipeline's whole storable vocabulary), table order. */
export const COUPON_STATUSES: readonly CouponStatus[] = STATUS_TABLE.map(
    s => s.status,
)

/**
 * The 13 statuses a listing should ever surface: verified, restriction-
 * tagged, not-yet-verified AND inconclusively-verified coupons. Excludes
 * 'invalid'/'expired' so known-dead codes are never shown. Drives every coupons-DB read query's
 * WHERE clause via couponsDb.ts's visibleCouponsWhere().
 */
export const VISIBLE_COUPON_STATUSES: readonly CouponStatus[] =
    STATUS_TABLE.filter(s => s.visible).map(s => s.status)

/**
 * The 4 statuses that carry a restriction the user might trip over (e.g.
 * "this code only applies to a specific category"). Drives the extension's
 * cart-classification trigger and restriction warning banner.
 */
export const RESTRICTED_COUPON_STATUSES: readonly CouponStatus[] =
    STATUS_TABLE.filter(s => s.restricted).map(s => s.status)

/**
 * The statuses the verification service PROVED working on the store (the
 * green tier: 'valid'). A store's list ranks these first, then the restricted
 * ones, then the unverified rest (couponsRepo.ts storeRankingOrderSql): the
 * extension tries the top of page 1, so a proven code ranked below unverified
 * ones is a code no shopper's auto-apply ever reaches.
 */
export const PROVEN_COUPON_STATUSES: readonly CouponStatus[] =
    STATUS_TABLE.filter(s => s.tier === 'green').map(s => s.status)

/** The status of a code that works only from a minimum spend. Proven only when the row also carries that minimum. */
export const MINIMUM_SPEND_STATUS: CouponStatus = 'minimum_order_not_met'

/**
 * What a real try of a code in the shop can end with
 * (coupons.last_real_try_result, T-28514): the shop took the code, or the shop
 * itself said no (invalid, expired, already used). A check that proved nothing
 * has no result here. The pipeline sends exactly these words.
 */
export const REAL_TRY_RESULTS = ['works', 'refused'] as const

/** The coupon fields a proven minimum spend is read from (null on every other coupon). */
export type ProvenMinimumSpend = {
    minimumOrder?: number | null
    minimumOrderCurrency?: string | null
}

/**
 * "£30" for a coupon PROVEN to work from a minimum spend, else null. The reads
 * (couponsRepo.ts minimumSpendColumnsSql) hand the two fields over only for
 * such a coupon, so a non-null answer IS the proof. Wherever this is non-null,
 * the coupon may be called verified only together with it.
 */
export function minimumSpendText(row: ProvenMinimumSpend): string | null {
    if (!row.minimumOrder || !row.minimumOrderCurrency) return null
    // A fixed locale: the server HTML and the browser must format it the same.
    return new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: row.minimumOrderCurrency,
        minimumFractionDigits: Number.isInteger(row.minimumOrder) ? 0 : 2,
    }).format(row.minimumOrder)
}

const VISIBLE_SET: ReadonlySet<string> = new Set(VISIBLE_COUPON_STATUSES)
const RESTRICTED_SET: ReadonlySet<string> = new Set(RESTRICTED_COUPON_STATUSES)

/** Type-guards an arbitrary (e.g. DB-sourced) status string against the visible set. */
export function isVisibleStatus(status: string): status is CouponStatus {
    return VISIBLE_SET.has(status)
}

/** Type-guards an arbitrary (e.g. DB-sourced) status string against the restricted set. */
export function isRestrictedStatus(status: string): status is CouponStatus {
    return RESTRICTED_SET.has(status)
}

/**
 * label + tier per status — the shared half of the app's coupon-card badge
 * and the extension's popup badge. Both platforms still keep their own
 * tier->color map (Tailwind vs. hex) locally; only the label/tier pairing
 * (the part that actually drifted) lives here.
 */
export const STATUS_META: Readonly<
    Record<CouponStatus, { label: string; tier: CouponStatusTier }>
> = STATUS_TABLE.reduce(
    (acc, s) => {
        acc[s.status] = { label: s.label, tier: s.tier }
        return acc
    },
    {} as Record<CouponStatus, { label: string; tier: CouponStatusTier }>,
)

/**
 * From this percentage on, a catalog figure is not stated anywhere. Live
 * catalog, 2027-01-01: of 1,275 proven codes that promise 90 % or more and
 * whose basket was read when the store accepted them, none took off anything
 * near it (the middle one: 15 %). Below 30 % the promise is mostly right.
 */
export const IMPLAUSIBLE_PERCENT_OFF = 90

/** "99% off", "save up to 95 %": words that promise IMPLAUSIBLE_PERCENT_OFF or more. */
const IMPLAUSIBLE_PERCENT_WORDS =
    /(?<![\d.,])(?:9\d|\d{3,})(?:[.,]\d+)?\s?%\s*(?:off|discount|savings?)\b|\bsave\s+(?:up\s+to\s+)?(?:9\d|\d{3,})(?:[.,]\d+)?\s?%/i

export function promisesImplausiblePercent(text: string): boolean {
    return IMPLAUSIBLE_PERCENT_WORDS.test(text)
}

/** The row's amount, or null where it is a percentage no store was seen to give. */
export function statedDiscountAmount(row: {
    discount_type: string | null
    discount_amount: number | null
}): number | null {
    return row.discount_type?.toUpperCase() === 'PERCENTAGE' &&
        row.discount_amount !== null &&
        row.discount_amount >= IMPLAUSIBLE_PERCENT_OFF
        ? null
        : row.discount_amount
}

/**
 * The discount badge text a coupon card shows: "15%" for a PERCENTAGE amount,
 * "$20" for any other type with an amount, and null when the catalog has no
 * amount — the caller then renders a number-free "DEAL", and must NEVER invent
 * a figure (a fabricated "20% off" is a false public claim). The read boundary
 * upper-cases discount_type, so the comparison is exact.
 */
export function discountBadgeText(
    discountType: string | null | undefined,
    discountAmount: number | null | undefined,
): string | null {
    if (!discountAmount) return null
    return discountType === 'PERCENTAGE'
        ? `${discountAmount}%`
        : `$${discountAmount}`
}

// ---------------------------------------------------------------------------
// Proven-by-use trust (the "just worked" rule, 2026-09-30).
//
// The extension reports every successful checkout apply to
// POST /api/coupons/[id]/report, which stamps the app-owned
// `coupon_signals.last_worked_at` (couponSignals.recordWorked). A code a real
// shopper applied successfully in the last day has stronger proof than the
// verification pipeline's "not checked yet" — so an UNVERIFIED (grey-tier)
// code with such a signal is DISPLAYED as Verified. This is a read-time
// derivation only: nothing writes the catalog's `status`, and the next
// catalog push from the pipeline stays authoritative for it.
//
// Scope of the upgrade, deliberately narrow:
//   * grey (pending/retry/the inconclusive ones) or no status → Verified (the contradiction users
//     saw: a green "worked 0h ago" line next to an "Unverified" badge).
//   * amber (restriction-tagged) stays amber — a restricted code that worked
//     for one cart can still fail on yours, and the amber label is the useful
//     warning ("Restrictions apply"), not a lack of proof.
//   * red (invalid/expired) stays red — never surfaced in a listing anyway,
//     and a conflicting report there is a question for the pipeline.
//
// The window + predicate below are the ONLY definition: the extension popup
// reads WORKED_VERIFIED_WINDOW_MS + WORKED_AT_CLOCK_SKEW_TOLERANCE_MS from
// coupon-constants.generated.js. (The landing page's "Codes that just worked"
// read is NOT windowed since 2026-10-02: it lists the newest worked codes
// however old, and only the tile's badge applies this window.)

/** How recent a successful apply must be to count as proof (hours). */
export const WORKED_VERIFIED_WINDOW_HOURS = 24

/** WORKED_VERIFIED_WINDOW_HOURS in milliseconds. */
export const WORKED_VERIFIED_WINDOW_MS =
    WORKED_VERIFIED_WINDOW_HOURS * 60 * 60 * 1000

/**
 * `last_worked_at` is stamped by the SERVER clock but compared against
 * whatever clock renders it (a shopper's browser may run minutes behind).
 * A timestamp up to this far in the future is treated as "just now" rather
 * than as a bogus future value — otherwise a slow client clock would hide
 * exactly the freshest signals.
 */
export const WORKED_AT_CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000

/**
 * Milliseconds since `lastWorkedAt` (clamped to 0 within the clock-skew
 * tolerance), or null when there is no usable signal: absent, unparseable, or
 * further in the future than the tolerance allows.
 */
export function workedAgeMs(
    lastWorkedAt: string | Date | null | undefined,
    now: number = Date.now(),
): number | null {
    if (!lastWorkedAt) return null
    const then =
        typeof lastWorkedAt === 'string'
            ? Date.parse(lastWorkedAt)
            : lastWorkedAt.getTime()
    if (Number.isNaN(then)) return null
    const age = now - then
    if (age < -WORKED_AT_CLOCK_SKEW_TOLERANCE_MS) return null
    return Math.max(0, age)
}

/** True when a shopper's successful apply was reported within WORKED_VERIFIED_WINDOW_MS. */
export function isRecentlyWorked(
    lastWorkedAt: string | Date | null | undefined,
    now: number = Date.now(),
): boolean {
    const age = workedAgeMs(lastWorkedAt, now)
    return age !== null && age <= WORKED_VERIFIED_WINDOW_MS
}

/** The badge a coupon card renders, plus WHY it is green when that is proof-by-use. */
export type CouponBadge = {
    label: string
    tier: CouponStatusTier
    /** True when the badge is Verified because of a recent successful apply, not the catalog status. */
    provenByRecentWork: boolean
}

/**
 * The status badge to DISPLAY for a coupon: the catalog status's STATUS_META
 * entry, upgraded to the Verified badge when the code is unverified (grey) or
 * status-less AND isRecentlyWorked(). Null when there is nothing to show (no
 * status, no recent proof — or a status outside this vocabulary). See the
 * block comment above for why amber and red are never upgraded.
 *
 * `minimumSpend` (minimumSpendText) is the minimum a code was proven with: its
 * badge is Verified WITH that minimum, and a recent success never drops it.
 */
export function couponBadge(
    status: string | null | undefined,
    lastWorkedAt: string | Date | null | undefined,
    now: number = Date.now(),
    minimumSpend: string | null = null,
): CouponBadge | null {
    if (minimumSpend) {
        return {
            label: `${STATUS_META.valid.label} from ${minimumSpend}`,
            tier: STATUS_META.valid.tier,
            provenByRecentWork: false,
        }
    }
    const catalogMeta =
        status && Object.prototype.hasOwnProperty.call(STATUS_META, status)
            ? STATUS_META[status as CouponStatus]
            : null
    const upgradable = catalogMeta === null || catalogMeta.tier === 'grey'
    if (upgradable && isRecentlyWorked(lastWorkedAt, now)) {
        return { ...STATUS_META.valid, provenByRecentWork: true }
    }
    return catalogMeta ? { ...catalogMeta, provenByRecentWork: false } : null
}

// ---------------------------------------------------------------------------
// Recently-failing codes: SINK, never hide.
//
// The extension reports every auto-apply outcome (POST /api/coupons/[id]/report
// → coupon_signals). A code that keeps failing is moved BELOW the codes that
// are not, on store pages and in the store-scoped /api/coupons list the popup
// reads. It stays listed: these are shopper/extension reports, not verification,
// and anonymous reports are cheap to forge, so they may reorder but never remove
// a code or change its status. A single later success resets it (the failure is
// no longer newer than the last success). The window and the minimum count are
// the ONLY definition; couponsRepo.failingSinkSql() composes the same numbers
// into the ORDER BY, so SQL ordering and the card's hint cannot disagree.
//
// A code that KEEPS failing (keepsFailing, below) is collapsed by the store page
// and the popup into a "reported not working" group at the end of the list. That
// is still presentation only: the code is in the response and in the HTML, and
// one later success un-collapses it.

/**
 * Failure QUORUM needed before a code sinks, in reporter weight (not raw
 * reports): the sum of the weights of the DISTINCT reporters whose failure is
 * newer than the last success (couponSignals.ts recordFailed keeps it in
 * coupon_signals.fail_weight). An anonymous network (or a young account) weighs
 * 1, an established signed-in account 2 (couponSignals.ts REPORTER_WEIGHT), and
 * the weight-1 reporters together stop at MAX_LOW_TRUST_FAIL_WEIGHT (1), so it
 * takes 2 established accounts. Anonymous networks, young accounts and one
 * aged account plus any number of them can never sink a code. One failed attempt is
 * noise (a flaky checkout, a minimum-spend miss), and three forged anonymous
 * reports (the old threshold was 2 raw reports) must not be enough.
 */
export const FAILING_MIN_FAIL_WEIGHT = 4

/**
 * Most failure weight the LOW-TRUST reporters of one coupon can add together:
 * anonymous networks and accounts younger than COUPON_TRUST_MIN_ACCOUNT_AGE_DAYS
 * (accountReputation.ts), each weighing 1. It is 1 on purpose: one established
 * account (weight 2, couponSignals.ts REPORTER_WEIGHT) plus this pool must stay
 * BELOW FAILING_MIN_FAIL_WEIGHT, so sinking a code takes two established
 * accounts, and no number of anonymous networks or throwaway accounts, with or
 * without a single aged account, can do it. couponSignals.ts
 * recomputeFailWeight applies it; coupon-failure-quorum.test.ts pins the
 * relationship to the account weight and the sink threshold.
 */
export const MAX_LOW_TRUST_FAIL_WEIGHT = 1

/** A failure older than this no longer counts: codes get fixed and stores change. */
export const FAILING_WINDOW_DAYS = 30

/** FAILING_WINDOW_DAYS in milliseconds. */
export const FAILING_WINDOW_MS = FAILING_WINDOW_DAYS * 24 * 60 * 60 * 1000

/**
 * How long every coupon site must have stopped listing an UNVERIFIED code
 * (coupons.source_dropped_at) before it counts as dropped at the source
 * (couponsRepo.ts sourceDroppedSql). A dropped code orders after the codes a
 * site still lists, inside the unverified tier; the extension's store listing
 * leaves it out only when shoppers also refused it (REFUSED_MIN_FAIL_WEIGHT).
 * Neither half alone hides a code: the drop date is the pipeline's own scrape
 * record, which no shopper report can forge, and a refusal alone stays a
 * reorder. A site listing the code again clears the date, and it is back.
 */
export const SOURCE_DROPPED_MIN_DAYS = 30

/** The coupon_signals fields isRecentlyFailing reads (attachSignals' output shape). */
export type FailureSignal = {
    failWeight?: number | null
    lastFailedAt?: string | Date | null
    lastWorkedAt?: string | Date | null
}

/**
 * True when shoppers/the extension have reported this code failing and
 * recently: a failure quorum of at least FAILING_MIN_FAIL_WEIGHT and the latest
 * failure within FAILING_WINDOW_MS. Successes are NOT compared here: a success
 * clears failures only once a quorum of distinct reporters agree
 * (couponSignals.ts CLEARING_WORKED_WEIGHT), and that is already folded into
 * failWeight when the success is reported, so one forged "worked" cannot reset a
 * code from the client side either. Pure: absent or unparseable timestamps mean
 * "no signal", never "failing".
 */
export function isRecentlyFailing(
    signal: FailureSignal,
    now: number = Date.now(),
): boolean {
    if ((signal.failWeight ?? 0) < FAILING_MIN_FAIL_WEIGHT) return false
    const failedAge = workedAgeMs(signal.lastFailedAt, now)
    return failedAge !== null && failedAge <= FAILING_WINDOW_MS
}

/**
 * Failure quorum at which a code orders after the unrefused codes of its OWN
 * proof tier (T-13810). Any distinct reporter whose attributable failure is
 * newer than the last worked quorum puts it there. It is a reorder inside one
 * tier, never a sink across tiers and never a removal: a refused proven code
 * still leads every unverified one. Safe from a swarm because the low-trust
 * reporters of a coupon together stop at MAX_LOW_TRUST_FAIL_WEIGHT, so no
 * number of anonymous reports moves a code further than this one step.
 * funko.com, 2026-11-03: codes the store refused (fail_weight 1-2) still led
 * the list at rating 4.2, because only FAILING_MIN_FAIL_WEIGHT moved anything.
 */
export const REFUSED_MIN_FAIL_WEIGHT = 1

/**
 * True when at least one distinct reporter's failure stands (failWeight of at
 * least REFUSED_MIN_FAIL_WEIGHT) and the latest failure is within
 * FAILING_WINDOW_MS. The same window rule as isRecentlyFailing, at the lower
 * threshold; couponsRepo.refusedInTierSql() is its SQL twin.
 */
export function isRecentlyRefused(
    signal: FailureSignal,
    now: number = Date.now(),
): boolean {
    if ((signal.failWeight ?? 0) < REFUSED_MIN_FAIL_WEIGHT) return false
    const failedAge = workedAgeMs(signal.lastFailedAt, now)
    return failedAge !== null && failedAge <= FAILING_WINDOW_MS
}

/**
 * Failure quorum needed before a code is COLLAPSED (not merely sunk): a third
 * established account on top of the two that sink it. Higher than
 * FAILING_MIN_FAIL_WEIGHT because collapsing is the stronger presentation.
 */
export const KEEPS_FAILING_MIN_FAIL_WEIGHT = 6

/**
 * True when a code is recently failing (isRecentlyFailing: window rule
 * included) AND has at least
 * KEEPS_FAILING_MIN_FAIL_WEIGHT of failure quorum. The web store page and the extension
 * popup collapse these behind a "N codes reported not working" disclosure. It
 * is a presentation flag over shopper/extension reports: it never changes a
 * catalog status, and a worked quorum clears it (failWeight is recomputed when
 * the successes are reported).
 */
export function keepsFailing(
    signal: FailureSignal,
    now: number = Date.now(),
): boolean {
    return (
        isRecentlyFailing(signal, now) &&
        (signal.failWeight ?? 0) >= KEEPS_FAILING_MIN_FAIL_WEIGHT
    )
}

/**
 * Phrases that mark a PERSONAL referral code: a code that pays out to the
 * stranger who shared it and often only works for a brand-new account, so it is
 * not a coupon for the shopper looking at the store page. Matched
 * case-insensitively against title + description by isReferralCoupon.
 *
 * Every pattern is WORD-BOUNDED on purpose. Substring matching would catch
 * "Avis Preferred members" (a loyalty tier), "Musician's Friend code" (a store
 * name), "Zazzle invitations" and "Evite" (what the store sells), none of which
 * are referral codes. Measured on prod 2026-10-17: this set matches 44 visible
 * coupons on 24 sites, and no store loses all of its codes.
 */
export const REFERRAL_COUPON_PATTERNS: readonly RegExp[] = [
    /\breferrals?\b/i,
    /\brefer[\s-]+a[\s-]+friend\b/i,
    /\bcode in the link\b/i,
    /\binvited by\b/i,
    /\binvite code\b/i,
]

/**
 * True when a coupon is a personal referral code (see
 * REFERRAL_COUPON_PATTERNS). The ingest write engine (applyCatalogRows) keeps
 * such rows out of the catalog; this is the single definition of "referral".
 */
export function isReferralCoupon(row: {
    title: string
    description: string | null
}): boolean {
    const text = `${row.title} ${row.description ?? ''}`
    return REFERRAL_COUPON_PATTERNS.some(pattern => pattern.test(text))
}
