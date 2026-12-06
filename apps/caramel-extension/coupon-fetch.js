// owns: coupon list fetch + classify (fetchCouponsPage, fetchCoupons, RESTRICTED_STATUSES, classifyCartCategory, getCoupons)
//
// ES module since the WXT P1 port (2026-08-12). The old "load after" header
// listed the script order this file depended on; the imports below ARE that
// order now. Two seams behave differently and deliberately so:
//
//   · RESTRICTED_STATUSES still builds at module-eval time, but off the
//     imported `CaramelCoupons` rather than `window.CaramelCoupons`.
//     coupon-constants.generated.js is a leaf (it imports nothing), so ESM
//     guarantees it has evaluated before this line runs — which is the same
//     guarantee "loaded first in every manifest/index.html" used to give, now
//     structural instead of clerical.
//   · classifyCartCategory() keeps reading `window.CaramelCartSignals` at CALL
//     time and degrading to null when it is absent. That is not an oversight:
//     the popup realm never loads cart-signals.js, and the window seam is what
//     lets the same function serve both realms (see cart-signals.js's header).
//
// The file has no top-level side effects — no listeners, no DOM/location
// reads, no chrome API calls, no window publication — so it exports no init
// function.
import { caramelSendMessage, log, recordTiming } from './caramel-base.js'
import { CARAMEL_ENV } from './caramel-env.js'
import { CaramelCoupons } from './coupon-constants.generated.js'
import {
    CARAMEL_CAPABILITY_MARKERS,
    CARAMEL_HOST_CAPABILITY_REQUIREMENTS,
    caramelCapabilityHeld,
} from './extension-capabilities.js'
import { getCachedCodes } from './store-detect.js'

/* The capabilities this page holds right now, by name, sent with the request so
 * the server will hand a gated store's codes (porkbun.com) to this build. A
 * build that predates this sends nothing and is withheld. Lives here, not in
 * extension-capabilities.js, because the porkbun-alert-shim bundle includes that
 * file whole and has a 2 kB budget.
 *
 * On a gated store whose helper has not stamped its marker yet, the first fetch
 * waits for the page's load event (the helper's last attempt, see
 * porkbun-alert-shim.js) -- bounded, and only there, so no other store's fetch
 * is ever delayed. Without it the first answer would be an empty list that
 * store-detect.js caches for the page, and Caramel would stay silent on a page
 * where the helper is in fact running. It keys on THIS page's host, so the
 * popup (whose page is the extension's own, with no marker) never proves
 * anything and gets no porkbun codes: intended, the same withhold the server
 * applies to any extension request without proof. On a withheld, still-loading
 * porkbun.com checkout the wait delays the prompt by up to the bound; fail
 * closed, and no other store is affected. */
const CAPABILITY_LOAD_WAIT_MS = 10000

function pageNeedsCapability(host) {
    return Object.keys(CARAMEL_HOST_CAPABILITY_REQUIREMENTS).some(
        domain => host === domain || host.endsWith(`.${domain}`),
    )
}

function waitForLoad() {
    if (document.readyState === 'complete') return Promise.resolve()
    return new Promise(resolve => {
        const done = () => {
            clearTimeout(timer)
            window.removeEventListener('load', done)
            resolve()
        }
        const timer = setTimeout(done, CAPABILITY_LOAD_WAIT_MS)
        window.addEventListener('load', done)
    })
}

async function heldCapabilities() {
    const held = () =>
        Object.keys(CARAMEL_CAPABILITY_MARKERS).filter(name =>
            caramelCapabilityHeld(name),
        )
    if (held().length === 0 && pageNeedsCapability(location.hostname)) {
        await waitForLoad()
    }
    return held()
}

/* --------------------------------------------------  coupon list */
/* ONE page of the store's codes, envelope included.
 *
 * fetchCoupons() below is this function with the envelope thrown away, and is
 * still what the apply flow calls — it only ever wants the best codes it can
 * try, and page 1 is ranked. The popup calls THIS one, because a shopper
 * scrolling the list needs to know whether the list ends where it stops: eBay
 * had 96 live codes on the day the popup was showing 20, with nothing in the
 * UI to suggest the other 76 existed.
 *
 * Resolves `{ coupons, page, total, hasMore }`. A backend that answers without
 * the envelope (older deploy, bare array) degrades to hasMore:false — "this is
 * all there is" — which is exactly the behavior that shipped before paging. */
