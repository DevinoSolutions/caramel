// src/lib/catalog/applyCatalogRows.ts
//
// W3b — the shared write engine for the app-owned published catalog. ONE pure
// function of (payload) -> result, with NO HTTP concerns inside, so BOTH the
// ingest endpoint (POST /api/ingest/catalog, now) and the W4 external-catalog
// bridge (later) drive the exact same code path. A 1-row push and a 23k-row
// push take the identical path.
//
// The model is a pure DELTA UPSERT, never a snapshot/replace:
//   * Each pushed row carries its own `updated_at`. A row is applied ONLY when
//     it is at least as new as the stored row (only-if-newer) — so retries and
//     out-of-order delivery are idempotent and safe: replaying an old push, or
//     receiving pushes out of sequence, never regresses the catalog.
//   * Tombstoning (a coupon going expired / non-visible) happens PER ROW, when a
//     pushed row flips a currently-visible coupon to expired/non-visible —
//     NEVER by absence. A coupon missing from a push is simply not mentioned;
//     it is never deleted or expired for being absent. There is no batch-end
//     reconciliation and no file/snapshot semantics.
//
// The whole apply runs in ONE interactive transaction: a failure part-way
// through a multi-row push (e.g. a value that overflows a column) rolls back
// everything, so the catalog is never left half-written.
//
// Values are stored RAW, with ONE deliberate exception besides `site` below:
// personal referral codes (coupons.ts isReferralCoupon: "refer a friend",
// "code in the link", ...) benefit a stranger and often only work for new
// accounts, so the owner wants them out of the catalog (T-2956). A referral row
// whose id is not stored yet is NOT inserted (counted `skippedReferral`); one
// already stored is written with `expired = true`, so it leaves the catalog
// through the ordinary per-row tombstone path (counted in `tombstoned` and
// measured by the 20% gate like any other tombstone). Only `expired` is forced:
// status and every other column stay raw. A referral row flagged
// `new_customers_only` (pushed true, or stored true and not cleared by the push)
// is NOT removed: it is a referral code the owner kept because the new customer
// gets a discount (2026-10-19), and the site labels it "New customers only".
//
// `new_customers_only` is the one coupon column where absent means "no
// opinion": a push that omits it (or sends null) keeps the stored value, via
// COALESCE in the ON CONFLICT clause, like the selector columns below.
//
// `last_real_try_at` + `last_real_try_result` (T-28514) say when the code was
// last really tried in the shop, which is not when it was last checked: a check
// that proved nothing sends the older real try again. Absent keeps the stored
// pair too, but here null is said on purpose and clears it: the producer found
// that what it once sent was no answer of the shop. The identity guard below
// makes sure that a kept pair is never another coupon's.
//
// Identity guard: a pushed row is applied to a stored row ONLY when both are the
// same coupon (isSameCatalogCoupon: same site, same code ignoring case). The
// catalog's ids come from two id spaces. The 2026-08-08 bridge-sync seeded the
// app from the dev coupons DB, and the prod pipeline DB (rebuilt 2026-08-10/11)
// re-minted ids from 74351 on, so the same id can name two different coupons.
// Measured on prod 2026-10-18: 8,824 stored rows still hold a different coupon
// than the pipeline row with their id (e.g. 103346 is vitabiotics.com GPN10 here
// and unbounce.com JhonDodo88 in the pipeline), and 20,339 seeded rows had
// already been overwritten that way. A mismatched row is never written (no
// update, no referral expiry, no tombstone): it is counted `skippedIdMismatch`
// and its ids are logged. It cannot be inserted as new either, because its id is
// the stored row's primary key. The ON CONFLICT clause repeats the check, so a
// concurrent write cannot slip a different coupon onto the id.
//
// store_configs has a second, insert-only writer in this module:
// insertAutoDetectedStoreConfig (a promo box the extension found and proved on
// a store with no config, `origin = 'auto_detect'`). A pipeline push for such a
// store replaces all eight selectors and clears `origin`, whatever the saved
// row's `updated_at`; pipeline-on-pipeline upserts are unchanged.
//
// Safety gate: a single push that would tombstone/expire more than 20% of the
// currently-visible catalog is REFUSED (409, `gated`) unless `force: true`.
// This guards against a broken producer wiping the catalog with one bad push;
// a genuinely large expiry is still possible by resending with force.
//
// Insert-only (`insertOnly: true`, coupons only): a coupon whose id is already
// stored is never written, whatever its `updated_at` (counted
// `skippedExisting`), and the upsert becomes ON CONFLICT DO NOTHING. A producer
// sends it when it offers rows it has no verdict for (the pipeline's listed but
// untested codes): its scrape bumps `updated_at`, so the only-if-newer rule let
// such a push overwrite a stored verdict with `pending` (2026-12-14: 3 Verified
// codes went Unverified, 8 `invalid` ones were shown again). Nothing stored can
// change, so an insert-only push never tombstones. Absent or false, the push is
// the delta upsert described above, unchanged.
//
// Re-keying (`reassignCollidingIds: true`, insert-only pushes only, T-27546): a
// row the identity guard would skip because its id holds a DIFFERENT coupon is
// inserted under a fresh id from catalog_reassigned_coupon_id_seq instead
// (reassignedCouponIds.ts), so the coupon still reaches its store page. Never
// when the catalog already lists the same site and code under some other id
// (still `skippedIdMismatch`: nothing is lost and no duplicate is made), and
// never for a referral row (`skippedReferral`, as for any new row). The new row
// records the pushed id in `supplier_id` (unique), and EVERY push (re-keying or
// not) first routes a pushed id that has such a row to the catalog id
// (readRekeyedIds): an insert-only resend finds it stored (`skippedExisting`),
// a later verdict updates it under the usual only-if-newer and identity rules,
// and the different coupon holding the pushed id is never touched. Each routed
// or re-keyed pair is returned in `reassignedIds` ({ id: pushed, catalogId }).
//
// Verdicts for colliding ids (`adoptCollidingIds: true`, T-5016): the same
// repair for a push that carries tested codes. A coupon whose id holds a
// DIFFERENT coupon while the catalog lists it (same site and code) under
// another id is applied to that row, under the usual only-if-newer, referral
// and tombstone rules, and the row records the pushed id in `supplier_id`, so
// every later push reaches it too. Only a seed row inside the colliding band: any
// other row is the pipeline's own coupon of that id, and another spelling's
// result must not overwrite it. Never a shopper's row, never a row that
// already belongs to another pushed id, never a row whose own id is pushed or a
// code listed on several rows: those stay `skippedIdMismatch`. A coupon listed
// nowhere is inserted under a fresh id, as with `reassignCollidingIds`.
//
// Dry run (`dryRun: true`): classify and write as asked, then roll the whole
// transaction back and answer what it would have done. No fresh id is drawn
// (a sequence does not roll back), so `reassignedIds` lacks the new rows.
import { Prisma } from '@/generated/prisma/client'
import type { IngestCatalogPayload } from '@/lib/catalog/ingestSchemas'
import {
    REASSIGNED_COUPON_ID_SEQUENCE,
    isCollidingSeedId,
    isReassignedCouponId,
} from '@/lib/catalog/reassignedCouponIds'
import { couponInputNamesOtherField } from '@/lib/catalog/storeConfigSanity'
import {
    MINIMUM_SPEND_STATUS,
    VISIBLE_COUPON_STATUSES,
    isReferralCoupon,
} from '@/lib/coupons'
import prisma from '@/lib/prisma'

/** The tombstone-gate detail returned (409) when a push is refused. */
export interface CatalogGate {
    /** How many currently-visible coupons this push would tombstone. */
    wouldTombstone: number
    /** The whole-catalog visible-coupon count the threshold is measured against. */
    visibleBefore: number
    /** The percentage threshold that was exceeded (currently 20). */
    thresholdPct: number
}

/** Per-coupon outcome tally. inserted+updated are rows actually written;
 * skippedOlder are rows dropped by the only-if-newer rule; tombstoned counts
 * how many of the applied rows flipped a visible coupon to non-visible;
 * skippedReferral are personal referral codes (isReferralCoupon) that were not
 * in the catalog yet and so were never inserted; skippedIdMismatch are rows
 * whose id is stored with a DIFFERENT coupon (isSameCatalogCoupon), never
 * written, and `skippedIdMismatchIds` names every one of them so the producer
 * knows they were not delivered; skippedExisting are rows an insert-only push
 * found already stored (always 0 without `insertOnly`). reassigned are rows
 * inserted under a fresh catalog id because their own id holds a different
 * coupon (also counted in `inserted`; always 0 without `reassignCollidingIds`),
 * and `reassignedIds` pairs each such pushed id with its catalog id, plus every
 * pushed id an earlier push re-keyed (routed to its catalog id). */
export interface CatalogCounts {
    inserted: number
    updated: number
    skippedOlder: number
    tombstoned: number
    skippedReferral: number
    skippedIdMismatch: number
    skippedExisting: number
    skippedIdMismatchIds: string[]
    reassigned: number
    reassignedIds: ReassignedCouponId[]
    /** Rows that already listed a colliding coupon and now carry its pushed id
     * (only answered to `adoptCollidingIds`); each pair is in `reassignedIds` too. */
    adopted?: number
}

/** A pushed id whose coupon the catalog stores under a different (re-keyed) id. */
export interface ReassignedCouponId {
    /** The id the producer pushed (taken here by another coupon). */
    id: string
    /** The catalog's id for the producer's coupon. */
    catalogId: string
}

function emptyCatalogCounts(): CatalogCounts {
    return {
        inserted: 0,
        updated: 0,
        skippedOlder: 0,
        tombstoned: 0,
        skippedReferral: 0,
        skippedIdMismatch: 0,
        skippedExisting: 0,
        skippedIdMismatchIds: [],
        reassigned: 0,
        reassignedIds: [],
    }
}

/** store_configs outcome. `upserted` is the number of rows offered after
 * dedupe (its meaning predates `skippedOlder` and is kept as is). `skippedOlder`
 * counts the offered rows the only-if-newer guard kept out: the stored row has a
 * newer `updated_at`, so the pushed selectors were NOT written. The producer can
 * resend those with a fresh `updated_at`. `skippedOlderStoreNames` names them,
 * at most STORE_CONFIG_SKIPPED_NAME_LIMIT; `skippedOlder` is the full count. */
export interface StoreConfigCounts {
    upserted: number
    skippedOlder: number
    skippedOlderStoreNames: string[]
}

// Discriminated on `gated` so callers (the route) can read `.gate` after a
// `if (result.gated)` narrow without a non-null assertion. A gated result
// applied NOTHING (the transaction rolled back), hence the zeroed counts.
export type ApplyResult =
    | {
          gated: true
          gate: CatalogGate
          coupons: CatalogCounts
          storeConfigs: StoreConfigCounts
          sources: { upserted: number }
      }
    | {
          gated: false
          gate?: undefined
          coupons: CatalogCounts
          storeConfigs: StoreConfigCounts
          sources: { upserted: number }
      }

const VISIBLE = new Set<string>(VISIBLE_COUPON_STATUSES)

// A push tombstoning more than this share of the visible catalog is refused
// without force. See the module header for the rationale.
const TOMBSTONE_THRESHOLD_PCT = 20

// Bulk-write chunk size. Each coupon tuple binds 19 parameters; 500 * 19 = 9500
// is comfortably under Postgres' 65535-parameter statement cap, with the same
// headroom for the narrower store_config/source tuples.
const WRITE_CHUNK = 500

// The current-state SELECT binds one parameter per id. 23k (the design max)
// fits one statement, but chunk anyway so an unexpectedly huge push can't blow
// the parameter cap (the "guard" the contract calls for).
const SELECT_ID_CHUNK = 10_000

/** Carries a dry run's answer out of the transaction it rolls back. */
class DryRunRollback extends Error {
    constructor(readonly result: Extract<ApplyResult, { gated: false }>) {
        super('catalog ingest dry run: rolled back on purpose')
        this.name = 'DryRunRollback'
    }
}

/**
 * Thrown INSIDE the transaction when the tombstone gate trips, to roll the
 * whole apply back. Caught immediately OUTSIDE the transaction and converted to
 * a `gated` ApplyResult — it never escapes applyCatalogRows. A private sentinel
 * (not exported) so nothing else can accidentally produce or catch it.
 */
class TombstoneGateError extends Error {
    readonly gate: CatalogGate
    constructor(gate: CatalogGate) {
        super(
            `catalog ingest tombstone gate: ${gate.wouldTombstone} of ${gate.visibleBefore} visible coupons (>${gate.thresholdPct}%)`,
        )
        this.name = 'TombstoneGateError'
        this.gate = gate
    }
}

/**
 * The ONE write-side normalization in this engine: `site` is stored lowercase.
 * Domains are case-insensitive, but every store read matches
 * `site = $base OR <site ends in '.' || $base>` (couponsRepo's onStoreSql)
 * case-SENSITIVELY (plain equality keeps `coupons_site_idx` usable) against a base resolveStoreDomain has
 * lowercased — so a mixed-case producer value was unreachable from its own
 * canonical page (prod 2026-09-11: `eNasco.com`, `Brooklinen.com`). The
 * `lowercase_coupon_sites` migration backfilled existing rows; this keeps new
 * ones honest. Everything else (status, discount_type, code) stays RAW per
 * ingestSchemas.ts — this is a domain-name identity, not a vocabulary.
 */
function normalizeSite(site: string | null): string | null {
    return site == null ? null : site.toLowerCase()
}

/** The stored side of the identity check: the row already holding the id. */
interface StoredCouponIdentity {
    site: string | null
    code: string
}