// Called from popup-core.js (and the React coupon list) and fetchCoupons below.
export async function fetchCouponsPage(site, kw, category, page) {
    // Delegate network fetch to background/service worker to avoid CORS failures
    const meta = { site, kw, category, page }
    try {
        log(
            'AUTO_INSERT_FETCHCOUPONS_START',
            Object.assign({}, meta, { t: performance.now() }),
        )
        recordTiming('AUTO_INSERT_FETCHCOUPONS_START', meta)
        // caramelSendMessage (caramel-base.js) bounds the wait and surfaces a
        // closed port: the raw sendMessage form this replaced could hang the
        // apply flow forever on an evicted worker — measured live 2026-08-07,
        // the log ended at FETCHCOUPONS_START with no END and no error, and
        // the shopper saw nothing on a store with coupons.
        const resp = await caramelSendMessage({
            action: 'fetchCoupons',
            site,
            kw,
            category,
            page,
            capabilities: await heldCapabilities(),
        })
        if (resp?.error) {
            log('fetchCoupons background error', resp.error)
            recordTiming('AUTO_INSERT_FETCHCOUPONS_END', {
                count: 0,
                error: resp.error,
            })
            throw new Error(resp.error)
        }
        const d = resp?.coupons || []
        log('AUTO_INSERT_FETCHCOUPONS_END', {
            count: d.length,
            t: performance.now(),
        })
        recordTiming('AUTO_INSERT_FETCHCOUPONS_END', { count: d.length })
        log('Fetched', d.length, 'coupons')
        return {
            coupons: d,
            page: typeof resp?.page === 'number' ? resp.page : 1,
            total: typeof resp?.total === 'number' ? resp.total : d.length,
            hasMore: resp?.hasMore === true,
        }
    } catch (e) {
        log('fetchCoupons error', e)
        recordTiming('AUTO_INSERT_FETCHCOUPONS_END', {
            count: 0,
            error: String(e),
        })
        throw e
    }
}

/* The codes themselves, page 1, nothing else — the shape every caller outside
 * the popup wants and the shape this name has always had. Kept as a wrapper
 * rather than a second request path so there is exactly one place that talks to
 * the service worker about coupons. */
export async function fetchCoupons(site, kw, category) {
    const { coupons } = await fetchCouponsPage(site, kw, category, 1)
    return coupons
}
// Statuses that signal a coupon has restrictions the user might trip over.
// When ANY returned coupon carries one of these, we classify the cart so the
// UI can warn the user "your cart is X, this code is for Y." Sourced from
// coupon-constants.generated.js (F-006) instead of a hard-coded literal, so
// this can't re-drift from the app's src/lib/coupons.ts.
// Exported for tests/coupon-constants.test.mjs, which proves this set really
// is derived from the shared vocabulary rather than a copy of it. No source
// file imports it: the popup's views build their own from the same constants.
export const RESTRICTED_STATUSES = new Set(CaramelCoupons.RESTRICTED_STATUSES)

/* Coupon codes are SCRAPED, so they arrive with whatever the source page had
 * around them — trailing newlines, non-breaking spaces, zero-width characters.
 * The apply path writes the string into the store's input verbatim, so an
 * unclean code is typed unclean, the store rejects it, and that rejection is
 * reported back as a genuine coupon failure — teaching the trust loop the wrong
 * thing about a code that was fine. It also breaks the manual Copy button,
 * which hands the same string to the user's clipboard.
 *
 * Normalises once, here, so every consumer (apply loop, manual list, copy
 * button) sees the same clean value. Internal spaces are LEFT ALONE — a few
 * stores really do issue codes containing them. Codes left empty are dropped;
 * an empty code can only ever waste an attempt.
 *
 * A code the list holds twice is kept once, at its first (best-ranked) place,
 * matched without regard to case as stores match it (T-13010). The catalog can
 * hold one code under two ids: store.franklinplanner.com served CHEER, TREAT,
 * SAVE10, SHIP49 and CPT15 twice each (2026-11-02), so "coupon 2 of 8" typed
 * CHEER again, and the copy list showed TREAT twice. */
export function _caramelCleanCodes(list) {
    if (!Array.isArray(list)) return list
    const seen = new Set()
    return list
        .map(c => {
            if (!c || typeof c.code !== 'string') return c
            const code = c.code
                // zero-width chars + BOM: invisible on screen, fatal to an
                // exact match. Escaped so the class stays reviewable in diff.
                .replace(/[\u200b-\u200d\ufeff]/g, '')
                // any unicode space (incl. \u00a0) or control char -> plain
                .replace(/[\s\u00a0]+/g, ' ')
                .trim()
            return code === c.code ? c : { ...c, code }
        })
        .filter(c => {
            if (!c || typeof c.code !== 'string') return true
            if (!c.code.length) return false
            const key = c.code.toUpperCase()
            if (seen.has(key)) return false
            seen.add(key)
            return true
        })
}