/**
 * True when a row is a kept new-customer offer: the push flags it, or the push
 * has no opinion (absent/null) and the stored row is flagged. Such a row is
 * exempt from the referral removal (see the module header).
 */
function isNewCustomersOnly(
    pushed: boolean | null | undefined,
    stored: boolean | null | undefined,
): boolean {
    return (pushed ?? stored) === true
}

/**
 * True when a pushed row and the stored row with its id are the same coupon:
 * the same site (normalizeSite, so stored rows, which are lowercase, compare
 * against the lowercased push) and the same code ignoring case (the same rule
 * as submitShopperCoupon's lower(code) dedupe). The upsert's ON CONFLICT WHERE
 * repeats this in SQL; keep the two in step.
 */
function isSameCatalogCoupon(
    stored: StoredCouponIdentity,
    pushed: { site: string | null; code: string },
): boolean {
    return (
        normalizeSite(stored.site) === normalizeSite(pushed.site) &&
        stored.code.toLowerCase() === pushed.code.toLowerCase()
    )
}

/** At most this many mismatched ids are named in the warning line. */
const MISMATCH_LOG_ID_LIMIT = 50

/**
 * One summary line per applied push, plus a warning naming the mismatched ids
 * (never codes) when any were skipped. Counts and ids only.
 */
function logCouponOutcome(counts: CatalogCounts) {
    const mismatchedIds = counts.skippedIdMismatchIds
    console.info(
        `[ingest/catalog] coupons inserted=${counts.inserted} updated=${counts.updated} skippedOlder=${counts.skippedOlder} tombstoned=${counts.tombstoned} skippedReferral=${counts.skippedReferral} skippedIdMismatch=${counts.skippedIdMismatch} skippedExisting=${counts.skippedExisting} reassigned=${counts.reassigned} adopted=${counts.adopted ?? 0}`,
    )
    if (mismatchedIds.length === 0) return
    const named = mismatchedIds.slice(0, MISMATCH_LOG_ID_LIMIT).join(',')
    const more =
        mismatchedIds.length > MISMATCH_LOG_ID_LIMIT
            ? ` (+${mismatchedIds.length - MISMATCH_LOG_ID_LIMIT} more)`
            : ''
    console.warn(
        `[ingest/catalog] skippedIdMismatch=${mismatchedIds.length}: these ids hold a different coupon (site or code) in the catalog and were not written: ${named}${more}`,
    )
}

/**
 * Store configs in this push that are written but never served, because their
 * coupon input names another field (storeConfigSanity.ts). Store names only.
 */
function logUnservedStoreConfigs(
    storeConfigs: IngestCatalogPayload['storeConfigs'],
) {
    const unserved = storeConfigs
        .filter(s => couponInputNamesOtherField(s.coupon_input_xpath))
        .map(s => s.store_name)
    if (unserved.length === 0) return
    const named = unserved.slice(0, MISMATCH_LOG_ID_LIMIT).join(',')
    const more =
        unserved.length > MISMATCH_LOG_ID_LIMIT
            ? ` (+${unserved.length - MISMATCH_LOG_ID_LIMIT} more)`
            : ''
    console.warn(
        `[ingest/catalog] storeConfigsNotServed=${unserved.length}: the coupon input names a ZIP, email, search or gift-card field, so the extension gets no config for: ${named}${more}`,
    )
}

/** At most this many skipped store names are logged and returned. */
export const STORE_CONFIG_SKIPPED_NAME_LIMIT = 20

/**
 * Store configs in this push that the only-if-newer guard kept out: the stored
 * row is newer, so the pushed selectors were not written. Without this line the
 * push answered ok and the skip was only visible in the database (2026-10-30: a
 * corrected config stayed unapplied for about an hour). Store names only.
 */
function logStoreConfigsSkippedOlder(skippedNames: readonly string[]) {
    if (skippedNames.length === 0) return
    const named = skippedNames
        .slice(0, STORE_CONFIG_SKIPPED_NAME_LIMIT)
        .join(',')
    const more =
        skippedNames.length > STORE_CONFIG_SKIPPED_NAME_LIMIT
            ? `… (+${skippedNames.length - STORE_CONFIG_SKIPPED_NAME_LIMIT} more)`
            : ''
    console.warn(
        `[ingest/catalog] storeConfigsSkippedOlder=${skippedNames.length}: the stored config is newer than the pushed updated_at, so these were not written (resend with a fresh updated_at): ${named}${more}`,
    )
}

function chunk<T>(items: readonly T[], size: number): T[][] {
    const out: T[][] = []
    for (let i = 0; i < items.length; i += size) {
        out.push(items.slice(i, i + size))
    }
    return out
}

/**
 * Collapse duplicate keys within a single push, keeping the row with the
 * greatest `updated_at`. A producer legitimately can send the same id twice in
 * one batch, but a bulk `INSERT ... ON CONFLICT DO UPDATE` errors ("ON CONFLICT
 * DO UPDATE command cannot affect row a second time") on an intra-statement
 * duplicate, so the duplicates MUST be resolved before writing. Keeping the
 * newest mirrors the only-if-newer rule applied across the batch itself.
 */
function dedupeByKey<T>(
    rows: readonly T[],
    keyOf: (row: T) => string,
    updatedAtOf: (row: T) => Date,
): T[] {
    const byKey = new Map<string, T>()
    for (const row of rows) {
        const key = keyOf(row)
        const existing = byKey.get(key)
        if (!existing || updatedAtOf(row) >= updatedAtOf(existing)) {
            byKey.set(key, row)
        }
    }
    return Array.from(byKey.values())
}

/**
 * Resolve the timestamps for a store_config / source row. Unlike coupons
 * (whose `updated_at` is mandatory), these entities carry no required ordering
 * key, so when the supplier omits `updated_at` we stamp `now` — last-write-wins
 * — and reuse that same instant for `created_at` when it too is omitted (so a
 * first insert has matching timestamps). Computed ONCE here so the dedupe order,
 * the only-if-newer WHERE guard, and the written value all agree. `new Date()`
 * is ordinary runtime code here — this is a Next.js request handler, not a
 * deterministic workflow step.
 */
function withResolvedTimestamps<
    T extends { updated_at?: Date; created_at?: Date },
>(row: T): T & { updated_at: Date; created_at: Date } {
    const now = new Date()
    const updated_at = row.updated_at ?? now
    const created_at = row.created_at ?? updated_at
    return { ...row, updated_at, created_at }
}

/**
 * Build a parameterized Postgres `text[]` literal. Prisma's raw layer does not
 * reliably bind a JS array to an array-typed parameter, so construct
 * `ARRAY[$1, $2, ...]::text[]` explicitly (empty array -> `ARRAY[]::text[]`,
 * which still needs the cast to type the empty literal).
 */
function pgTextArray(values: readonly string[]): Prisma.Sql {
    if (values.length === 0) return Prisma.sql`ARRAY[]::text[]`
    return Prisma.sql`ARRAY[${Prisma.join([...values])}]::text[]`
}

/**
 * Apply an ingest push to the app-owned catalog and report what happened.
 *
 * Control flow (all inside one interactive transaction):
 *  1. Coupons (if any): dedupe by id; read the current {expired,status,
 *     updated_at} of every pushed id; count the whole-catalog visible total;
 *     classify each row (skip-older / insert / update, and whether it
 *     tombstones a visible coupon); if the tombstone total trips the gate and
 *     `force` is false, throw (rolls back) BEFORE any write; otherwise bulk
 *     upsert the applying rows only-if-newer.
 *  2. store_configs, then sources (same transaction): dedupe, bulk upsert
 *     only-if-newer. store_configs rows the guard kept out are counted and
 *     named (`storeConfigs.skippedOlder`) and logged once the push commits.
 *
 * Concurrency caveat: the tombstone count is computed from a snapshot read, so
 * under two SIMULTANEOUS pushes it can be marginally stale — it is a safety
 * heuristic against a wholesale wipe, not a strict invariant. The pipeline
 * pushes serially, so this does not arise in practice; the per-row ON CONFLICT
 * `WHERE excluded.updated_at >= …` guard still prevents a concurrent write from
 * being clobbered by an older one regardless.
 */
/**
 * `store_configs.origin` of a row the extension saved (insertAutoDetectedStoreConfig). A
 * pipeline row's origin is NULL. A pipeline push replaces a saved row whatever its
 * `updated_at` (see SELECTOR_UPSERT_ASSIGNMENTS and the store_configs upsert below).
 */
export const AUTO_DETECT_ORIGIN = 'auto_detect'

/**
 * How long a saved box is served before it must be proven again. A served
 * config switches the finder off for its store, so without an end a wrong
 * first save (a buggy client, or a forged request in the accepted format)
 * would close auto-detect on that store for good: nothing else replaces a
 * saved row except a pipeline push for that exact store. After this many days
 * the row stops being served, the store behaves as one with no config again
 * (the finder runs), and the next proven box replaces the row
 * (insertAutoDetectedStoreConfig). A box that still works is simply saved
 * again. A pipeline row never expires.
 */
export const AUTO_DETECT_CONFIG_MAX_AGE_DAYS = 30

/**
 * SQL condition, over the `store_configs` row in scope, that the row is still
 * served: a pipeline row always, a saved box only while it is younger than
 * AUTO_DETECT_CONFIG_MAX_AGE_DAYS. GET /api/extension/supported-stores and the
 * save's "already has a config" check both use it, so the two never disagree.
 */
export const STORE_CONFIG_STILL_SERVED_SQL = Prisma.sql`(store_configs.origin IS DISTINCT FROM ${AUTO_DETECT_ORIGIN} OR store_configs.updated_at > now() - make_interval(days => ${AUTO_DETECT_CONFIG_MAX_AGE_DAYS}::int))`

/**
 * The eight extension-consumed selector columns, in the order the upsert writes them.
 */
const SELECTOR_COLUMNS = [
    'show_input_xpath',
    'dismiss_button_xpath',
    'coupon_input_xpath',
    'apply_button_xpath',
    'price_container_xpath',
    'success_indicator_xpath',
    'error_indicator_xpath',
    'coupon_remove_xpath',
] as const

/**
 * `ON CONFLICT` assignments for the selector columns, where **absent means "no opinion",
 * not "delete"**.
 *
 * These used to be a plain `col = excluded.col`, which made a push authoritative for every
 * column including the ones the producer knows nothing about. The producer's served rows are
 * SPARSE — measured 2026-08-14 over 2,132 stores: `dismiss_button_xpath` is null on 97.8% of
 * them, `show_input_xpath` on 74.6%, `price_container_xpath` on 18.2% — so a routine sync
 * silently DELETED values this table was serving. Eight domains lost a field that day
 * (mikasa.com, oralb.com, plae.co, simpli-home.com, thegldshop.com, theoutnet.com,
 * uspoloassn.com, venus.com); four of them because a freshly discovered config with fewer
 * populated fields became the producer's served row. Nothing else writes this table, so a
 * dropped value never came back on its own.
 *
 * A NULL is therefore treated as "I have no value for this field" and leaves the stored value
 * alone. Deleting a selector is still possible, but it must be SAID rather than implied: the
 * empty string is an explicit tombstone and clears the column. Plain COALESCE was rejected for
 * exactly that reason — it would have made a wrong selector unremovable by any push.
 *
 * One exception, the first WHEN: a row the extension saved (`origin = 'auto_detect'`, see
 * AUTO_DETECT_ORIGIN below) is REPLACED whole by a pipeline push. Every selector takes the
 * pushed value, a NULL stays NULL and '' clears, so a pipeline config never mixes with the
 * saved one. A pipeline row (`origin` NULL) never reaches that branch.
 *
 * Column names come from the const array above, never from input, so `Prisma.raw` is safe here.
 */
const SELECTOR_UPSERT_ASSIGNMENTS = Prisma.raw(
    SELECTOR_COLUMNS.map(
        col =>
            `${col} = CASE` +
            ` WHEN store_configs.origin = '${AUTO_DETECT_ORIGIN}' THEN NULLIF(excluded.${col}, '')` +
            ` WHEN excluded.${col} IS NULL THEN store_configs.${col}` +
            ` WHEN excluded.${col} = '' THEN NULL` +
            ` ELSE excluded.${col} END`,
    ).join(', '),
)

type IngestCoupon = IngestCatalogPayload['coupons'][number]

/**
 * A minimum-spend column's value: kept only on the one status it qualifies.
 * Unlike `new_customers_only`, absent is not "no opinion" but "this verdict
 * proves no minimum", so the upsert overwrites a stored minimum with NULL.
 */
function provenMinimum<T>(r: IngestCoupon, value: T | undefined): T | null {
    return r.status === MINIMUM_SPEND_STATUS ? (value ?? null) : null
}

/**
 * `last_real_try_result` in the VALUES tuple: NULL is "no opinion" there, so a
 * push that clears a STORED pair says '' (as for the selectors above), which the
 * ON CONFLICT clause turns into NULL. '' itself is never stored: a row that is
 * inserted has nothing to clear.
 */
function realTryResult(r: IngestCoupon, isStored: boolean): string | null {
    return (
        r.last_real_try_result ??
        (isStored && r.last_real_try_result === null ? '' : null)
    )
}

/** One `coupons` VALUES tuple, in the column order every coupon INSERT uses, under `id`. */
function couponTuple(
    r: IngestCoupon,
    id: string,
    isStored: boolean,
): Prisma.Sql {
    return Prisma.sql`(${id}, ${r.code}, ${normalizeSite(r.site)}, ${r.title}, ${r.description}, ${r.rating}, ${r.discount_type}, ${r.discount_amount}, ${r.expiry}, ${r.expired}, ${r.times_used}, ${r.last_time_used ?? null}, ${r.status}, ${r.verification_message}, ${r.created_at ?? new Date()}, ${r.updated_at}, ${r.new_customers_only ?? null}, ${provenMinimum(r, r.minimum_order)}, ${provenMinimum(r, r.minimum_order_currency)}, ${r.last_real_try_at ?? null}, ${realTryResult(r, isStored)})`
}