/* What a coupon is plausibly worth on THIS cart, in the cart's own money.
 *
 * The API gives every coupon a `discount_type` (PERCENTAGE / CASH / SAVE) and a
 * `discount_amount`. Nothing consumed them, so codes were attempted in whatever
 * order the API returned — and the apply loop stops at the first one that moves
 * the total. On personalabs.com (QA sweep 2026-08-06) that meant taking TREAT22
 * for $1.35 on a $135 cart while flash35 — sitting in the SAME list — gave
 * $47.25 when applied by hand seconds later on the identical cart.
 *
 * This is an estimate from metadata we know can lie (TREAT22 advertised 30% and
 * delivered 1%), so it is used ONLY to choose what to try first. Nothing is ever
 * reported to the shopper from it; every figure they see is still measured off
 * their own cart. A percentage is capped at 100 and a cash amount at the cart
 * total, because neither can take off more than the cart holds.
 */
// Exported for tests/best-value-code.test.mjs; inside the extension only
// caramelRankByValue below consumes it.
export function caramelEstimatedValue(coupon, totalMinor) {
    const amount = Number(coupon?.discount_amount)
    if (!Number.isFinite(amount) || amount <= 0) return 0
    const total = Number.isFinite(totalMinor) && totalMinor > 0 ? totalMinor : 0
    const type = String(coupon?.discount_type || '').toUpperCase()
    if (type === 'PERCENTAGE') {
        const pct = Math.min(amount, 100) / 100
        return total ? pct * total : amount
    }
    // CASH / SAVE are already an amount of money; minor units to match the cart.
    const cash = amount * 100
    return total ? Math.min(cash, total) : amount
}

/* The status tier the app ranks a store's list by (couponsRepo.ts
 * proofTierSql): proven (green) first, then restricted (amber), then the rest.
 * Read from the shared STATUS_META, so "proven" has one definition. */
/* Best-first ordering, inside the order the app already chose.
 *
 * The app ranks a store's codes by proof: recently-failing codes sink, and
 * inside each of those groups proven codes lead, freshest proof first. The
 * apply loop tries only the first 8, so sorting the whole list by advertised
 * value undid that: on 18 of 50 stores sampled 2026-11-02 a proven code fell
 * out of the 8 behind higher-advertised unverified ones, and on 4 of them
 * (hobbytron, vincecamuto, lillianvernon, katespade) none of the 8 tried was
 * proven.
 *
 * So a code never crosses a tier boundary of the list as served: each run of
 * same-tier codes is sorted by value, and the runs keep their order. A tier
 * that drops back (a proven code after an unverified one) is where the app
 * started a sunk group, and that boundary is kept too. So are the groups the
 * app marks on a code (attachSignals: recentlyFailing, recentlyRefused): a
 * code a store refused, or one the app sank, of the SAME tier would otherwise
 * share a run with the codes ahead of it and be lifted back above them by
 * value (T-13810). Order only: the popup's collapse flag and the shopper's
 * hide/vote never reach this path (coupon-vote.test.mjs). Stable inside a run, so
 * codes we can't value keep their original order: an unvalued coupon is
 * unknown, not worthless, and sinking it below a known-tiny one would be its
 * own way of losing money. */
export function caramelRankByValue(list, totalMinor) {
    let run = 0
    let prevTier
    return (Array.isArray(list) ? list : [])
        .map((c, i) => {
            // The app's three proof tiers: proven (green), restricted
            // (amber), and every other status as one.
            const t = CaramelCoupons.STATUS_META?.[c?.status]?.tier
            const tier =
                (t === 'green' || t === 'amber' ? t : '') +
                (c?.recentlyFailing ? 'f' : '') +
                (c?.recentlyRefused ? 'r' : '')
            if (i && tier !== prevTier) run++
            prevTier = tier
            return { c, i, run, v: caramelEstimatedValue(c, totalMinor) }
        })
        .sort((a, b) => a.run - b.run || b.v - a.v || a.i - b.i)
        .map(x => x.c)
}

/* At most this many codes shoppers keep reporting as failing are TRIED in one
 * run (2026-12-04). The app flags `keepsFailing` once enough distinct shoppers
 * report a code failed (coupons.ts KEEPS_FAILING_MIN_FAIL_WEIGHT), and sinks
 * those codes to the end of the list, but the runner used to try them anyway:
 * they were a large share of all failed tries and a small share of wins. Two
 * tries keep most of those rare wins and give the shopper back the seconds the
 * rest cost (each try is 8-10 s).
 *
 * A code our verifier PROVED (green tier) is never capped: a stack of reports,
 * honest or forged, can trim unproven codes from the tries, never stop a proven
 * code being tried. Every capped code stays in the shopper's copy list. */