/** couponTuple under the catalog id, plus `supplier_id` = the id the producer pushed. */
function rekeyedTuple(r: IngestCoupon, catalogId: string): Prisma.Sql {
    return Prisma.sql`(${catalogId}, ${r.code}, ${normalizeSite(r.site)}, ${r.title}, ${r.description}, ${r.rating}, ${r.discount_type}, ${r.discount_amount}, ${r.expiry}, ${r.expired}, ${r.times_used}, ${r.last_time_used ?? null}, ${r.status}, ${r.verification_message}, ${r.created_at ?? new Date()}, ${r.updated_at}, ${r.new_customers_only ?? null}, ${provenMinimum(r, r.minimum_order)}, ${provenMinimum(r, r.minimum_order_currency)}, ${r.last_real_try_at ?? null}, ${realTryResult(r, false)}, ${r.id})`
}

/**
 * Pushed id -> catalog id, for every pushed id the catalog re-keyed earlier
 * (a row whose `supplier_id` is that id, see reassignCollidingCoupons). Such a
 * push is about the re-keyed row, never about the different coupon that holds
 * the pushed id, so applyCatalogRows applies it to the catalog id: a later
 * verdict updates the re-keyed row, and an insert-only resend finds it stored.
 */
async function readRekeyedIds(
    tx: Prisma.TransactionClient,
    pushedIds: readonly string[],
): Promise<Map<string, string>> {
    const rekeyed = new Map<string, string>()
    for (const idChunk of chunk(pushedIds, SELECT_ID_CHUNK)) {
        const rows = await tx.$queryRaw<
            Array<{ supplier_id: string; id: string }>
        >(
            Prisma.sql`SELECT supplier_id, id FROM coupons WHERE supplier_id IN (${Prisma.join(idChunk)})`,
        )
        for (const row of rows) rekeyed.set(row.supplier_id, row.id)
    }
    return rekeyed
}

/**
 * Pushed id -> catalog id, for every pushed coupon whose own id holds a
 * DIFFERENT coupon while exactly one other row lists it (`adoptCollidingIds`,
 * see the module header for the rows this never picks).
 */
async function findAdoptableIds(
    tx: Prisma.TransactionClient,
    rows: readonly IngestCoupon[],
): Promise<Map<string, string>> {
    const pushedIds = new Set(rows.map(r => r.id))
    const twins = new Map<string, string[]>()
    const keyed = rows.flatMap(row => {
        const site = normalizeSite(row.site)
        return site == null ? [] : [{ row, site }]
    })
    for (const keyChunk of chunk(keyed, WRITE_CHUNK)) {
        const values = keyChunk.map(
            k =>
                Prisma.sql`(${k.row.id}::text, ${k.site}::text, ${k.row.code.toLowerCase()}::text)`,
        )
        const found = await tx.$queryRaw<
            Array<{ pushed_id: string; id: string; adoptable: boolean }>
        >(
            Prisma.sql`
                SELECT v.pushed_id, c.id,
                       (c.supplier_id IS NULL AND c.submitted_by_user_id IS NULL AND c.submission_source IS NULL) AS adoptable
                FROM (VALUES ${Prisma.join(values)}) AS v(pushed_id, site, code_key)
                JOIN coupons held ON held.id = v.pushed_id
                    AND (lower(held.site) IS DISTINCT FROM v.site OR lower(held.code) <> v.code_key)
                JOIN coupons c ON c.site = v.site AND lower(c.code) = v.code_key
            `,
        )
        for (const { pushed_id, id, adoptable } of found) {
            // An unusable twin still counts, so the coupon stays skipped.
            const usable =
                adoptable && !pushedIds.has(id) && isCollidingSeedId(id)
            const list = twins.get(pushed_id) ?? []
            list.push(usable ? id : '')
            twins.set(pushed_id, list)
        }
    }
    const adoptable = new Map<string, string>()
    const taken = new Set<string>()
    for (const [pushedId, ids] of twins) {
        const id = ids.length === 1 ? ids[0] : undefined
        if (!id || taken.has(id)) continue
        taken.add(id)
        adoptable.set(pushedId, id)
    }
    return adoptable
}

/** Record the pushed id on each adopted row, so later pushes are routed to it. */
async function recordAdoptedIds(
    tx: Prisma.TransactionClient,
    adopted: ReadonlyMap<string, string>,
): Promise<void> {
    for (const pairs of chunk([...adopted], WRITE_CHUNK)) {
        const values = pairs.map(
            ([pushedId, id]) => Prisma.sql`(${id}::text, ${pushedId}::text)`,
        )
        const written = await tx.$executeRaw(
            Prisma.sql`
                UPDATE coupons SET supplier_id = v.pushed_id
                FROM (VALUES ${Prisma.join(values)}) AS v(id, pushed_id)
                WHERE coupons.id = v.id AND coupons.supplier_id IS NULL
            `,
        )
        if (written !== pairs.length) {
            throw new Error(
                `recordAdoptedIds: ${written} of ${pairs.length} rows took their pushed id; another push changed them meanwhile`,
            )
        }
    }
}

/**
 * Re-key the insert-only rows whose pushed id holds a DIFFERENT coupon (see the
 * module header). Runs inside the push's transaction, after its other writes.
 *
 *  1. A referral row (and not a kept new-customer offer) is never inserted, as
 *     for any new row: `skippedReferral`.
 *  2. A coupon the catalog already lists (the same site, sites are stored
 *     lowercase, and the same code ignoring case, as in isSameCatalogCoupon)
 *     under any id is left alone: `skippedIdMismatch`, named as before. So is a
 *     second row of a coupon this push already inserts.
 *  3. The rest get ids from catalog_reassigned_coupon_id_seq and are inserted
 *     with `supplier_id` = the pushed id, by a plain INSERT: the sequence never
 *     repeats and readRekeyedIds already routed every pushed id that has a
 *     re-keyed row, so a conflict means something else wrote the reserved range
 *     and it fails the push loudly rather than skipping a row.
 *
 * Like the tombstone gate, the lookup is a snapshot read: two SIMULTANEOUS
 * pushes of the same coupon could both insert it. The pipeline pushes serially.
 */