export const MAX_KEEPS_FAILING_TRIES = 2

export function caramelCapKeepsFailing(list, max = MAX_KEEPS_FAILING_TRIES) {
    let tried = 0
    return (Array.isArray(list) ? list : []).filter(c => {
        if (c?.keepsFailing !== true) return true
        if (CaramelCoupons.STATUS_META?.[c?.status]?.tier === 'green')
            return true
        tried += 1
        return tried <= max
    })
}

/* When the list holds a code our verifier PROVED, at most this many unproven
 * codes are tried behind it (2026-12-06). Once a proven code has been tried,
 * unproven ones behind it rarely win, and the few that do win early; each try
 * costs the shopper 8-10 s. A list with no proven code is left whole: there the
 * later tries still find real wins. Restricted (amber) codes are real codes and
 * are not capped. Every capped code stays in the shopper's copy list. */
export const MAX_UNPROVEN_TRIES_BEHIND_PROOF = 2

export function caramelCapUnprovenBehindProof(
    list,
    max = MAX_UNPROVEN_TRIES_BEHIND_PROOF,
) {
    const all = Array.isArray(list) ? list : []
    const tier = c => CaramelCoupons.STATUS_META?.[c?.status]?.tier
    if (!all.some(c => tier(c) === 'green')) return all
    let tried = 0
    return all.filter(c => {
        const t = tier(c)
        return t === 'green' || t === 'amber' || ++tried <= max
    })
}

/* Stores whose codes we show but never try automatically (2026-12-04).
 * Amazon's codes are seller- and product-specific, so they cannot apply to an
 * ordinary cart: shopper tries across every Amazon domain we serve produced no
 * win at all. Trying them cost each shopper up to a minute at checkout for
 * nothing. The codes stay in the list to
 * copy, for the shopper whose item a seller code does match. */
// amazon.<tld>, amazon.co.<cc> and amazon.com.<cc>: every Amazon storefront.
const CODES_ONLY_STORE = /(^|\.)amazon\.(com?\.)?[a-z]{2,3}$/i

export function caramelIsCodesOnlyStore(host) {
    return CODES_ONLY_STORE.test(String(host || '').replace(/\.$/, ''))
}

async function classifyCartCategory() {
    try {
        const cs = window.CaramelCartSignals
        if (!cs || typeof cs.collectCartSignals !== 'function') return null
        const signals = await cs.collectCartSignals()
        // Bounded wait + closed-port detection; a rejection lands in this
        // function's own catch and classification degrades to null, exactly
        // like any other non-fatal classify error.
        const result = await caramelSendMessage({
            action: 'classifyCart',
            signals,
        })
        if (result && result.primary && !result.error) {
            log(
                'Cart category:',
                result.primary,
                '(conf:',
                result.confidence,
                ')',
            )
            return {
                primary: result.primary,
                secondary: result.secondary,
                confidence: result.confidence,
            }
        }
    } catch (e) {
        log('classifyCart non-fatal error', e)
    }
    return null
}

export async function getCoupons(rec) {
    // Dev hook: deterministic coupons when using #caramel-test. Gated to
    // development-stamped builds so a #caramel-test link can't make a shipped
    // build fire mock codes against a real store's checkout.
    if (
        !CARAMEL_ENV.isProduction &&
        location.hash &&
        location.hash.includes('caramel-test')
    ) {
        log('DEV MODE: returning mocked coupons')
        return [{ code: 'TEST10' }, { code: 'TEST20' }, { code: 'TEST30' }]
    }

    // 1) Use the codes already fetched at detection time (cached) — falls back
    //    to a fresh fetch if the cache is cold. Avoids a double network call.
    const list = _caramelCleanCodes(await getCachedCodes(rec))

    // 2) Only classify the cart if any returned coupon is flagged as restricted
    //    — that's when the category meaningfully helps the user decide.
    const hasRestricted = (list || []).some(c =>
        RESTRICTED_STATUSES.has(c.status),
    )
    if (!hasRestricted) {
        log(
            `getCoupons: ${list?.length || 0} coupons, none restricted — skipping classify-cart`,
        )
        return list
    }
    log(
        `getCoupons: restricted coupon(s) present — classifying cart for insights`,
    )
    const cat = await classifyCartCategory()
    // 3) Annotate restricted coupons with cart category so the popup can render
    //    a contextual "may not apply — your cart is X" hint.
    if (cat?.primary) {
        return list.map(c =>
            RESTRICTED_STATUSES.has(c.status)
                ? {
                      ...c,
                      cartCategory: cat.primary,
                      cartCategorySecondary: cat.secondary,
                  }
                : c,
        )
    }
    return list
}