async function reassignCollidingCoupons(
    tx: Prisma.TransactionClient,
    rows: readonly IngestCoupon[],
    counts: CatalogCounts,
    dryRun: boolean,
): Promise<void> {
    const candidates: Array<{ row: IngestCoupon; site: string }> = []
    for (const row of rows) {
        if (
            isReferralCoupon(row) &&
            !isNewCustomersOnly(row.new_customers_only, undefined)
        ) {
            counts.skippedReferral++
            continue
        }
        const site = normalizeSite(row.site)
        if (site == null) {
            // No site, no identity to list it under: left as it was.
            counts.skippedIdMismatch++
            counts.skippedIdMismatchIds.push(row.id)
            continue
        }
        candidates.push({ row, site })
    }
    if (candidates.length === 0) return

    // Pushed ids whose site and code the catalog already lists.
    const listed = new Set<string>()
    for (const keyChunk of chunk(candidates, WRITE_CHUNK)) {
        const values = keyChunk.map(
            c =>
                Prisma.sql`(${c.row.id}::text, ${c.site}::text, ${c.row.code.toLowerCase()}::text)`,
        )
        const found = await tx.$queryRaw<Array<{ pushed_id: string }>>(
            Prisma.sql`
                SELECT DISTINCT v.pushed_id
                FROM (VALUES ${Prisma.join(values)}) AS v(pushed_id, site, code_key)
                JOIN coupons c ON c.site = v.site AND lower(c.code) = v.code_key
            `,
        )
        for (const { pushed_id } of found) listed.add(pushed_id)
    }

    const insertedCoupons = new Set<string>()
    const toInsert: IngestCoupon[] = []
    for (const c of candidates) {
        const coupon = `${c.site}\u0000${c.row.code.toLowerCase()}`
        if (listed.has(c.row.id) || insertedCoupons.has(coupon)) {
            counts.skippedIdMismatch++
            counts.skippedIdMismatchIds.push(c.row.id)
            continue
        }
        insertedCoupons.add(coupon)
        toInsert.push(c.row)
    }
    if (toInsert.length === 0) return
    if (dryRun) {
        counts.inserted += toInsert.length
        counts.reassigned += toInsert.length
        return
    }

    const minted = await tx.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT nextval(${REASSIGNED_COUPON_ID_SEQUENCE}::regclass)::text AS id FROM generate_series(1, ${toInsert.length}::int)`,
    )
    const inserts: Array<{ row: IngestCoupon; catalogId: string }> = []
    for (const [i, row] of toInsert.entries()) {
        const catalogId = minted[i]?.id
        if (catalogId === undefined || !isReassignedCouponId(catalogId)) {
            throw new Error(
                `reassignCollidingCoupons: ${REASSIGNED_COUPON_ID_SEQUENCE} gave ${minted.length} id(s) for ${toInsert.length} row(s), or an id outside the reserved range (${String(catalogId)})`,
            )
        }
        inserts.push({ row, catalogId })
    }

    for (const insertChunk of chunk(inserts, WRITE_CHUNK)) {
        await tx.$executeRaw(
            Prisma.sql`
                INSERT INTO coupons (id, code, site, title, description, rating, discount_type, discount_amount, expiry, expired, times_used, last_time_used, status, verification_message, created_at, updated_at, new_customers_only, minimum_order, minimum_order_currency, last_real_try_at, last_real_try_result, supplier_id)
                VALUES ${Prisma.join(insertChunk.map(c => rekeyedTuple(c.row, c.catalogId)))}
            `,
        )
    }
    for (const c of inserts) {
        counts.inserted++
        counts.reassigned++
        counts.reassignedIds.push({ id: c.row.id, catalogId: c.catalogId })
    }
}

export async function applyCatalogRows(
    payload: IngestCatalogPayload,
): Promise<ApplyResult> {
    const { force } = payload
    const insertOnly = payload.insertOnly === true
    // The schema refuses reassignCollidingIds without insertOnly; the && keeps
    // a direct caller that skipped the schema on the safe side.
    const adoptCollidingIds = !insertOnly && payload.adoptCollidingIds === true
    const reassignCollidingIds =
        adoptCollidingIds ||
        (insertOnly && payload.reassignCollidingIds === true)
    const dryRun = payload.dryRun === true
    // Filled inside the transaction, logged only once it commits.
    const skippedStoreConfigNames: string[] = []

    try {
        const result = await prisma.$transaction(
            async tx => {
                // ---- coupons -------------------------------------------------
                // A pushed id the catalog re-keyed earlier is applied to its
                // catalog id (readRekeyedIds); `pushedIdOf` keeps the pushed id
                // for everything reported back to the producer.
                const rekeyed =
                    payload.coupons.length > 0
                        ? await readRekeyedIds(
                              tx,
                              payload.coupons.map(c => c.id),
                          )
                        : new Map<string, string>()
                const adopted = adoptCollidingIds
                    ? await findAdoptableIds(
                          tx,
                          payload.coupons.filter(c => !rekeyed.has(c.id)),
                      )
                    : new Map<string, string>()
                for (const [id, catalogId] of adopted) {
                    rekeyed.set(id, catalogId)
                }
                const pushedIdOf = new Map<string, string>()
                const coupons = dedupeByKey(
                    payload.coupons.map(c => {
                        const catalogId = rekeyed.get(c.id)
                        if (catalogId === undefined) return c
                        pushedIdOf.set(catalogId, c.id)
                        return { ...c, id: catalogId }
                    }),
                    c => c.id,
                    c => c.updated_at,
                )
                const couponCounts = emptyCatalogCounts()
                for (const [catalogId, id] of pushedIdOf) {
                    couponCounts.reassignedIds.push({ id, catalogId })
                }
                if (adoptCollidingIds) couponCounts.adopted = adopted.size

                if (coupons.length > 0) {
                    // Current state of every pushed id (chunked so a huge push
                    // can't exceed the parameter cap).
                    const current = new Map<
                        string,
                        StoredCouponIdentity & {
                            expired: boolean
                            status: string
                            updated_at: Date
                            new_customers_only: boolean | null
                        }
                    >()
                    for (const idChunk of chunk(
                        coupons.map(c => c.id),
                        SELECT_ID_CHUNK,
                    )) {
                        const rows = await tx.$queryRaw<
                            Array<{
                                id: string
                                site: string | null
                                code: string
                                expired: boolean
                                status: string
                                updated_at: Date
                                new_customers_only: boolean | null
                            }>
                        >(
                            Prisma.sql`SELECT id, site, code, expired, status, updated_at, new_customers_only FROM coupons WHERE id IN (${Prisma.join(idChunk)})`,
                        )
                        for (const row of rows) {
                            current.set(row.id, {
                                site: row.site,
                                code: row.code,
                                expired: row.expired,
                                status: row.status,
                                updated_at: row.updated_at,
                                new_customers_only: row.new_customers_only,
                            })
                        }
                    }

                    // Whole-catalog visible count the gate threshold is measured
                    // against (matches couponsRepo's visible predicate).
                    const visibleBefore = await tx.coupon.count({
                        where: {
                            expired: false,
                            status: { in: [...VISIBLE_COUPON_STATUSES] },
                        },
                    })

                    // Classify each row against the snapshot. Only applying rows
                    // (insert/update) are written; older rows are skipped, and
                    // only an applying row can tombstone (a skipped older row
                    // changes nothing).
                    const toWrite: typeof coupons = []
                    const toReassign: typeof coupons = []
                    for (const pushed of coupons) {
                        const cur = current.get(pushed.id)
                        // A different coupon under the same id is never
                        // touched, whatever its timestamps or referral wording.
                        if (cur && !isSameCatalogCoupon(cur, pushed)) {
                            // Re-keying: the stored row stays as it is; the
                            // pushed coupon may get its own id below. A row
                            // already routed to a re-keyed id never is again.
                            if (
                                reassignCollidingIds &&
                                !pushedIdOf.has(pushed.id)
                            ) {
                                toReassign.push(pushed)
                                continue
                            }
                            couponCounts.skippedIdMismatch++
                            couponCounts.skippedIdMismatchIds.push(
                                pushedIdOf.get(pushed.id) ?? pushed.id,
                            )
                            continue
                        }
                        // Insert-only: a stored coupon is never touched, so a
                        // row with no verdict cannot overwrite one.
                        if (insertOnly && cur) {
                            couponCounts.skippedExisting++
                            continue
                        }
                        const isReferral =
                            isReferralCoupon(pushed) &&
                            !isNewCustomersOnly(
                                pushed.new_customers_only,
                                cur?.new_customers_only,
                            )
                        // A referral row never enters the catalog; an already
                        // stored one is expired (the only forced value) so the
                        // tombstone path below removes it. A kept new-customer
                        // offer is not a referral to remove.
                        const row = isReferral
                            ? { ...pushed, expired: true }
                            : pushed
                        const willApply =
                            !cur || row.updated_at >= cur.updated_at
                        if (!willApply) {
                            couponCounts.skippedOlder++
                            continue
                        }
                        if (isReferral && !cur) {
                            couponCounts.skippedReferral++
                            continue
                        }
                        if (cur) couponCounts.updated++
                        else couponCounts.inserted++

                        const curVisible =
                            !!cur && !cur.expired && VISIBLE.has(cur.status)
                        const rowVisible =
                            !row.expired && VISIBLE.has(row.status)
                        if (curVisible && !rowVisible) couponCounts.tombstoned++

                        toWrite.push(row)
                    }

                    // Gate BEFORE any write. Throwing here rolls the whole
                    // transaction back, so a gated push applies nothing.
                    if (
                        !force &&
                        visibleBefore > 0 &&
                        couponCounts.tombstoned >
                            (TOMBSTONE_THRESHOLD_PCT / 100) * visibleBefore
                    ) {
                        throw new TombstoneGateError({
                            wouldTombstone: couponCounts.tombstoned,
                            visibleBefore,
                            thresholdPct: TOMBSTONE_THRESHOLD_PCT,
                        })
                    }

                    // Bulk upsert the applying rows. The ON CONFLICT ... WHERE
                    // excluded.updated_at >= coupons.updated_at is the
                    // authoritative only-if-newer guard (belt-and-suspenders
                    // with the classification above, and the thing that makes a
                    // concurrent newer write win). created_at is set on INSERT
                    // only — deliberately NOT in the DO UPDATE SET — so it is
                    // preserved forever after the first insert.
                    for (const rowChunk of chunk(toWrite, WRITE_CHUNK)) {
                        const tuples = rowChunk.map(r =>
                            couponTuple(r, r.id, current.has(r.id)),
                        )
                        if (insertOnly) {
                            // A row stored by a concurrent write since the
                            // snapshot read stays as it is.
                            await tx.$executeRaw(
                                Prisma.sql`
                                    INSERT INTO coupons (id, code, site, title, description, rating, discount_type, discount_amount, expiry, expired, times_used, last_time_used, status, verification_message, created_at, updated_at, new_customers_only, minimum_order, minimum_order_currency, last_real_try_at, last_real_try_result)
                                    VALUES ${Prisma.join(tuples)}
                                    ON CONFLICT (id) DO NOTHING
                                `,
                            )
                            continue
                        }
                        await tx.$executeRaw(
                            Prisma.sql`
                                INSERT INTO coupons (id, code, site, title, description, rating, discount_type, discount_amount, expiry, expired, times_used, last_time_used, status, verification_message, created_at, updated_at, new_customers_only, minimum_order, minimum_order_currency, last_real_try_at, last_real_try_result)
                                VALUES ${Prisma.join(tuples)}
                                ON CONFLICT (id) DO UPDATE SET
                                    code = excluded.code,
                                    site = excluded.site,
                                    title = excluded.title,
                                    description = excluded.description,
                                    rating = excluded.rating,
                                    discount_type = excluded.discount_type,
                                    discount_amount = excluded.discount_amount,
                                    expiry = excluded.expiry,
                                    expired = excluded.expired,
                                    times_used = excluded.times_used,
                                    last_time_used = excluded.last_time_used,
                                    status = excluded.status,
                                    verification_message = excluded.verification_message,
                                    updated_at = excluded.updated_at,
                                    new_customers_only = COALESCE(excluded.new_customers_only, coupons.new_customers_only),
                                    minimum_order = excluded.minimum_order,
                                    minimum_order_currency = excluded.minimum_order_currency,
                                    last_real_try_at = CASE WHEN excluded.last_real_try_result IS NULL THEN coupons.last_real_try_at ELSE excluded.last_real_try_at END,
                                    last_real_try_result = CASE WHEN excluded.last_real_try_result IS NULL THEN coupons.last_real_try_result ELSE NULLIF(excluded.last_real_try_result, '') END
                                WHERE excluded.updated_at >= coupons.updated_at
                                    AND lower(coupons.site) IS NOT DISTINCT FROM excluded.site
                                    AND lower(coupons.code) = lower(excluded.code)
                            `,
                        )
                    }

                    if (adopted.size > 0) await recordAdoptedIds(tx, adopted)

                    if (toReassign.length > 0) {
                        await reassignCollidingCoupons(
                            tx,
                            toReassign,
                            couponCounts,
                            dryRun,
                        )
                    }
                }

                // ---- store_configs ------------------------------------------
                const storeConfigs = dedupeByKey(
                    payload.storeConfigs.map(withResolvedTimestamps),
                    s => s.store_name,
                    s => s.updated_at,
                )
                // RETURNING lists the rows actually inserted or updated; a row
                // the ON CONFLICT WHERE kept out (stored row newer) is absent,
                // which is how the skipped ones are found.
                const writtenStoreNames = new Set<string>()
                for (const scChunk of chunk(storeConfigs, WRITE_CHUNK)) {
                    const tuples = scChunk.map(
                        s =>
                            Prisma.sql`(${s.store_name}, ${s.show_input_xpath ?? null}, ${s.dismiss_button_xpath ?? null}, ${s.coupon_input_xpath ?? null}, ${s.apply_button_xpath ?? null}, ${s.price_container_xpath ?? null}, ${s.success_indicator_xpath ?? null}, ${s.error_indicator_xpath ?? null}, ${s.coupon_remove_xpath ?? null}, ${s.created_at}, ${s.updated_at})`,
                    )
                    const written = await tx.$queryRaw<
                        Array<{ store_name: string }>
                    >(
                        Prisma.sql`
                            INSERT INTO store_configs (store_name, show_input_xpath, dismiss_button_xpath, coupon_input_xpath, apply_button_xpath, price_container_xpath, success_indicator_xpath, error_indicator_xpath, coupon_remove_xpath, created_at, updated_at)
                            VALUES ${Prisma.join(tuples)}
                            ON CONFLICT (store_name) DO UPDATE SET
                                ${SELECTOR_UPSERT_ASSIGNMENTS},
                                updated_at = excluded.updated_at,
                                origin = NULL
                            WHERE excluded.updated_at >= store_configs.updated_at
                                OR store_configs.origin = ${AUTO_DETECT_ORIGIN}
                            RETURNING store_name
                        `,
                    )
                    for (const row of written) {
                        writtenStoreNames.add(row.store_name)
                    }
                }
                for (const s of storeConfigs) {
                    if (!writtenStoreNames.has(s.store_name)) {
                        skippedStoreConfigNames.push(s.store_name)
                    }
                }

                // ---- sources -------------------------------------------------
                const sources = dedupeByKey(
                    payload.sources.map(withResolvedTimestamps),
                    s => s.id,
                    s => s.updated_at,
                )
                for (const srcChunk of chunk(sources, WRITE_CHUNK)) {
                    const tuples = srcChunk.map(
                        s =>
                            Prisma.sql`(${s.id}, ${s.source}, ${pgTextArray(s.websites)}, ${s.status}, ${s.created_at}, ${s.updated_at})`,
                    )
                    await tx.$executeRaw(
                        Prisma.sql`
                            INSERT INTO sources (id, source, websites, status, created_at, updated_at)
                            VALUES ${Prisma.join(tuples)}
                            ON CONFLICT (id) DO UPDATE SET
                                source = excluded.source,
                                websites = excluded.websites,
                                status = excluded.status,
                                updated_at = excluded.updated_at
                            WHERE excluded.updated_at >= sources.updated_at
                        `,
                    )
                }

                const applied = {
                    gated: false as const,
                    coupons: couponCounts,
                    // upserted = rows offered after dedupe. A row the
                    // only-if-newer WHERE skipped is a no-op re-affirmation, not
                    // a failure, so counting the offered rows is the honest,
                    // simple measure (rows-affected would under-count an
                    // idempotent re-push of unchanged configs).
                    // skippedOlder is the exception the producer must act on.
                    storeConfigs: {
                        upserted: storeConfigs.length,
                        skippedOlder: skippedStoreConfigNames.length,
                        skippedOlderStoreNames: skippedStoreConfigNames.slice(
                            0,
                            STORE_CONFIG_SKIPPED_NAME_LIMIT,
                        ),
                    },
                    sources: { upserted: sources.length },
                }
                // Thrown, because only a throw rolls the transaction back.
                if (dryRun) throw new DryRunRollback(applied)
                return applied
            },
            {
                // Large pushes (up to ~23k coupons → dozens of chunked INSERTs)
                // exceed Prisma's 5s interactive-transaction default. Give the
                // whole apply generous headroom; maxWait bounds how long we
                // queue for a connection before failing loudly.
                maxWait: 15_000,
                timeout: 120_000,
            },
        )
        logCouponOutcome(result.coupons)
        logUnservedStoreConfigs(payload.storeConfigs)
        logStoreConfigsSkippedOlder(skippedStoreConfigNames)
        return result
    } catch (error) {
        if (error instanceof DryRunRollback) {
            console.info('[ingest/catalog] dry run: rolled back, nothing kept')
            return error.result
        }
        if (error instanceof TombstoneGateError) {
            return {
                gated: true,
                gate: error.gate,
                coupons: emptyCatalogCounts(),
                storeConfigs: {
                    upserted: 0,
                    skippedOlder: 0,
                    skippedOlderStoreNames: [],
                },
                sources: { upserted: 0 },
            }
        }
        // Any real failure (bad data mid-batch, connection loss, …) propagates
        // — the transaction already rolled back, and the caller (withRoute)
        // routes it to Sentry. NEVER swallowed.
        throw error
    }
}

/** The four selectors of a box the extension saved, in store_configs terms. */
export interface AutoDetectedStoreConfig {
    /** The store's catalog name (couponBoxSave.resolveSaveStoreName). */
    storeName: string
    couponInputXpath: string
    applyButtonXpath: string
    showInputXpath: string | null
    priceContainerXpath: string | null
}

/**
 * Write a coupon box the extension found and proved on a store with no config
 * as that store's `store_configs` row (POST /api/extension/coupon-box-save).
 * The same row and the same columns the pipeline's push writes, read back by
 * the same GET /api/extension/supported-stores. The other four selectors are
 * NULL, `origin` is AUTO_DETECT_ORIGIN and `updated_at` is now, so a later
 * pipeline push replaces the row whole (applyCatalogRows above).
 *
 * Never over a pipeline row (served or not) or a saved box still being served
 * (an earlier save that won a race included): then nothing is written and the
 * answer is `{ inserted: false }`. The one row it may replace is a saved box
 * past AUTO_DETECT_CONFIG_MAX_AGE_DAYS, which is no longer served.
 */
export async function insertAutoDetectedStoreConfig(
    config: AutoDetectedStoreConfig,
): Promise<{ inserted: boolean }> {
    const rows = await prisma.$queryRaw<Array<{ store_name: string }>>(
        Prisma.sql`
            INSERT INTO store_configs (store_name, show_input_xpath, dismiss_button_xpath, coupon_input_xpath, apply_button_xpath, price_container_xpath, success_indicator_xpath, error_indicator_xpath, coupon_remove_xpath, origin, created_at, updated_at)
            VALUES (${config.storeName}, ${config.showInputXpath}, NULL, ${config.couponInputXpath}, ${config.applyButtonXpath}, ${config.priceContainerXpath}, NULL, NULL, NULL, ${AUTO_DETECT_ORIGIN}, now(), now())
            ON CONFLICT (store_name) DO UPDATE SET
                show_input_xpath = excluded.show_input_xpath,
                dismiss_button_xpath = NULL,
                coupon_input_xpath = excluded.coupon_input_xpath,
                apply_button_xpath = excluded.apply_button_xpath,
                price_container_xpath = excluded.price_container_xpath,
                success_indicator_xpath = NULL,
                error_indicator_xpath = NULL,
                coupon_remove_xpath = NULL,
                created_at = now(),
                updated_at = now()
            WHERE store_configs.origin = ${AUTO_DETECT_ORIGIN}
              AND NOT ${STORE_CONFIG_STILL_SERVED_SQL}
            RETURNING store_name
        `,
    )
    return { inserted: rows.length === 1 }
}
