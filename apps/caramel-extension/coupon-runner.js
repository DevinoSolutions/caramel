// owns: main apply-loop runner + auth-bridge/message listeners (startApplyingCoupons, _caramelCancelled, window "message" + runtime.onMessage listeners)
//
// ES module since the WXT P1 port (2026-08-12). The old "load after" header
// listed the script order this file needed; the imports below ARE that order
// now. Everything that used to RUN at load time — the URL-seen set, the
// website→extension `message` relay, the hello handshake, the
// runtime.onMessage listener — moved verbatim into initCouponRunner(), which
// the content entrypoint calls in manifest order. Nothing else about the flow
// changed.

import {
    CARAMEL_ALLOWED_ORIGINS,
    caramelRecordSaving,
    caramelSetSession,
    currentBrowser,
    log,
    logError,
    sleep,
} from './caramel-base.js'
import {
    _caramelFinderTotalAfter,
    _getTriedCodes,
    _markTriedCode,
    _unmarkTriedCode,
    applyCoupon,
    applyViaDiscountLink,
    CARAMEL_STORE_REQUEST_MS,
    caramelCodeOnOrder,
    caramelForgetTriedOnNewCart,
    caramelRefusedForExistingDiscount,
    caramelRowReadsRejected,
    caramelSinkTriedCodes,
    findAppliedSelector,
    GENERIC_ERROR_TEXT_RE,
    probeCartJson,
    removeAppliedCoupon,
    setInputValue,
} from './coupon-apply.js'
import { caramelNoneProven } from './coupon-badge.js'
import {
    caramelCouponBoxDiscoveryOn,
    caramelLoadedFinder,
    caramelLoadFinder,
} from './coupon-box-finder-loader.js'
import {
    _caramelCartMoney,
    _caramelOwnCodeRow,
    _caramelPutCodeOnCart,
    _caramelRestoreArrivedDiscount,
    _existingCartDiscount,
} from './coupon-cart-discount.js'
import {
    _caramelCleanCodes,
    caramelCapKeepsFailing,
    caramelCapUnprovenBehindProof,
    caramelIsCodesOnlyStore,
    caramelRankByValue,
    fetchCoupons,
    getCoupons,
} from './coupon-fetch.js'
import {
    CARAMEL_CHECK_ORDER_MESSAGE,
    caramelArrivedCodeList,
    caramelCameOff,
    caramelGiveBackArrived,
    caramelGiveBackHeld,
    caramelPaysMore,
    caramelPriceMove,
    caramelReadArrived,
} from './coupon-own-discount.js'
import {
    _caramelLastOwed,
    _caramelLastPrices,
    _isVisible,
    caramelBaselineFor,
    caramelBeginRun,
    caramelClearLinkRun,
    caramelClearPendingSubmit,
    caramelCurrencyCode,
    caramelDisclosureFor,
    caramelEndRun,
    caramelForgetArrived,
    caramelHeldArrived,
    caramelHoldAppliedWin,
    caramelHoldArrived,
    caramelHoldLinkRun,
    caramelIsForbiddenControl,
    caramelMarkPendingSubmit,
    caramelStoreHost,
    caramelWatchPageLeaving,
    getPrice,
    pickBestMatch,
    qAll,
    waitForVisible,
    waitUntilReady,
} from './dom-utils.js'
import {
    caramelDropNoBoxCardFrom,
    caramelNoteNoBoxCard,
} from './final-modal.js'
import {
    caramelStoreListKnown,
    getDomainRecord,
    startCheckoutDetection,
    tryInitialize,
} from './store-detect.js'
import {
    CODES_AT_CHECKOUT_MESSAGE,
    hideTestingModal,
    setTestingModalStatus,
    showFinalModal,
    showTestingModal,
    STORE_NOT_SET_UP_STATUS,
    updateTestingModal,
} from './UI-helpers.js'
import {
    caramelAnnounceToWebsite,
    caramelCaptureInstallFirstTouch,
    caramelStampPresence,
} from './website-handshake.js'

// Moved verbatim to coupon-cart-discount.js (T-5446); re-exported so every
// importer and every vi.mock of this module keeps its path.
export {
    _caramelLiveDiscountFor,
    _existingCartDiscount,
} from './coupon-cart-discount.js'

// Moved verbatim to website-handshake.js (T-5446); re-exported so every
// importer and every vi.mock of this module keeps its path.
export {
    CARAMEL_PRESENCE_ATTRIBUTE,
    caramelAnnounceToWebsite,
    caramelCaptureInstallFirstTouch,
    caramelStampPresence,
} from './website-handshake.js'
/* --------------------------------------------------  main runner */
/* Set true when the user dismisses the testing overlay, so the loop stops
 * instead of trapping them.
 *
 * Stored as a property of the realm's global object rather than as module
 * state, which is what the classic scripts gave us when this was a top-level
 * `var`. The testing-overlay cancel control (UI-helpers.js `_cancel`) WRITES
 * this flag, and an ES module import is a read-only binding, so module state
 * would sever that seam silently — the ✕ and Esc would stop stopping the loop.
 * Keeping the property is what lets UI-helpers assign it directly, and it is
 * also the same `globalThis._caramelCancelled` the cancel-path test suites
 * already drive. The apply loop below reads it through `globalThis.` at every
 * site, so the storage and the reads agree.
 *
 * Reviewed and settled 2026-08-12 (WXT P1): a `caramelSetCancelled()` export
 * was considered for the cross-module write and rejected — no invented API on
 * the money-adjacent path when the existing seam is behavior-identical to what
 * ships today. UI-helpers writes `globalThis._caramelCancelled` explicitly. */
globalThis._caramelCancelled = false

// Does the store's reason quote the code we typed? Case-insensitive.
function _reasonNamesCode(reason, code) {
    const c = String(code || '')
        .toLowerCase()
        .trim()
    return !!c && String(reason).toLowerCase().includes(c)
}

// Fire-and-forget trust-loop report → background (content scripts can't hit
// the API directly). Best-effort: an asleep/unreachable SW must never break
// the apply flow, so send errors are swallowed. No-op without a real coupon
// id (the #caramel-test mock list carries none). `code` is the code being
// reported: the background keeps it readable when it redacts the store's
// reason (T-10427); it is not sent on.
export function reportOutcome(id, outcome, storeReason, code) {
    if (!id) return
    try {
        const p = currentBrowser.runtime.sendMessage({
            action: 'reportOutcome',
            id: String(id),
            outcome,
            storeReason,
            code,
        })
        if (p && typeof p.then === 'function') p.catch(() => {})
    } catch (e) {
        log('REPORT_OUTCOME_SEND_FAILED', { error: String(e) })
    }
}

/* The store's refusal as the final card quotes it. A refusal read from a
 * coupon row carries the row's remove button: SFRA (aquasana.com, 1.4.26 store
 * build) printed “CHEERS25 NOT APPLIED ×”. A close glyph at the end is that
 * button, never the store's words. */
export function caramelStoreWords(text) {
    return String(text)
        .replace(/[\s×✕✖✗⨯]+$/u, '')
        .trim()
}

/* Does a cart read on the discount-link path show a saving the code made?
 *
 * The total alone cannot say. A cart that empties mid-run (the store drops
 * the items, the session expires) or that the shopper empties reads a total
 * of 0, and "the total fell" then credited the whole order to whichever code
 * was probed: a live card said "You saved £65.00" for a code that does
 * nothing when typed by hand. So the cart has to still hold items, and a
 * total of 0 counts only when the cart names the code as applied (a code
 * that makes the order free). A cart with no items is never a saving, even
 * when a discount is still attached to the session. */
function _linkCartHoldsTheSaving(cart, code) {
    if (!cart || !(cart.item_count > 0)) return false
    return cart.total_price > 0 || _linkCartNamesCode(cart, code)
}

// Which of our probed codes a total drop belongs to: the probed code, unless
// the cart names ANOTHER code we probed as live and not this one. A cart that
// names no code of ours keeps the credit here: a store can rewrite our code
// into a generated one (100percentpure: LAYAN came back as ATsxsb7x), and ours
// is still the one the shopper can type.
function _linkDropOwner(cart, mine, probed) {
    const live = (Array.isArray(cart.discount_codes) ? cart.discount_codes : [])
        .filter(e => e && e.applicable !== false)
        .map(e => String(e.code ?? '').toUpperCase())
    if (live.includes(String(mine.code).toUpperCase())) return mine
    return probed.find(c => live.includes(String(c.code).toUpperCase())) || mine
}

// Does the cart list `code` among its applied discount codes?
function _linkCartNamesCode(cart, code) {
    const want = String(code).toUpperCase()
    return (Array.isArray(cart.discount_codes) ? cart.discount_codes : []).some(
        e =>
            e &&
            String(e.code ?? '').toUpperCase() === want &&
            e.applicable !== false,
    )
}

/* A credited code is held until the store has settled (T-11366).
 *
 * A store can take a code, show it, and then take it back on its own.
 * neweracap.com (1.4.30, 2026-10-31, timed from the click): "Free" was typed at
 * 13.3 s; at 15.0 s the order showed a "FREE" tag, "Order discount FREE
 * -$38.99" and a $0.00 total; the attempt was judged a success at 16.4 s and
 * the run stopped there. At 20.6 s the tag was gone, and at 21.8-22.3 s the
 * total was back at $38.99. The card still said "You saved $38.99". The store
 * reversed the code 5.6 s after applying it, about 5.9 s after our verdict.
 *
 * So before a credit becomes a saving on the card, a "worked" report or a
 * saved box, the total and the order's named code are read again. The full
 * window covers that timeline with room to spare, and is spent only on a $0
 * total or a drop of at least CARAMEL_SETTLE_LARGE_DROP of the total: an
 * ordinary drop gets the short window, so most stores wait about a second
 * more. A reversal must show on two reads in a row, so a summary caught
 * mid-redraw is not taken for one; the window can run one read long for that. */
export const CARAMEL_SETTLE_FULL_MS = 8000
export const CARAMEL_SETTLE_SHORT_MS = 1000
export const CARAMEL_SETTLE_READ_MS = 500
export const CARAMEL_SETTLE_LARGE_DROP = 0.5
// How long a run that found nothing waits before its last look (T-11601).
const CARAMEL_LAST_LOOK_MS = 1000

// How long a credit from `from` down to `total` is held (see above).
export function caramelSettleWindowMs(from, total) {
    if (!Number.isFinite(from) || !Number.isFinite(total)) {
        return CARAMEL_SETTLE_SHORT_MS
    }
    if (total <= 0) return CARAMEL_SETTLE_FULL_MS
    return from > 0 && (from - total) / from >= CARAMEL_SETTLE_LARGE_DROP
        ? CARAMEL_SETTLE_FULL_MS
        : CARAMEL_SETTLE_SHORT_MS
}

/* Does a credited code still stand once the store has settled?
 *
 * `read()` (may be async) returns { total, named }: the total read the same way
 * the attempt read it (NaN when it cannot be read), and whether the order still
 * names the code. Null means nothing could be read this time. The drop is gone
 * when the total is back at `from` (checked only when `checkTotal`); the code
 * is gone when the order named it at the credit (`wasNamed`) and no longer
 * does. Resolves { held, total }: with `checkTotal`, `total` is the last total
 * read while the credit stood, which is what the saving is measured from. */
/* The most one discount-link try may take, whatever its requests do: the
 * /discount/ request and the cart read each have CARAMEL_STORE_REQUEST_MS, and
 * a request that runs out of time reads the cart once more. A try still
 * running after that is given up on and reads as "learned nothing", so the
 * card can never sit on "Trying coupon x of y" (1.4.33, neweracap.com). */
export const CARAMEL_LINK_TRY_MS = 3 * CARAMEL_STORE_REQUEST_MS + 2000
// `work` with a deadline: its value, or `onLate` once `ms` have passed.
async function _caramelWithin(ms, work, onLate) {
    let timer
    try {
        return await Promise.race([
            work,
            new Promise(resolve => {
                timer = setTimeout(() => resolve(onLate()), ms)
            }),
        ])
    } finally {
        clearTimeout(timer)
    }
}

/* The window is measured on the clock, and the run gets out of it whatever the
 * reads say (1.4.33, neweracap.com, 2026-11-03).
 *
 * It used to be counted in loop turns, each a 500ms sleep plus a cart read, and
 * one read saying the drop was gone kept the loop going until a second one
 * agreed. In Chrome and Firefox the card then sat on "Trying coupon 8 of 8" for
 * three minutes and more over a $0 order (FREE), the one case that takes the
 * full window, while the cart was read at ever wider gaps: a page whose timers
 * the browser holds back stretches every turn, and an unreadable read left a
 * pending strike waiting for ever. So: the window ends at the first of the
 * clock and the turns it used to count (on a page that is not held back the
 * two agree), a strike still pending then gets at most
 * CARAMEL_SETTLE_EXTRA_READS more reads, and a credit the last reads could
 * not confirm is not claimed. */
const CARAMEL_SETTLE_EXTRA_READS = 2
export async function caramelCreditSettles({
    code,
    from,
    total,
    checkTotal,
    wasNamed,
    read,
    windowMs,
}) {
    let last = total
    let strikes = 0
    let extraReads = 0
    let turns = 0
    const started = performance.now()
    const waited = () => Math.round(performance.now() - started)
    for (; ; turns++) {
        // A cancelled run reports nothing and leaves the code where it is.
        if (globalThis._caramelCancelled) break
        if (
            waited() >= windowMs ||
            turns * CARAMEL_SETTLE_READ_MS >= windowMs
        ) {
            if (!strikes) break
            if (extraReads++ >= CARAMEL_SETTLE_EXTRA_READS) {
                log('AUTO_INSERT_CREDIT_UNCONFIRMED', {
                    code,
                    credited: total,
                    waited: waited(),
                    reason: 'last read showed the saving gone',
                })
                return { held: false, total: from }
            }
        }
        await sleep(CARAMEL_SETTLE_READ_MS)
        const now = await read()
        if (!now) continue
        const dropGone =
            checkTotal && Number.isFinite(now.total) && now.total >= from - 0.01
        const codeGone = wasNamed && !now.named
        if (dropGone || codeGone) {
            strikes++
            if (strikes >= 2) {
                log('AUTO_INSERT_CREDIT_REVERSED', {
                    code,
                    credited: total,
                    total: now.total,
                    waited: waited(),
                    reason: dropGone ? 'total back up' : 'code gone',
                })
                return { held: false, total: now.total }
            }
        } else {
            strikes = 0
            if (checkTotal && Number.isFinite(now.total)) last = now.total
        }
    }
    return { held: true, total: last }
}

/* A run the store's reload carried over that cannot go on here (no code list, no
 * promo box): the shopper's own code still goes back on. True when a card says
 * how that went. */
async function _giveBackEarly(rec) {
    if (!rec?.priceContainer) return false
    const given = await caramelGiveBackHeld({
        rec,
        tried: Object.keys(_getTriedCodes()),
        prices: () =>
            Number.isFinite(
                getPrice(rec.priceContainer, { returnLargest: true }),
            )
                ? _caramelLastOwed.slice()
                : [],
    })
    if (!given) return false
    await caramelEndRun()
    showFinalModal(
        0,
        null,
        given.message,
        false,
        caramelArrivedCodeList(given, []),
    )
    return true
}

/* Said before a run whose codes are all unproven: the shopper decides whether to
 * spend the time, or copies one. */
const NO_PROVEN_CODE_MESSAGE = 'None of these codes are confirmed to work.'

export async function startApplyingCoupons(rec, options) {
    log('=== Starting coupon flow ===')
    // The page this run looks at; a no-box card is about this page only.
    const runUrl = location.href
    // A resumed run is the SAME click continuing on a new page, so the overlay
    // says so — "Applying Coupons…" appearing on its own after a reload reads
    // like the extension started itself.
    const resumed = !!options?.resumed
    if (!rec) {
        /* No store config (unsupported host / lookup failed). Degrade cleanly
         * instead of throwing mid-flow behind the overlay.
         *
         * "We don't have codes for this store yet" was a claim about the
         * CONFIG stated as a claim about the CATALOGUE, and the two disagree
         * for 36% of the stores we hold coupons for (sampled 2026-08-06). A
         * shopper on a store with fourteen live codes was told we had none —
         * the one sentence that guarantees they never look again. Ask the
         * catalogue before saying anything about it. */
        let held = []
        try {
            held = _caramelCleanCodes(
                await fetchCoupons(caramelStoreHost(), '', ''),
            )
        } catch {
            // Offline or the API is down. Nothing to hand over, and no reason
            // to claim the store has no codes — the message below is about us.
            held = []
        }
        const have = Array.isArray(held) && held.length > 0
        log('AUTO_INSERT_STOP', {
            result: 'no-domain-record',
            heldCodes: have ? held.length : 0,
        })
        showFinalModal(
            0,
            null,
            have
                ? "We can't fill in the promo box on this store yet — copy a code below and paste it in at checkout."
                : "We don't have codes for this store yet.",
            false,
            have ? held : [],
        )
        return
    }
    log('AUTO_INSERT_START', { domain: rec.domain, t: performance.now() })
    globalThis._caramelCancelled = false
    const codesOnly = caramelIsCodesOnlyStore(rec.domain || caramelStoreHost())
    await showTestingModal(
        codesOnly
            ? 'Getting the codes…'
            : resumed
              ? 'Still checking codes…'
              : '',
    )

    let coupons
    try {
        coupons = await getCoupons(rec)
    } catch (e) {
        log('AUTO_INSERT_STOP', {
            result: 'coupon-fetch-failed',
            error: String(e),
            t: performance.now(),
        })
        if (resumed && (await _giveBackEarly(rec))) return
        showFinalModal(
            0,
            null,
            "Couldn't load codes right now — give it another go in a moment.",
        )
        return
    }
    if (!Array.isArray(coupons) || !coupons.length) {
        log('AUTO_INSERT_STOP', { result: 'no-coupons', t: performance.now() })
        if (resumed && (await _giveBackEarly(rec))) return
        showFinalModal(
            0,
            null,
            "No codes for this store just yet — we're working on it.",
        )
        return
    }

    // A store whose codes we show but never try (caramelIsCodesOnlyStore:
    // Amazon's seller/product codes, which never won a shopper try). The shopper
    // gets the list to copy straight away instead of a minute of failed tries.
    if (codesOnly) {
        log('AUTO_INSERT_STOP', {
            result: 'codes-only-store',
            heldCodes: coupons.length,
            t: performance.now(),
        })
        showFinalModal(
            0,
            null,
            "Codes on this store only work for specific products, so we don't try them automatically. Copy one below if it matches your item.",
            false,
            coupons,
        )
        return
    }

    const _cartNow = await probeCartJson()
    // A resumed run only notes the cart; a click on a changed cart starts over.
    await caramelForgetTriedOnNewCart(_cartNow, !!resumed)

    // Skip codes this tab already tried recently (navigation-type applies
    // reload the page mid-loop; without this a re-run restarts from code #1).
    const _tried = _getTriedCodes()
    const _untried = coupons.filter(c => !(c.code in _tried))
    if (_untried.length < coupons.length) {
        log('AUTO_INSERT_SKIP_TRIED', {
            skipped: coupons.length - _untried.length,
        })
    }
    // A link run the store reloaded under may have tried every code already:
    // what is left is putting its best back on and the card (T-13322).
    if (!_untried.length && !options?.linkCarry) {
        log('AUTO_INSERT_STOP', { result: 'all-tried', t: performance.now() })
        // One of them may save by now: a code sent below its minimum stays on
        // the cart, and the store switches it on when the cart grows (naadam.co
        // at $100, 2026-12-26). It leaves the copy list, as above.
        const on = _existingCartDiscount(_cartNow)
        showFinalModal(
            0,
            null,
            on
                ? `${on.code} is already applied and saving you ${on.amountText} — we already tried the other codes here.`
                : 'We already tried these codes on this page — copy one below to use manually, or check back later for fresh codes.',
            false,
            on
                ? coupons.filter(c => String(c.code).toUpperCase() !== on.code)
                : coupons,
        )
        return
    }
    // On a resumed run the codes skipped here were tried on the pages before
    // this one, so the counter carries on from them ("2 of 8", not "1 of 7"
    // again after every reload).
    const priorTries = resumed ? coupons.length - _untried.length : 0

    // None of these codes is proven (the popup's badge rule): say so and let the
    // shopper decide before anything is tried. Asked once: not on a run carrying
    // on after a reload, and not where this tab already tried codes here.
    const askFirst =
        !resumed &&
        !options?.unprovenAgreed &&
        _untried.length === coupons.length &&
        caramelNoneProven(coupons)
    const sayNoneProven = () => {
        log('AUTO_INSERT_STOP', {
            result: 'none-proven',
            heldCodes: coupons.length,
            t: performance.now(),
        })
        showFinalModal(0, null, NO_PROVEN_CODE_MESSAGE, false, coupons, () => {
            startApplyingCoupons(rec, { unprovenAgreed: true }).catch(err => {
                // A throw mid-flow must never leave the overlay trapping the page.
                logError('apply flow error', err)
                hideTestingModal()
            })
        })
    }
    coupons = _untried

    // Discount-link strategy first when the platform capability is present
    // (see probeCartJson). On these checkouts the DOM form is deaf to
    // synthetic events, while the link path is fast (~0.5s/code, no page
    // freeze), measurable (live totals), and works even when the coupon UI
    // lives behind an untrusted-click gate.
    /* A link run the store's own reload cut short carries on here from what it
     * knew (T-13322, dom-utils.js caramelHoldLinkRun): the total it started
     * from, its best code so far, the shopper's own code, and where it was in
     * its list. The cart on this page already carries a code we probed, so
     * reading the start or the shopper's code off it would call our own code
     * theirs. A cart whose items changed since is a different cart: no carry. */
    const carry =
        options?.linkCarry && _cartNow?.item_count === options.linkCarry.items
            ? options.linkCarry
            : null
    const _cart0 = carry ? { ..._cartNow, total_price: carry.base } : _cartNow
    if (_cart0 && _cart0.item_count > 0) {
        if (askFirst) return sayNoneProven()
        try {
            log('AUTO_INSERT_STRATEGY', {
                via: 'discount-link',
                total: _cart0.total_price,
                carried: carry ? carry.next : null,
            })
            /* Try them best-first, and keep the BEST result rather than the first
             * one that moves anything.
             *
             * The loop used to stop at the first code that beat the baseline by any
             * amount. On personalabs.com (2026-08-06) that took $1.35 on a $135
             * cart and declared "Savings Found", while flash35 — in the same list —
             * gave $47.25 by hand seconds later on the identical cart. The pill
             * promises "the best code"; this is what makes that sentence true.
             *
             * Affordable only here: each probe is a ~0.5s network call whose result
             * is the cart's real total, so the comparison is measured rather than
             * guessed. The DOM path still stops at its first win, because there each
             * attempt costs ~10s and removing a working code to shop around risks
             * ending with nothing.
             *
             * The winner may be the discount the shopper ARRIVED with: probing
             * replaces whatever is on the cart, so a code of theirs that beats
             * everything we hold has to be put back at the end, by name.
             */
            const linkCodes = carry
                ? carry.planned
                : caramelCapUnprovenBehindProof(
                      caramelCapKeepsFailing(
                          caramelRankByValue(coupons, _cart0.total_price),
                      ),
                  ).slice(0, 8)
            const arrivedWith = carry
                ? carry.arrivedWith
                : _existingCartDiscount(_cart0)
            let bestTotal = carry ? carry.bestTotal : _cart0.total_price
            let bestCode = carry ? carry.bestCode : null
            let bestId = carry ? carry.bestId : null
            let bestCurrency = carry?.currency || _cart0.currency
            // Probes whose cart total we actually read back, and whether any total
            // fell only because the cart held nothing to discount. Together they
            // decide whether the no-win card may say "none lowered your total".
            let measuredProbes = carry ? carry.measured : 0
            let sawHollowDrop = carry ? carry.sawHollowDrop : false
            // The cart as our last probe left it.
            let cartAfter = null
            // What the page the store's own reload puts up needs to carry on from
            // `next` (T-13322). Rewritten before each try, so a reload in the
            // middle of one tries that code again rather than skipping it.
            const holdRun = next =>
                caramelHoldLinkRun({
                    base: _cart0.total_price,
                    items: _cart0.item_count,
                    planned: linkCodes.map(c => ({
                        code: c.code,
                        id: c.id ?? null,
                    })),
                    next,
                    bestCode,
                    bestId,
                    bestTotal,
                    currency: bestCurrency,
                    arrivedWith,
                    measured: measuredProbes,
                    sawHollowDrop,
                    resumed: !!carry,
                })
            // Their own code is off and would not go back on: say so, theirs first.
            const sayTheirsIsOff = (theirs, more = '') =>
                showFinalModal(
                    0,
                    null,
                    `We couldn't put your ${theirs} back on the cart — paste it in at checkout to get that discount again.${more}`,
                    false,
                    [
                        _caramelOwnCodeRow(theirs),
                        ...caramelSinkTriedCodes(
                            coupons.filter(
                                c => String(c.code).toUpperCase() !== theirs,
                            ),
                        ),
                    ],
                )
            for (let i = carry ? carry.next : 0; i < linkCodes.length; i++) {
                await holdRun(i)
                if (globalThis._caramelCancelled) {
                    // Stopping mid-probe leaves whichever code we tried last on the
                    // cart. If the shopper had their own, hand it back before we
                    // go — via the cart-aware put, because if their code is still
                    // live here then a bare re-send is what would remove it.
                    const kept = arrivedWith
                        ? await _caramelRestoreArrivedDiscount(arrivedWith)
                        : null
                    log('AUTO_INSERT_STOP', {
                        result: 'cancelled',
                        restored: kept ? kept.code : null,
                        t: performance.now(),
                    })
                    /* A stopped run says nothing, with one exception: theirs
                     * would not go back on and the same cart costs more than
                     * before. Nothing else would tell them. */
                    const left =
                        arrivedWith && !kept ? await probeCartJson() : null
                    if (
                        left?.item_count === _cart0.item_count &&
                        left.total_price > _cart0.total_price
                    )
                        sayTheirsIsOff(arrivedWith.code)
                    return
                }
                const { code } = linkCodes[i]
                await updateTestingModal(i + 1, linkCodes.length, code)
                _markTriedCode(code)
                const after = await _caramelWithin(
                    CARAMEL_LINK_TRY_MS,
                    applyViaDiscountLink(code),
                    () => {
                        log('AUTO_INSERT_TRY_CAPPED', {
                            code,
                            ms: CARAMEL_LINK_TRY_MS,
                            reason: 'try outlived its request deadlines',
                        })
                        return null
                    },
                )
                // A null result means the request failed or the cart became
                // unreadable — we learned nothing about this code, so don't leave
                // it blacklisted for the rest of the session (see _unmarkTriedCode).
                if (!after) _unmarkTriedCode(code)
                else {
                    measuredProbes++
                    cartAfter = after
                }
                if (
                    after &&
                    after.total_price < bestTotal &&
                    !_linkCartHoldsTheSaving(after, code)
                ) {
                    sawHollowDrop = true
                    log('AUTO_INSERT_DROP_ON_EMPTY_CART', {
                        code,
                        total: after.total_price,
                        items: after.item_count,
                        reason: 'the total fell because the cart holds nothing the code could discount — not a saving',
                    })
                    continue
                }
                if (after && after.total_price < bestTotal) {
                    // A code whose request ran out of time can still land on the
                    // store after we moved on (T-12600). When the cart names that
                    // code as the live one and not this one, the drop is its.
                    const owner = _linkDropOwner(after, linkCodes[i], linkCodes)
                    if (owner !== linkCodes[i]) {
                        log('AUTO_INSERT_DROP_BELONGS_TO_ANOTHER_CODE', {
                            code,
                            owner: owner.code,
                            total: after.total_price,
                        })
                    }
                    bestTotal = after.total_price
                    bestCode = owner.code
                    bestId = owner.id
                    bestCurrency = after.currency || bestCurrency
                }
            }
            // Every code is tried: a reload from here on goes straight to putting
            // the best back on and the card.
            await holdRun(linkCodes.length)
            /* The cart currently carries whichever code we probed LAST, so the
             * winner has to go back on before anyone is told about it — and what we
             * then report is what the cart says AFTER that, not what we hoped for.
             *
             * Shopping around introduced this risk and has to carry it: the re-apply
             * is one more request, and it can fail (rate limit, a code the store
             * accepts once, an expiry that lands mid-run). Reporting `bestTotal`
             * regardless would announce a saving that is no longer on the cart —
             * exactly the class of false claim the measured-total rule exists to
             * prevent, reintroduced by the fix for a different problem.
             */
            let confirmed = null
            // Kept when the re-apply loses it: this is the one code we WATCHED work,
            // and it must not disappear into the bottom of the copy list (every
            // probed code is marked tried, and the sink puts tried codes last — so
            // without this the single proven code would be the hardest one to find).
            let lostWinner = null
            let lostWinnerSave = ''
            if (bestCode) {
                // Cart-aware put, not a bare re-send: the winner was probed, so it
                // is already in the discount list, and re-sending an attached code
                // demotes it — the likeliest reading of REAPPLY_LOST below firing
                // at all. The confirmation underneath is unchanged and still
                // decides the verdict, so this can only turn a lost win into a
                // measured one.
                // Up to two tries' worth: a read, a re-send, a clear and a re-send.
                confirmed = await _caramelWithin(
                    2 * CARAMEL_LINK_TRY_MS,
                    _caramelPutCodeOnCart(bestCode),
                    () => {
                        log('AUTO_INSERT_TRY_CAPPED', {
                            code: bestCode,
                            ms: 2 * CARAMEL_LINK_TRY_MS,
                            reason: 're-apply outlived its request deadlines',
                        })
                        return null
                    },
                )
                if (
                    !confirmed ||
                    confirmed.total_price >= _cart0.total_price ||
                    !_linkCartHoldsTheSaving(confirmed, bestCode)
                ) {
                    // Nothing is riding on the cart now. Say so rather than claim a
                    // win, and let the no-win branch below hand over the codes.
                    log('AUTO_INSERT_REAPPLY_LOST', {
                        code: bestCode,
                        expected: bestTotal,
                        got: confirmed ? confirmed.total_price : null,
                        reason: 'the winning code did not go back on the cart — reporting no win rather than a saving we cannot see',
                    })
                    lostWinner = bestCode
                    lostWinnerSave = _caramelCartMoney(
                        _cart0,
                        _cart0.total_price - bestTotal,
                    )
                    bestCode = null
                    confirmed = null
                } else {
                    /* The drop is real — but is it OUR code producing it?
                     *
                     * The confirmation checks the total, not the identity, and QA
                     * caught the gap on 2 of 3 live wins (2026-08-06): the card
                     * said "Code LAYAN" while 100percentpure's cart carried
                     * `ATsxsb7x` with `LAYAN:false`, and said "26-10OFFTTWMH0"
                     * while goodr's carried `26-10OFFLNREWZ`.
                     *
                     * Those two look identical and are not, and the money says to
                     * treat them differently:
                     *
                     *   · A store that rewrites our code into a generated
                     *     single-use one (LAYAN → ATsxsb7x) is still our win, and
                     *     OUR code is the one the shopper can type again. Naming
                     *     the generated string would be accurate and useless.
                     *   · A cart honouring a DIFFERENT code WE PROBED means the
                     *     re-apply never took and that other code is doing the
                     *     work. Naming ours credits the wrong code and tells the
                     *     shopper to expect one that is not applied.
                     *
                     * Telling them apart is possible only because we know exactly
                     * what we sent. Nothing here touches the AMOUNT: that is still
                     * read off the cart, so this can correct a name, never inflate
                     * a saving. */
                    const honoured = _existingCartDiscount(confirmed)
                    const ours =
                        honoured && honoured.code !== bestCode.toUpperCase()
                            ? linkCodes.find(
                                  c =>
                                      String(c.code).toUpperCase() ===
                                      honoured.code,
                              )
                            : null
                    if (ours) {
                        log('AUTO_INSERT_REAPPLY_OTHER_CODE', {
                            named: bestCode,
                            honoured: honoured.code,
                            reason: 'the cart is honouring a different code we probed — crediting that one instead',
                        })
                        bestCode = ours.code
                        bestId = ours.id
                    }
                    if (confirmed.total_price > bestTotal) {
                        // It landed, but for less than it did on the probe. The
                        // cart is the authority; report what is actually on it.
                        log('AUTO_INSERT_REAPPLY_SMALLER', {
                            code: bestCode,
                            expected: bestTotal,
                            got: confirmed.total_price,
                        })
                    }
                }
            }
            /* The credit must still stand once the store settles (T-11366, see
             * caramelCreditSettles). Here the confirmation above is already a
             * second read of the cart, which is all the short window would add,
             * so only a $0 order or a large drop is held for the full window. */
            if (
                bestCode &&
                caramelSettleWindowMs(
                    _cart0.total_price,
                    confirmed.total_price,
                ) === CARAMEL_SETTLE_FULL_MS
            ) {
                const winner = bestCode
                const settled = await caramelCreditSettles({
                    code: winner,
                    from: _cart0.total_price,
                    total: confirmed.total_price,
                    checkTotal: true,
                    wasNamed: _linkCartNamesCode(confirmed, winner),
                    read: async () => {
                        const cart = await probeCartJson()
                        if (!cart) return null
                        return {
                            total: _linkCartHoldsTheSaving(cart, winner)
                                ? cart.total_price
                                : _cart0.total_price,
                            named: _linkCartNamesCode(cart, winner),
                        }
                    },
                    windowMs: CARAMEL_SETTLE_FULL_MS,
                })
                if (settled.held) {
                    confirmed = { ...confirmed, total_price: settled.total }
                } else {
                    // The same card as a winner that would not go back on: we
                    // watched it work, and the store did not keep it.
                    lostWinner = winner
                    lostWinnerSave = _caramelCartMoney(
                        _cart0,
                        _cart0.total_price - bestTotal,
                    )
                    bestCode = null
                    confirmed = null
                }
            }
            if (bestCode) {
                const saved = (_cart0.total_price - confirmed.total_price) / 100
                log('AUTO_INSERT_STOP', {
                    result: 'applied',
                    via: 'discount-link',
                    bestCode,
                    bestSave: saved,
                    considered: linkCodes.length,
                    t: performance.now(),
                })
                // Dispatch the "worked" trust-loop report BEFORE the reload below
                // unloads the page (the POST is already in flight by then).
                reportOutcome(bestId, 'worked')
                // Reload so the page's own UI shows the applied discount (tag + new
                // total), then re-show our result on the fresh document. The
                // background holds the handoff for this tab and origin
                // (caramelHoldAppliedWin), so it can't leak across sites and the
                // page cannot write it. Awaited: the reload ends this document.
                await caramelHoldAppliedWin({
                    code: bestCode,
                    // Carried across the reload so the fresh document can record
                    // the saving against its catalog coupon — the handoff is the
                    // only place that id still exists there.
                    id: bestId,
                    saved,
                    currency: confirmed.currency || bestCurrency,
                })
                // This reload is ours and hands over through 'applied' above:
                // it must not read as the store reloading under the run.
                await caramelClearLinkRun()
                location.reload()
                return
            }
            // What our own codes changed on the cart is not a new cart.
            await caramelForgetTriedOnNewCart(cartAfter, true)
            // Nothing we hold beat what the shopper already had. Probing MAY have
            // taken their code off — and may equally have left it untouched, which
            // is the case that used to be destroyed here. Leaving them worse off
            // than before we ran is the one outcome this flow must never produce,
            // and asserting we didn't is not the same as checking.
            const keptExisting = arrivedWith
                ? await _caramelRestoreArrivedDiscount(arrivedWith)
                : null
            // Their discount is gone and would not go back on. Everything below
            // has to read differently when this is set — most of all the sentence
            // that would otherwise tell them a dead code is saving them money.
            const lostTheirs =
                arrivedWith && !keptExisting ? arrivedWith.code : null
            log('AUTO_INSERT_STOP', {
                result: 'none',
                via: 'discount-link',
                tried: linkCodes.map(c => c.code),
                kept: keptExisting ? keptExisting.code : null,
                lostTheirs,
                t: performance.now(),
            })
            // None of the codes BEAT the baseline. That is not the same as "nothing
            // worked", and saying so when the cart already carries a discount is
            // the most dangerous thing this flow can tell a user.
            //
            // Seen twice on real stores (2026-08-05), both with the discount
            // printed on screen behind our own modal: goodr.com holding
            // BOLDERBOULDER15 at -$8.00, and 1thrive.com holding JESS20 at -$20.00
            // that WE had just won. In both cases the modal read "Auto-apply didn't
            // stick this time. Copy a code and paste it in the store's promo box"
            // and offered the already-applied code as the first thing to copy.
            // Following that advice is what actually costs the money: pasting
            // another code into a Shopify promo box REPLACES the live one. The tool
            // never dropped the discount itself — it just told the user to.
            /* A code we watched work, that then wouldn't stay on. Lead with it.
             *
             * It is the single most useful thing on this card — we measured it — and
             * the default ordering would bury it: every probed code is marked tried,
             * and the sink deliberately puts tried codes last. So it goes first, by
             * name, with the amount it produced, and the shopper is told plainly
             * what happened rather than being handed a silent list. */
            if (lostWinner) {
                const first = coupons.filter(
                    c =>
                        String(c.code).toUpperCase() ===
                        lostWinner.toUpperCase(),
                )
                const rest = coupons.filter(
                    c =>
                        String(c.code).toUpperCase() !==
                        lostWinner.toUpperCase(),
                )
                const theirs = keptExisting
                    ? keptExisting.restored
                        ? ` We've put your ${keptExisting.code} back on the cart.`
                        : ` Your ${keptExisting.code} is still on the cart.`
                    : lostTheirs
                      ? ` Your own ${lostTheirs} came off while we were testing and the store wouldn't take it back — it's in the list too.`
                      : ''
                showFinalModal(
                    0,
                    null,
                    `${lostWinner} took ${lostWinnerSave} off when we tested it, but the store wouldn't keep it on your cart.${theirs} It's first in the list below — worth pasting in by hand.`,
                    false,
                    [
                        ...first,
                        ...(lostTheirs ? [_caramelOwnCodeRow(lostTheirs)] : []),
                        ...caramelSinkTriedCodes(rest),
                    ],
                )
                return
            }
            if (keptExisting) {
                // Drop the live code from the copy list: re-sending a code the cart
                // already holds is measurably how you delete it, so offering it
                // would cost them the exact amount this sentence congratulates
                // them on.
                const others = coupons.filter(
                    c => String(c.code).toUpperCase() !== keptExisting.code,
                )
                showFinalModal(
                    0,
                    null,
                    `${keptExisting.code} is already applied and saving you ${keptExisting.amountText} — we checked ${linkCodes.length} other code${linkCodes.length === 1 ? '' : 's'} and none beat it.`,
                    false,
                    others,
                )
                return
            }
            if (lostTheirs) {
                /* We took their discount off and could not put it back. No version
                 * of this is good news, and the old code reached for the good-news
                 * sentence anyway. Say what happened and lead with the one code we
                 * know worked on this cart. */
                sayTheirsIsOff(
                    lostTheirs,
                    ` None of the ${linkCodes.length} code${linkCodes.length === 1 ? '' : 's'} we checked beat it.`,
                )
                return
            }
            // Genuinely no discount on the cart — hand the codes over to copy
            // instead of also grinding the (deaf) DOM form.
            //
            // Say what we measured. The default line, "Auto-apply didn't stick",
            // blames the tool; on the stores where this lands (2026-11-02:
            // bostonproper, hobbytron, purpleleafshop, shefit, vincecamuto) the
            // store's own cart marked every code we sent not applicable. Only when
            // we read the total back after EVERY probe, and none fell for a hollow
            // reason, may we say none lowered it; otherwise keep the default line
            // rather than claim a total we did not see.
            const sawEveryTotal =
                linkCodes.length > 0 &&
                measuredProbes === linkCodes.length &&
                !sawHollowDrop
            showFinalModal(
                0,
                null,
                sawEveryTotal
                    ? `We tried ${linkCodes.length} code${linkCodes.length === 1 ? '' : 's'} on your cart and none lowered your total. You can still paste one by hand.`
                    : null,
                false,
                coupons,
            )
            return
        } finally {
            // However the run ended on this page (a card, cancelled, a throw),
            // there is nothing left for a later page to carry on.
            await caramelClearLinkRun()
        }
    }

    // Nothing to discount? Say so, and don't spend the user's time or the
    // merchant's goodwill finding out.
    //
    // Observed on eddiebauer.com (2026-08-05): the prompt appeared on a cart
    // reading "Your cart is empty / Total $0.00", clicking it ran the full loop
    // for ~23 SECONDS, submitted two live codes to the merchant against zero
    // items, and then told the user to paste a code into an empty cart. From
    // the merchant's side that is indistinguishable from code-guessing traffic,
    // on every user who lands on an empty cart page. The extension's own
    // diagnosis was wrong too — it logged "no cart signal — checkout not
    // accepting injection", blaming a store that was behaving perfectly.
    //
    // Two independent signals, because the platforms differ: the cart payload
    // when probeCartJson() works (Shopify-class), and a readable total of zero
    // otherwise. `returnLargest` matters — it is the ORDER TOTAL, so a $0.00
    // reading means every number in the summary is zero, not just one line.
    // cricut.com and clarks.com already stay quiet on an empty cart, so this
    // aligns the rest of the fleet with behaviour users already get elsewhere.
    //
    // BUT the payload describes the STOREFRONT cart, and once a shopper is
    // inside the checkout it no longer describes what they are buying: Shopify
    // moves the items into the checkout session, so /cart.js on shop.<brand>.com
    // answers "0 items" for a cart that is plainly full. Measured on
    // bombas.com (2026-08-06): a $55.50 cart, one item, the store's own summary
    // reading "Total USD $70.50" one inch from our modal — and we told the
    // shopper their cart was empty and stopped, never attempting NATE, the one
    // code our own popup badges "✓ Verified" and which was worth $11.10 by hand.
    // Telling someone their full cart is empty is worse than the grind this
    // guard exists to prevent, so the payload is not consulted there.
    //
    // And neither signal may overrule the other: a claim this absolute needs
    // BOTH to be either empty or silent. Where they disagree, we simply carry
    // on and try codes, which is the recoverable mistake.
    const onCheckoutSurface =
        /\/checkouts?\//i.test(location.pathname) ||
        /^shop\./i.test(location.hostname)
    const domTotal = rec.priceContainer
        ? getPrice(rec.priceContainer, { returnLargest: true })
        : NaN
    const domSaysEmpty = Number.isFinite(domTotal) && domTotal === 0
    const domSaysFull = Number.isFinite(domTotal) && domTotal > 0
    const payloadUsable = !!_cart0 && !onCheckoutSurface
    const payloadSaysEmpty = payloadUsable && _cart0.item_count === 0
    const payloadSaysFull = !!_cart0 && _cart0.item_count > 0
    const emptyCart =
        (payloadSaysEmpty && !domSaysFull) || (domSaysEmpty && !payloadSaysFull)
    if (emptyCart) {
        log('AUTO_INSERT_STOP', { result: 'empty-cart', t: performance.now() })
        showFinalModal(
            0,
            null,
            "Your cart is empty — add something and we'll find you a code.",
        )
        return
    }
    if (askFirst) return sayNoneProven()

    // Before pretending to "try" codes, confirm the promo box is actually
    // reachable on this page. If the config's selectors don't match (stale
    // config, or the box lives on a later checkout step), say so honestly and
    // hand over the codes to copy — instead of churning through 8 codes against
    // nothing and then showing a misleading "didn't stick" message.
    // Visibility-aware: a box that exists but sits inside a collapsed
    // accordion (Magento-class carts) is as unusable as a missing one — reveal
    // it via showInput up front so the whole loop runs against a box the user
    // can actually SEE, and wait for visibility, not mere presence.
    let _box = pickBestMatch(rec.couponInput)
    if (!_box || !_isVisible(_box)) {
        // The config's own toggle first; failing that, the disclosure the page
        // itself declares around the box (see caramelDisclosureFor — most
        // configs never got a showInput, which is why phone checkouts went
        // dark). Same click, same guards, either way.
        const _toggle =
            (rec.showInput && pickBestMatch(rec.showInput, _box)) ||
            caramelDisclosureFor(_box)
        if (caramelIsForbiddenControl(_toggle)) {
            // Same refusal as the apply path: a reveal-toggle selector that
            // resolved to the checkout's own order button must never be driven.
            log('AUTO_INSERT_REFUSED_CONTROL', {
                reason: 'showInput selector resolved to an order-completing control',
            })
        } else if (_toggle) {
            _toggle.click()
            try {
                await waitForVisible(rec.couponInput, 2500)
            } catch {
                // late-bound accordion widgets can miss the first click
                _toggle.click()
                try {
                    await waitForVisible(rec.couponInput, 1500)
                } catch {
                    /* box still didn't appear */
                }
            }
            _box = pickBestMatch(rec.couponInput)
        }
    }
    // A store with no config, and no box we can see. Before handing the codes
    // over to copy, let the finder look (coupon-box-discovery.js; off unless
    // the server's couponBoxDiscovery flag is on). It returns a record aimed
    // at the box it found, or null and this page keeps its copy-the-codes
    // answer. A store with a config never runs it, even when its box is not
    // on this page: its config is the only box we act on. Never while the
    // store list is unknown either: this may be a configured store.
    let codesAtCheckout = false
    if (
        (!_box || !_isVisible(_box)) &&
        rec.caramelNoConfig === true &&
        caramelStoreListKnown() &&
        (await caramelCouponBoxDiscoveryOn())
    ) {
        // The look can take a few seconds (the server may be asked), so the
        // card says what is happening instead of sitting on "Checking…".
        setTestingModalStatus(STORE_NOT_SET_UP_STATUS)
        // A finder that did not load, or that fails, found nothing: the codes
        // to copy.
        const finder = await caramelLoadFinder()
        let found = null
        if (finder)
            try {
                found = await finder.caramelDiscoveredRecord(rec)
                // Looked on the cart and found nothing: the codes go in at
                // checkout, where the finder looks again.
                codesAtCheckout =
                    !found && finder.caramelFinderPageKind() === 'cart'
            } catch (e) {
                log('FINDER_FAILED', { error: String(e) })
            }
        if (found) {
            rec = found
            _box = pickBestMatch(rec.couponInput)
        }
    }
    if (resumed && !(_box && _isVisible(_box)) && (await _giveBackEarly(rec)))
        return
    if (!_box || !_isVisible(_box)) {
        log('AUTO_INSERT_STOP', {
            result: 'no-coupon-box',
            codesAtCheckout,
            t: performance.now(),
        })
        // Not awaited, like every card; noted once it is up.
        Promise.resolve(
            showFinalModal(
                0,
                null,
                codesAtCheckout
                    ? CODES_AT_CHECKOUT_MESSAGE
                    : "We couldn't find the promo box on this page — copy a code below and paste it where the store asks for a promo code.",
                false,
                coupons,
            ),
        ).then(() => caramelNoteNoBoxCard(runUrl))
        return
    }

    // Cap ATTEMPTS to limit runtime — but keep every fetched code for the
    // manual fallback list. Truncating the shared array meant the codes we
    // never got around to trying were also never offered to the user: on a
    // store with 20 codes, 12 of them vanished from a modal whose whole job is
    // "here are codes you can paste yourself".
    const MAX_ATTEMPTS = 8
    const allCoupons = coupons

    const hasPriceCfg = !!rec.priceContainer
    let original = hasPriceCfg
        ? getPrice(rec.priceContainer, { returnLargest: true })
        : NaN
    // Snapshot EVERY price the container held, not just the largest — the
    // saving is measured against the tightest of these (caramelBaselineFor).
    let originalPrices = hasPriceCfg ? _caramelLastPrices.slice() : []

    // Best plausible saving first, inside each proof tier the app served
    // (caramelRankByValue, the order the discount-link path already uses), and
    // only then the 8 we try. This loop ends at its first win and each try
    // costs 8-10 s, so the order decides the saving: franklinplanner kept
    // SAVE10 (-$1.95) and never tried FPBDAY (-$3.90) served after it
    // (T-13318). The figure the shopper sees is still measured off their cart.
    // Then at most MAX_KEEPS_FAILING_TRIES of the codes shoppers keep reporting
    // as failing (never a proven one); the rest stay in allCoupons for the
    // copy list (caramelCapKeepsFailing). And when a proven code leads, at most
    // MAX_UNPROVEN_TRIES_BEHIND_PROOF unproven ones (caramelCapUnprovenBehindProof).
    coupons = caramelCapUnprovenBehindProof(
        caramelCapKeepsFailing(
            caramelRankByValue(
                coupons,
                Number.isFinite(original) ? Math.round(original * 100) : NaN,
            ),
        ),
    )
    if (coupons.length > MAX_ATTEMPTS) coupons = coupons.slice(0, MAX_ATTEMPTS)

    // From here on a submit may navigate, which ends this document mid-loop.
    // Opening the run record now is what lets the next page pick the loop back
    // up instead of leaving the shopper to click the pill again per code (see
    // caramelBeginRun). Deliberately NOT opened on the discount-link path
    // above: that one measures every code on this page and never hands off.
    await caramelBeginRun()

    /* Was a discount already on this cart before we touched it?
     *
     * Two separate failures, one snapshot. The cleanup between codes clicks a
     * remove button, and on a cart that already carried the shopper's OWN code
     * it could take that away instead of ours — money removed by an action they
     * never asked for. And the closing message told a shopper whose cart was
     * already discounted that "auto-apply didn't stick", then offered codes to
     * paste, which on many checkouts REPLACES the live discount. The
     * discount-link path already learned this lesson against real carts
     * (goodr -$8.00, 1thrive -$20.00); this is the same honesty for the path
     * that drives the form. */
    // On a resumed run the applied row may be one of ours, so what the cart
    // arrived with comes from the page the shopper clicked on, prices included.
    const held = resumed ? await caramelHeldArrived() : null
    const seen = resumed ? null : caramelReadArrived(rec)
    const preExistingDiscount =
        !!held ||
        !!seen?.entered ||
        qAll(findAppliedSelector(rec)).some(el => _isVisible(el))
    if (!resumed) await caramelForgetArrived()
    let arrived = held
    if (held?.prices.length) {
        original = Math.max(...held.prices)
        originalPrices = held.prices
    } else if (preExistingDiscount && !resumed) {
        const { entered, code, maybe } = seen
        // From here on the order is judged by what is paid, without the amounts
        // that say what came off ("Discount -$20.00", "You saved $120.00").
        if (hasPriceCfg && Number.isFinite(original)) {
            getPrice(rec.priceContainer, { returnLargest: true })
            originalPrices = _caramelLastOwed.slice()
            original = Math.max(...originalPrices)
        }
        arrived = { code, maybe, prices: originalPrices }
        const kept = await caramelHoldArrived(arrived)
        /* A code we could not put back is a code we must not push out: no name,
         * no total to judge by, or a box the finder picked (a page the store
         * reloads would have to find it again). */
        if (
            entered &&
            !(code && originalPrices.length && !rec.caramelFound && kept)
        ) {
            log('AUTO_INSERT_ARRIVED_CODE_LEFT_ALONE', {
                named: !!code,
                total: originalPrices.length > 0,
                finder: !!rec.caramelFound,
            })
            await caramelForgetArrived()
            await caramelEndRun()
            showFinalModal(
                0,
                null,
                "Your cart already has a code on it. We couldn't be sure of putting it back, so we didn't try ours. Pasting another may replace what you've got, so only swap if you want to.",
                false,
                caramelSinkTriedCodes(allCoupons),
            )
            return
        }
    }
    const pricesNow = () => {
        if (!hasPriceCfg) return []
        const total = getPrice(rec.priceContainer, { returnLargest: true })
        return Number.isFinite(total) ? _caramelLastOwed.slice() : []
    }
    // Is this no better than what the shopper came with? A total we cannot judge
    // counts as no better when it is their own code that ours may have pushed out.
    let unsure = !!held?.unsure
    // The best of ours that was taken off again, and what the order cost with it.
    let withdrawn = null
    const noBetter = () => {
        if (!arrived) return false
        const now = pricesNow()
        const move = caramelPriceMove(arrived.prices, now)
        const unclear =
            move === null &&
            (!!arrived.code || (now.length > 0 && arrived.prices.length > 0))
        if (unclear) unsure = true
        // A code that only equals what they came with ends no search.
        return move === 1 || unclear || (move === 0 && now.length > 0)
    }
    // Typing a live code in again is what knocks it off, and it can beat nothing.
    if (arrived?.code)
        coupons = coupons.filter(
            c => String(c.code).toUpperCase() !== arrived.code.toUpperCase(),
        )
    if (preExistingDiscount) {
        log('AUTO_INSERT_PRE_EXISTING_DISCOUNT', {
            reason: 'the cart already showed an applied discount before this run',
        })
    }
    let bestSave = 0
    // Set when a code demonstrably worked but the measured amount was not
    // believable (see the plausibility gate below) — keeps the "needs a minimum
    // spend" copy off a cart whose total DID move.
    let bestSaveUnmeasurable = false
    let bestCode = null
    let bestId = null // coupon id paired with bestCode, for the trust-loop report
    let lastStoreReason = null // last real error text the store showed us
    // Every coupon the store refused in its own words → that refusal, in the
    // order tried. A run that ends with no win reports each of them to the trust
    // loop; reporting only the last one left the other refused codes ranked
    // first for the next shopper (funko.com, 2026-11-03: 8 refused, 1 reported).
    const storeRejections = new Map()
    const triedCodes = []
    // Each failed code, whether it can still be on the order (not taken off,
    // not refused in the store's words), and whether the total had already
    // left the starting total when it was submitted (T-10544, below).
    const failedTries = []
    let lastVerdictTotal = original
    // Codes the store turned down IN ITS OWN WORDS. The manual fallback sinks
    // these below the untried ones so we never lead with codes the user just
    // watched fail. Only real rejection text counts — a timeout or a silent
    // checkout says nothing about the code.
    const rejectedCodes = new Set()
    // Pattern-based early-exit: if the checkout gives ZERO feedback (no applied
    // row, no error text) for the first couple of codes, it isn't accepting our
    // injected input at all — stop probing instead of freezing the page ~10s ×
    // every code. Checks DOM *signals*, never the config's content.
    const EARLY_PROBE = 2
    let sawSignal = false
    let loggedUnobservable = false

    // Could we SEE an outcome on this page even if one happened?
    //
    // The early exit below reads "no signal after 2 codes" as "this checkout is
    // ignoring our input". That is only a fair reading if we were in a position
    // to notice a signal in the first place. On a store whose config has no
    // priceContainer (or one that no longer matches), every attempt measures
    // newTotal = NaN, no success/error element exists to watch, and the run
    // quits after 2 of 20 codes blaming the store.
    //
    // Measured on bombas.com (QA sweep 2026-08-05): it gave up after DRESSED20
    // and FITZ with "checkout not accepting injection", and the code NATE —
    // 4th in its own list, badged "Verified" in its own popup — was then
    // applied BY HAND in the same field seconds later for a real -$11.10. The
    // checkout was accepting injection perfectly well; we simply could not read
    // the result and blamed the store for our own blindness.
    //
    // So blindness must not masquerade as evidence. When no observation channel
    // works here, keep going — the wall-clock budget above is the backstop that
    // stops this becoming an unbounded grind — and log a reason that names OUR
    // limitation, so nothing downstream scores a working store as broken.
    const canObserveOutcome = () => {
        if (
            rec.priceContainer &&
            Number.isFinite(
                getPrice(rec.priceContainer, { returnLargest: true }),
            )
        )
            return true
        for (const sel of [rec.successIndicator, rec.errorIndicator])
            if (sel && qAll(sel).length) return true
        return false
    }

    // Wall-clock backstop. The no-signal early-exit above can't help a checkout
    // that stays *responsive* — one that hands back a real "invalid code" error
    // for every code (sawSignal=true) — so without this it would churn all 8
    // codes at ~10s each and trap the user behind the "Applying…" overlay for
    // 80-100s. Once this budget is spent with nothing applied, stop and hand the
    // remaining codes over to copy. A VALID code still wins instantly (success
    // breaks the loop below), so this only ever trims trailing *failing* tries.
    // Time-based, never store-specific.
    //
    // The first FLOW_MIN_TRIES codes are always tried, however long they take
    // (T-9105): on a slow machine one refusal alone can outrun the budget, and
    // bumbleandbumble.com (2026-10-26) then never tried TEXT15, the second of
    // two codes and the one that took $5.40 off. The budget trims a long tail
    // of failures; it must not decide a short list.
    const FLOW_BUDGET_MS = 35000
    const FLOW_MIN_TRIES = 3
    // How long a page that has started to leave is given to actually go.
    // 4inkjets.com took 4 s from its coupon POST to the reloaded page; a store
    // that has not gone after this long cancelled the navigation.
    const PAGE_LEAVE_GRACE_MS = 20000
    const loopStart = performance.now()
    // Read like applyCoupon does: the number that MOVED, so a static MSRP or
    // fee in the price box can't hide a drop.
    const movedTotalNow = () => {
        const largest = getPrice(rec.priceContainer, { returnLargest: true })
        const moved = (arrived ? _caramelLastOwed : _caramelLastPrices).filter(
            p => !isNaN(p) && p < original && !originalPrices.includes(p),
        )
        return moved.length ? Math.max(...moved) : largest
    }
    // The order total as the settle check reads it, NaN when none can be read.
    const orderTotalNow = code => {
        const t = rec.caramelFound ? _caramelFinderTotalAfter(rec, code) : NaN
        return Number.isFinite(t) ? t : hasPriceCfg ? movedTotalNow() : NaN
    }
    // Codes the order named before we typed any: never ours to credit
    // (T-11601). And codes the store took that moved a readable total by
    // nothing (AUTO_INSERT_ZERO_EFFECT): never the cause of a later drop.
    const namedAtStart = new Set(
        coupons.map(c => c.code).filter(c => caramelCodeOnOrder(rec, [c])),
    )
    const acceptedFlat = new Set()

    // A store whose submit navigates may send it late (T-9245, see
    // caramelWatchPageLeaving): once this page is leaving, the code in flight
    // and the rest of the run belong to the page it loads.
    const leaving = caramelWatchPageLeaving()
    // The last attempt made on this page. Its pending-submit record is cleared
    // once the attempt returns, so a navigation that starts AFTER that (the
    // store's POST arriving late) writes it again for the page it loads.
    let lastAttempt = null
    const holdForNavigation = async ({ recordHeld }) => {
        log('AUTO_INSERT_PAGE_LEAVING', {
            code: lastAttempt?.code ?? null,
            t: performance.now(),
        })
        if (lastAttempt && !recordHeld)
            await caramelMarkPendingSubmit(
                lastAttempt.code,
                lastAttempt.id,
                originalPrices,
                lastAttempt.finder,
            )
        await sleep(PAGE_LEAVE_GRACE_MS)
        // Still here: the navigation was cancelled. Carry on as before.
        log('AUTO_INSERT_PAGE_STAYED', { code: lastAttempt?.code ?? null })
        leaving.reset()
        await caramelClearPendingSubmit()
    }

    for (let i = 0; i < coupons.length; i++) {
        if (globalThis._caramelCancelled) break
        if (leaving.isLeaving()) await holdForNavigation({ recordHeld: false })
        if (
            !bestCode &&
            i >= FLOW_MIN_TRIES &&
            performance.now() - loopStart > FLOW_BUDGET_MS
        ) {
            log('AUTO_INSERT_TIME_BUDGET', {
                tried: i,
                elapsed: performance.now() - loopStart,
            })
            break
        }
        const { code } = coupons[i]
        triedCodes.push(code)
        await updateTestingModal(
            priorTries + i + 1,
            priorTries + coupons.length,
            code,
        )

        _markTriedCode(code)
        // Written BEFORE the submit, because a submit that navigates never
        // comes back here (see caramelMarkPendingSubmit). Cleared immediately
        // after, so a normal attempt leaves nothing for the next page to read.
        lastAttempt = {
            code,
            id: coupons[i].id,
            finder:
                rec.caramelFound === true
                    ? {
                          kind: rec.caramelTotalKind || 'total',
                          label: rec.caramelTotalLabel,
                          rows: rec.caramelTotalRows,
                      }
                    : false,
        }
        await caramelMarkPendingSubmit(
            code,
            lastAttempt.id,
            originalPrices,
            lastAttempt.finder,
        )
        const res = await applyCoupon(code, rec)
        const totalAtSubmit = lastVerdictTotal
        lastVerdictTotal = res.newTotal
        // The store's submit is taking this page away: this code's answer is on
        // the page it loads, which reads the record we are still holding.
        if (leaving.isLeaving()) await holdForNavigation({ recordHeld: true })
        await caramelClearPendingSubmit()

        // Did this attempt prove ANYTHING about this code? An applied row, the
        // store's own error text, or a total we could actually read all count.
        // None of them means we learned nothing — most often because the config
        // has no usable priceContainer, or the cart is empty so no total can
        // move — and a code we never really tested must not stay blacklisted
        // for the rest of the session. See _unmarkTriedCode for the two live
        // cases ($11.25 and $11.10) this cost real users.
        //
        // "The store's own error text" means text we can attribute to THIS
        // attempt. A label that was already on the page (see errorIsNew) proves
        // nothing about the code, so it must not be what keeps the code
        // blacklisted out of the copy list for the rest of the session.
        const saidSomething = !!res.errorMsg && !!res.errorIsNew
        if (
            !res.committed &&
            !saidSomething &&
            !Number.isFinite(res.newTotal)
        ) {
            _unmarkTriedCode(code)
        }

        /* A code refused because a discount is already on the order, over a
         * total below the one the run started from: an earlier code landed
         * after its own wait, and that earlier code is the win (T-10544).
         *
         * neweracap.com (2026-10-30): the order carried -$38.99 from an
         * earlier code, the next one was refused "couldn't be used with your
         * existing discounts", its drop was rightly not its own
         * (AUTO_INSERT_DROP_BESIDE_REFUSAL), and the card said nothing worked.
         * kipling-usa.com and oofos.com showed it too; CARAMEL_REDRAW_WAIT_MS
         * (T-10533) covers most stores, this covers the slower ones.
         *
         * The code credited is the one the order names (a Shopify reduction
         * tag or an applied row, matched exactly), else, on a cart that
         * arrived without a discount, the last failed code that can still be
         * on the order and was submitted while the total still read the
         * starting total. The total must hold for two reads; a zero total
         * counts only when the order names the code. Nothing else in the loop
         * credits a code: a total that dropped with no such refusal, or beside
         * a plain "invalid code", is left as it was (the last look after the
         * loop credits only a named code, or a drop after the last code). */
        let landed = null
        if (
            !res.success &&
            hasPriceCfg &&
            !isNaN(original) &&
            res.errorIsNew &&
            caramelRefusedForExistingDiscount(res.errorMsg)
        ) {
            const totalNow = () => {
                const t = rec.caramelFound
                    ? caramelLoadedFinder()?.caramelFinderTotalNow(rec)
                    : NaN
                return Number.isFinite(t) ? t : movedTotalNow()
            }
            const first = totalNow()
            await sleep(500)
            const cur = totalNow()
            const named = caramelCodeOnOrder(rec, triedCodes.slice(0, -1))
            let candidate = named ? coupons.find(c => c.code === named) : null
            // The last such code wins: failedTries is in submission order.
            if (!named && !preExistingDiscount)
                for (const t of failedTries)
                    if (t.onOrder && !(t.totalAtSubmit < original - 0.01))
                        candidate = t
            if (
                candidate &&
                Math.abs(cur - first) < 0.01 &&
                cur < original - 0.01 &&
                (cur > 0 || named)
            ) {
                log('AUTO_INSERT_LATE_CODE_CREDITED', {
                    code: candidate.code,
                    refused: code,
                    total: cur,
                    named: !!named,
                    reason: 'an earlier code landed late',
                })
                landed = candidate
                res.success = true
                res.newTotal = cur
            }
        }

        // Late-total safety net: some checkouts (erincondren-class) flash their
        // error region a beat BEFORE the order total re-renders, so applyCoupon
        // can measure "no drop" and rule a code failed even though it actually
        // stuck. Left uncaught, that applied-but-unrecognised coupon then
        // poisons every later attempt (whose baseline is now the discounted
        // price) and the run ends "nothing applied" while a discount sits on
        // the cart. So: if a coupon row is now showing, poll briefly for the
        // LIVE total to fall below the cart's ORIGINAL total; if it does, this
        // code really worked — credit it and stop. Gated on an applied row +
        // price config, so invalid codes (no row) add no time.
        if (!res.success && hasPriceCfg && !isNaN(original)) {
            const appliedNow = () =>
                qAll(findAppliedSelector(rec)).some(
                    el => _isVisible(el) && !caramelRowReadsRejected(el),
                )
            if (appliedNow()) {
                for (let t = 0; t < 4; t++) {
                    await sleep(400)
                    const cur = getPrice(rec.priceContainer, {
                        returnLargest: true,
                    })
                    if (!isNaN(cur) && cur < original - 0.01) {
                        res.success = true
                        res.newTotal = cur
                        res.committed = true
                        break
                    }
                }
            }
        }

        /* A code the store ACCEPTED that took nothing off a total we can read
         * is not the win that ends the run (T-9443).
         *
         * cbd.co (WooCommerce, 1.4.21, 2026-10-27): the store applied 15MORE
         * ("Coupon: 15more -US$0.00") and showed its success message, the run
         * stopped at the first success, and seven codes were never tried. So
         * while codes remain: give the total a moment to re-render (a late total
         * must never cost a working code), and if it still reads the same as a
         * price the cart showed before, take the code back off and try the next
         * one. On the last code it stays, and the end card says what we saw. */
        if (
            res.success &&
            hasPriceCfg &&
            i < coupons.length - 1 &&
            Number.isFinite(res.newTotal)
        ) {
            const movedNothing = () => {
                const baseline = caramelBaselineFor(
                    res.newTotal,
                    originalPrices,
                )
                return !isNaN(baseline) && !(baseline - res.newTotal > 0)
            }
            for (let t = 0; t < 4 && movedNothing(); t++) {
                await sleep(400)
                const cur = movedTotalNow()
                if (Number.isFinite(cur)) res.newTotal = cur
            }
            if (movedNothing()) {
                log('AUTO_INSERT_ZERO_EFFECT', {
                    code,
                    total: res.newTotal,
                    reason: 'the store accepted the code but the total did not change — trying the next code',
                })
                acceptedFlat.add(code)
                await removeAppliedCoupon(rec, {
                    code,
                    hadPreExisting: preExistingDiscount,
                })
                sawSignal = true
                await waitUntilReady(rec)
                await sleep(160)
                continue
            }
        }

        // Took something off, but the shopper still pays more than when they
        // pressed the button: the store swapped their better code for this one.
        if (res.success && noBetter()) {
            log('AUTO_INSERT_WORSE_THAN_ARRIVED', { code })
            res.success = false
            res.committed = true
            landed = null
        }

        // The number that says what came off is not the total.
        if (
            res.success &&
            arrived &&
            !rec.caramelFound &&
            caramelPriceMove(arrived.prices, pricesNow()) === -1
        )
            res.newTotal = movedTotalNow()

        // The credit must still stand once the store settles (T-11366, see
        // caramelCreditSettles): nothing below, the box save, the "worked"
        // report or the card, runs for a code the store took back.
        if (res.success) {
            const credited = landed ? landed.code : code
            const from = hasPriceCfg
                ? caramelBaselineFor(res.newTotal, originalPrices)
                : NaN
            const checkTotal =
                Number.isFinite(res.newTotal) &&
                Number.isFinite(from) &&
                res.newTotal < from - 0.01
            const wasNamed = !!caramelCodeOnOrder(rec, [credited])
            if (checkTotal || wasNamed) {
                const settled = await caramelCreditSettles({
                    code: credited,
                    from,
                    total: res.newTotal,
                    checkTotal,
                    wasNamed,
                    read: () => {
                        const t = rec.caramelFound
                            ? _caramelFinderTotalAfter(rec, credited)
                            : NaN
                        return {
                            total: Number.isFinite(t)
                                ? t
                                : hasPriceCfg
                                  ? movedTotalNow()
                                  : NaN,
                            named: !!caramelCodeOnOrder(rec, [credited]),
                        }
                    },
                    windowMs: caramelSettleWindowMs(from, res.newTotal),
                })
                if (settled.held) {
                    res.newTotal = settled.total
                } else {
                    // The store took it back: a failed attempt like any other,
                    // and the loop goes on to the next code.
                    res.success = false
                    res.newTotal = settled.total
                    lastVerdictTotal = settled.total
                    landed = null
                }
            }
        }

        // The total dropped through a box the finder found on a store with no
        // config, and stayed down: that box is saved as the store's config
        // (coupon-box-discovery.js; a no-op for any other box).
        if (res.success) caramelLoadedFinder()?.caramelFinderConfirmed(rec)

        if (res.success) {
            // Real success — keep this code applied, stop here.
            // Measure against the most conservative baseline the page supports
            // rather than the largest number in the container. A config's
            // price selector is routinely too broad — it catches an MSRP
            // strikethrough or a "save up to $500" banner alongside the real
            // total — and `original - newTotal` would then invent a headline
            // figure the user never received. caramelBaselineFor picks the
            // smallest price seen that is still >= the new total, which can
            // never overstate the discount. NaN (nothing qualifies, e.g. the
            // total went UP) means claim no figure at all.
            const baseline = hasPriceCfg
                ? caramelBaselineFor(res.newTotal, originalPrices)
                : NaN
            const diff =
                hasPriceCfg && !isNaN(res.newTotal) && !isNaN(baseline)
                    ? baseline - res.newTotal
                    : 0
            const believable = diff > 0
            if (hasPriceCfg && !isNaN(original) && baseline !== original) {
                log('AUTO_INSERT_BASELINE_NARROWED', {
                    code,
                    largestSeen: original,
                    baselineUsed: baseline,
                    newTotal: res.newTotal,
                    reason: 'price container held more than one number — used the tightest defensible baseline',
                })
            }
            bestCode = landed ? landed.code : code
            bestId = landed ? landed.id : coupons[i].id
            log(
                `✓ ${bestCode} saved ${diff || '(unknown — no priceContainer)'}`,
            )
            bestSave = believable ? diff : 0
            // Worked, but no defensible baseline existed (the total didn't drop
            // below anything the container showed). Don't invent a number — and
            // don't blame a minimum spend either.
            bestSaveUnmeasurable =
                hasPriceCfg && !isNaN(res.newTotal) && isNaN(baseline)
            break
        }

        /* The order names this code as applied and no total can weigh it
         * (T-11601). gant.co.uk (SFCC, no config, 2026-10-31): GB14 folded the
         * box away behind "GB14 ... Remove" and a -£10 line, the attempt read
         * nothing, and the run typed six more codes into a box that was gone.
         * Stop here: the last look after the loop credits it once it holds. */
        if (
            !namedAtStart.has(code) &&
            !(
                Number.isFinite(original) &&
                Number.isFinite(orderTotalNow(code))
            ) &&
            caramelCodeOnOrder(rec, [code])
        ) {
            log('AUTO_INSERT_NAMED_UNMEASURED', {
                code,
                reason: 'the order shows this code applied and no total can be read — stopping here',
            })
            break
        }

        // Apply FAILED. Decide what cleanup is needed before next attempt:
        //   - If the cart visibly accepted the code (`committed`) but an error
        //     showed up → remove that pending coupon so the next try starts
        //     from a clean cart.
        //   - If nothing committed → just clear the input field so the next
        //     try doesn't append to leftover text.
        //   - Either way, then move on to the next code.
        log(`✗ ${code} failed`, {
            committed: res.committed,
            errorMsg: res.errorMsg,
        })
        failedTries.push({
            code,
            id: coupons[i].id,
            onOrder:
                !res.committed &&
                !res.answeredByRow &&
                !(res.errorMsg && res.errorIsNew),
            totalAtSubmit,
        })
        // Keep the store's own words (login-required, min-spend, expired…) so
        // the final modal can say the REAL reason instead of a generic line.
        //
        // `errorIsNew` is what makes “The store said” honest: text that was
        // already on the page before we submitted is the store's furniture, not
        // its answer (mango.com/ae quoted us the promo field's LABEL). All three
        // consequences hang off this one belief — the quote, the ✗ badge on the
        // code, and the 'failed' verdict we teach the trust loop — so none of
        // them may run on evidence we can't attribute to our own attempt.
        if (
            res.errorMsg &&
            typeof res.errorMsg === 'string' &&
            res.errorIsNew &&
            !/timeout/i.test(res.errorMsg)
        ) {
            lastStoreReason = caramelStoreWords(res.errorMsg)
            // Pair the reason with its coupon.
            if (coupons[i].id)
                storeRejections.set(coupons[i].id, {
                    code,
                    reason: lastStoreReason,
                })
            rejectedCodes.add(code)
        }
        // A code the store refused by listing it "NOT APPLIED" stays on the
        // cart, and blocks the next one (caramelAwaitCouponVerdict).
        if (res.committed || res.answeredByRow) {
            const prices = arrived && res.committed ? pricesNow() : []
            if (
                prices.length &&
                (!withdrawn ||
                    caramelPriceMove(withdrawn.prices, prices) === -1)
            )
                withdrawn = { code, prices }
            await removeAppliedCoupon(rec, {
                code,
                hadPreExisting: preExistingDiscount,
            })
        } else {
            const inp = pickBestMatch(rec.couponInput)
            if (inp && inp.value) {
                setInputValue(inp, '')
            }
        }
        // A committed row or an error message means the checkout IS reacting to
        // us — keep going. Zero signal after EARLY_PROBE codes means it isn't.
        // Text that was already on the page is not a reaction, so it can't hold
        // the early-exit open: that is how a dead checkout used to keep us
        // grinding all 8 codes.
        if (res.committed || (res.errorMsg && res.errorIsNew)) sawSignal = true
        if (!sawSignal && i + 1 >= EARLY_PROBE) {
            if (canObserveOutcome()) {
                log('AUTO_INSERT_EARLY_EXIT', {
                    tried: i + 1,
                    reason: 'no cart signal — checkout not accepting injection',
                    t: performance.now(),
                })
                break
            }
            // Blind, not ignored — see canObserveOutcome. Keep trying the
            // remaining codes under the wall-clock budget rather than quitting
            // on evidence we were never able to gather.
            if (!loggedUnobservable) {
                loggedUnobservable = true
                log('AUTO_INSERT_UNOBSERVABLE', {
                    tried: i + 1,
                    reason: 'cannot read this checkout (no usable price or success/error selector) — continuing rather than blaming the store',
                    t: performance.now(),
                })
            }
        }
        await waitUntilReady(rec)
        await sleep(160) // tiny visual pause between tries
    }

    // The loop finished on THIS page rather than navigating away mid-attempt,
    // so whatever happens next is a result, not a hop. Close the run before any
    // of the terminal branches below: a record left open would let an unrelated
    // later navigation resume a chain that already had its answer.
    //
    // Unless the page is leaving after all: the last submit's POST landed after
    // its attempt returned, and the page it loads is where the run goes on.
    if (leaving.isLeaving()) await holdForNavigation({ recordHeld: false })
    leaving.stop()
    await caramelEndRun()

    /* One more look at the order before the run ends with nothing (T-11601).
     *
     * The card said "Auto-apply didn't stick" over a code that was saving the
     * shopper money, on two stores for two reasons (1.4.30 and 1.4.31,
     * 2026-10-31). gant.co.uk: no total could be read, so GB14's -£10 was never
     * seen (AUTO_INSERT_NAMED_UNMEASURED above). store.franklinplanner.com
     * (BigCommerce): FPBDAY took $17.95 to $14.36 after its attempt was judged,
     * and the time budget ended the run.
     *
     * After a short wait the order is read twice. Credited, once the store has
     * settled (T-11366):
     *   · a tried code the order names, when the total fell below the starting
     *     total (and held across both reads), or when no total can weigh it —
     *     then the card names the code and claims no amount;
     *   · else, on a cart that arrived without a discount, the LAST code tried,
     *     when the total fell after its own wait: it was submitted at the
     *     starting total, the store did not answer it in words, and no code
     *     came after it to own the drop.
     * A total that did not move, a zero total the order does not explain, a
     * code the order named before we started, or a code the store took for
     * nothing (acceptedFlat) credits nothing. */
    if (!bestCode && triedCodes.length && !globalThis._caramelCancelled) {
        await sleep(CARAMEL_LAST_LOOK_MS)
        const named = caramelCodeOnOrder(
            rec,
            triedCodes.filter(
                c => !namedAtStart.has(c) && !acceptedFlat.has(c),
            ),
        )
        const first = orderTotalNow(named)
        await sleep(CARAMEL_SETTLE_READ_MS)
        const now = orderTotalNow(named)
        const weighable = Number.isFinite(original) && Number.isFinite(now)
        const dropped =
            weighable &&
            Math.abs(now - first) < 0.01 &&
            now < original - 0.01 &&
            (now > 0 || !!named)
        const last = failedTries.at(-1)
        const late = named
            ? dropped || !weighable
                ? coupons.find(c => c.code === named)
                : null
            : dropped &&
                !preExistingDiscount &&
                last?.code === triedCodes.at(-1) &&
                last.onOrder &&
                !(last.totalAtSubmit < original - 0.01)
              ? last
              : null
        if (late) {
            const from = dropped ? caramelBaselineFor(now, originalPrices) : NaN
            const checkTotal = Number.isFinite(from) && now < from - 0.01
            log('AUTO_INSERT_LAST_LOOK_CREDIT', {
                code: late.code,
                total: now,
                named: !!named,
                reason: dropped
                    ? 'the total fell after the code was judged'
                    : 'the order shows the code applied and no total can be read',
            })
            const settled = await caramelCreditSettles({
                code: late.code,
                from,
                total: now,
                checkTotal,
                wasNamed: !!named,
                read: () => ({
                    total: orderTotalNow(late.code),
                    named: !!caramelCodeOnOrder(rec, [late.code]),
                }),
                windowMs: caramelSettleWindowMs(from, now),
            })
            if (settled.held && !globalThis._caramelCancelled) {
                caramelLoadedFinder()?.caramelFinderConfirmed(rec)
                const diff = checkTotal
                    ? caramelBaselineFor(settled.total, originalPrices) -
                      settled.total
                    : 0
                bestCode = late.code
                bestId = late.id
                bestSave = diff > 0 ? diff : 0
                bestSaveUnmeasurable = !(diff > 0)
            }
        }
    }

    /* Nothing measurably beat what the cart came with, or the shopper stopped the
     * run: then they must not end up paying more than before it (a store that
     * takes one code at a time swapped theirs for ours). */
    let givenBack = null
    if (arrived) {
        if (bestCode && noBetter()) {
            bestCode = null
            bestId = null
            bestSave = 0
            bestSaveUnmeasurable = false
        } else if (bestSave > 0) {
            // A total without and with tax: what came off is the larger step.
            bestSave = Math.max(
                bestSave,
                caramelCameOff(arrived.prices, pricesNow()),
            )
        }
        if (!(bestSave > 0))
            givenBack = await caramelGiveBackArrived({
                rec,
                arrived,
                tried: allCoupons.map(c => String(c.code)),
                prices: pricesNow,
                unsure,
                withdrawn,
            })
        await caramelForgetArrived()
    }

    /* A stopped run says nothing, with one exception: theirs would not go back
     * on and the order costs more than before. Nothing else would tell them. */
    const stopCostThem =
        !!givenBack &&
        !givenBack.restored &&
        caramelPaysMore(arrived.prices, pricesNow()) === true
    if (globalThis._caramelCancelled && !stopCostThem) {
        log('AUTO_INSERT_STOP', { result: 'cancelled', t: performance.now() })
        return
    }

    if (givenBack) {
        log('AUTO_INSERT_STOP', {
            result: 'none',
            kept: givenBack.restored,
            tried: triedCodes,
            t: performance.now(),
        })
        showFinalModal(
            0,
            null,
            givenBack.message,
            false,
            caramelArrivedCodeList(
                givenBack,
                // What the store just refused keeps saying so in the list.
                allCoupons.map(c =>
                    rejectedCodes.has(c.code) ? { ...c, rejected: true } : c,
                ),
            ),
        )
        return
    }

    if (bestCode) {
        // bestCode was already applied during the successful loop iteration.
        // Do NOT re-apply — would double-stack on sites that don't dedupe.
        log('AUTO_INSERT_STOP', {
            result: 'applied',
            bestCode,
            bestSave,
            tried: triedCodes,
            t: performance.now(),
        })
        reportOutcome(bestId, 'worked')
        // Feed the popup's savings history — measured wins ONLY. bestSave is 0
        // both when there was no price config and when the measurement failed
        // the plausibility gate; neither is a figure worth banking, and a run
        // of 0s would dilute the user's lifetime total.
        if (bestSave > 0) {
            // The currency the PRICE PARSER actually saw, not a hardcoded USD:
            // the modal already renders £/€ correctly, so banking the history
            // as dollars made the popup's lifetime total disagree with the
            // figure the same user had just been shown.
            caramelRecordSaving({
                domain: caramelStoreHost(),
                code: bestCode,
                amount: bestSave,
                currency: caramelCurrencyCode(),
                // Same id the trust-loop report just used. The history used to
                // drop it, which left a synced savings event unable to name the
                // catalog row the code came from.
                couponId: bestId,
            })
        }
        /* A code that didn't move a READABLE total is not a code we can call
         * applied.
         *
         * The old copy here headlined "✓ Coupon Applied / Discount visible in
         * your cart" and explained the flat total as a minimum spend that
         * hadn't kicked in "yet". On allposters.com (QA sweep 2026-08-05) all
         * three statements were false at once: the total was identical before,
         * after, and after a reload; the promo box was empty; and the store had
         * printed its actual reason next to our modal — promo codes cannot be
         * combined with the sitewide promo the cart already had. We turned a
         * flat rejection into "success, pending", under a Proceed to Checkout
         * button.
         *
         * The measurement is the same; only the claim changes. We say what we
         * did and what we saw, name the store's reason when it gave one, and
         * point the shopper at their own order summary rather than asserting a
         * discount is riding along. A minimum spend is offered as a
         * possibility, not as the explanation. */
        const zeroEffect =
            hasPriceCfg &&
            !isNaN(original) &&
            !(bestSave > 0) &&
            !bestSaveUnmeasurable
        if (zeroEffect) {
            const reason = lastStoreReason
                ? ` The store said: “${String(lastStoreReason).slice(0, 140)}”.`
                : ''
            /* "a discount you already have" is a guess in general and a KNOWN
             * fact when preExistingDiscount is set — this is that same
             * already-discounted cart, seen from the side where our code was
             * accepted and moved nothing. So name it, and carry the sentence
             * the sibling no-win branch below treats as mandatory: on most
             * checkouts pasting another code REPLACES the live one. The copy
             * list is still handed over — a shopper may want to swap — but
             * never without saying what a swap costs. */
            const tail = preExistingDiscount
                ? `Your cart already has a discount on it, and the store may not combine another with it — check your order summary before you check out. Pasting another may replace what you've got, so only swap if you want to.`
                : `It may need a minimum spend, or the store may not combine it with a discount you already have — check your order summary before you check out.`
            showFinalModal(
                0,
                null,
                `We put ${bestCode} into the promo box, but your total didn't change.${reason} ${tail}`,
                false,
                caramelSinkTriedCodes(
                    allCoupons.map(c =>
                        rejectedCodes.has(c.code)
                            ? { ...c, rejected: true }
                            : c,
                    ),
                ),
            )
        } else {
            showFinalModal(bestSave, bestCode)
        }
    } else {
        log('AUTO_INSERT_STOP', {
            result: 'none',
            bestCode: null,
            bestSave: 0,
            tried: triedCodes,
            t: performance.now(),
        })
        // Report 'failed' ONLY for a coupon that produced the store's real
        // rejection reason (storeRejections holds each one with that text), and
        // report EACH such coupon, each judged on its own reason.
        // When the checkout gave no real signal — no-signal early-exit, time
        // budget, or an untrusted synthetic click — the code never enters
        // storeRejections and we fire NOTHING for it: a valid code the store
        // rejected only because our click isn't trusted must never be recorded
        // as a coupon failure.
        // A cart that already carried a discount makes the evidence just as
        // unattributable. "Cannot be combined with the discount already
        // applied" reaches lastStoreReason via coupon-apply.js's
        // empty-container-to-text branch, which does NOT require rejection
        // vocabulary — the code is valid and the rejection describes the cart.
        // Withheld rather than softened: the endpoint takes {worked, failed}
        // and nothing else, so there is no neutral verdict to send, and a false
        // 'failed' down-ranks a working code for every future shopper.
        // The snapshot above can miss the discount (an automatic offer drawn
        // outside the applied-row markup, a row that renders late). The store
        // refusing a code BECAUSE of an existing discount ("couldn't be used
        // with your existing discounts") is the same fact, in its own words,
        // so that cart gets the same treatment: no verdicts, and the warning.
        const storeNamedDiscount =
            !preExistingDiscount &&
            [...storeRejections.values()].some(({ reason }) =>
                caramelRefusedForExistingDiscount(reason),
            )
        const cartHasDiscount = preExistingDiscount || storeNamedDiscount
        for (const [failId, { code: failCode, reason }] of storeRejections) {
            if (cartHasDiscount) {
                log('AUTO_INSERT_VERDICT_WITHHELD', {
                    id: failId,
                    storeReason: reason,
                    reason: 'the cart has a discount on it, so this rejection is not evidence about the code',
                })
            } else if (
                rec.caramelFound === true &&
                !GENERIC_ERROR_TEXT_RE.test(String(reason)) &&
                !_reasonNamesCode(reason, failCode)
            ) {
                // A box the finder picked is a guess at the store's markup, so
                // a reason that is neither a generic rejection nor about our
                // code ("Minimum spend $50") may describe the cart or another
                // box. Only those two kinds of reason are evidence against it.
                log('AUTO_INSERT_VERDICT_WITHHELD', {
                    id: failId,
                    storeReason: reason,
                    reason: 'the box was found by the finder and the store reason names neither the code nor a generic rejection',
                })
            } else {
                reportOutcome(failId, 'failed', reason, failCode)
            }
        }
        // Nothing auto-applied. Hand the tried codes to the modal so the user
        // gets a manual copy/paste fallback (covers valid codes the store's
        // checkout rejected only because our synthetic click isn't trusted).
        // When the store told us WHY (login required, min spend, expired…),
        // repeat its own words — that's the honest, transparent version.
        // A cart that arrived with a discount on it was NOT a failure, and the
        // generic "didn't stick — paste one of these" line is actively
        // dangerous there: on most checkouts pasting a second code replaces the
        // live one, so following our advice is what costs the money.
        const storeSaid = lastStoreReason
            ? `The store said: “${String(lastStoreReason).slice(0, 140)}”`
            : null
        let noWinMessage = null
        const notTheirs = allCoupons.filter(
            c =>
                !arrived?.code ||
                String(c.code).toUpperCase() !== arrived.code.toUpperCase(),
        )
        const cantTell =
            !!arrived &&
            hasPriceCfg &&
            (triedCodes.length > 0 || resumed) &&
            (unsure || caramelPriceMove(arrived.prices, pricesNow()) === null)
        if (cartHasDiscount && cantTell) {
            noWinMessage = `${storeSaid ? `${storeSaid}. ` : ''}${CARAMEL_CHECK_ORDER_MESSAGE}`
        } else if (cartHasDiscount && !triedCodes.length && !resumed) {
            noWinMessage = arrived?.code
                ? `Your cart already has ${arrived.code} on it, and we had no other code to try.`
                : "Your cart already has a discount on it, and we had no code to try. Pasting another may replace what you've got, so only swap if you want to."
        } else if (cartHasDiscount) {
            // The warning outranks the usual "copy a code and paste it" advice
            // even when the store gave a reason — that advice is the thing that
            // costs the money here, so it must never appear over a live
            // discount. The store's own words still lead when we have them.
            noWinMessage =
                `${storeSaid ? `${storeSaid} — but ` : ''}your cart already has a discount on it,` +
                ` and ${triedCodes.length === 1 ? "the code we tried didn't beat it" : `none of the ${triedCodes.length} codes we tried beat it`}.` +
                ` Pasting another may replace what you've got, so only swap if you want to.`
        } else if (storeSaid) {
            noWinMessage = `${storeSaid} — copy a code below to try it manually.`
        }
        showFinalModal(
            0,
            null,
            noWinMessage,
            false,
            caramelSinkTriedCodes(
                notTheirs.map(c =>
                    rejectedCodes.has(c.code) ? { ...c, rejected: true } : c,
                ),
            ),
        )
    }
}

/* URLs detection has already been answered for, seeded by initCouponRunner()
 * with the one the document loaded at (inject.js runs detection there, and
 * re-running it for the same URL is pure duplication). A store that rewrites
 * its address bar in a loop must not cost a run per rewrite.
 *
 * The set itself is module state — nothing outside this file writes it — but
 * the SEEDING reads `location`, which is a top-level DOM touch, so it lives in
 * the init function with the rest of them. Exported (as the set, never
 * reassigned) so the suite can drive it. */
export const _caramelEvaluatedUrls = new Set()

/* The address bar moved. Re-ask whether we can help here.
 *
 * Detection is not idempotent-by-accident — it re-reads the URL, the referrer
 * and the live cart, which is the whole point: the answer genuinely changes
 * when a store rewrites /?open_cart=true to /. Its own re-entry guards hold
 * (insertCaramelPrompt refuses a second pill, the mutation observer refuses a
 * second install), so a re-run adds a decision, not a duplicate.
 *
 * Returns whether it re-ran, so the test can tell a decision from a no-op. */
export function caramelHandleUrlChanged(url) {
    const seen = String(url || '')
    if (!seen || _caramelEvaluatedUrls.has(seen)) return false
    _caramelEvaluatedUrls.add(seen)
    const droppedNoBoxCard = caramelDropNoBoxCardFrom(seen)
    log('URL_CHANGED_REDETECT', { url: seen, droppedNoBoxCard })
    startCheckoutDetection().catch(err =>
        logError('re-detection after URL change failed', err),
    )
    return true
}

/* The session the website's sign-in relay (ExtensionSessionRelay.tsx) hands
 * over, or null for any message that is not exactly that. It is only taken from
 * this very window (a frame or popup posting to us has another `source`), from
 * this page's own origin, and only when that origin is one of ours. The message
 * is an object { token, username, image } whose token is a string of a plausible
 * length. A username that is not a short string falls back to the default, and
 * an image that is not an https URL is left out: both only decorate the popup,
 * so neither is a reason to refuse a sign-in. */
const CARAMEL_RELAY_TOKEN_MAX = 512
const CARAMEL_RELAY_USERNAME_MAX = 200
function caramelSessionFromRelay(ev) {
    if (ev.source !== window) return null
    if (ev.origin !== location.origin) return null
    if (!CARAMEL_ALLOWED_ORIGINS.has(ev.origin)) return null
    const data = ev.data
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null
    const { token, username, image } = data
    if (
        typeof token !== 'string' ||
        token === '' ||
        token.length > CARAMEL_RELAY_TOKEN_MAX
    )
        return null
    return {
        token,
        user: {
            username:
                typeof username === 'string' &&
                username.length <= CARAMEL_RELAY_USERNAME_MAX
                    ? username || 'CaramelUser'
                    : 'CaramelUser',
            image:
                image == null || image === '' || /^https:\/\//i.test(image)
                    ? image
                    : undefined,
        },
    }
}

/* --------------------------------------------------  listeners
 *
 * Everything this file used to DO at load time lives here, in its original
 * order: seed the URL set, then register the listeners. The content entrypoint
 * calls this in manifest order (after initCaramelBase, which is what assigns
 * `currentBrowser`), which is what preserves today's script-order semantics.
 *
 * Guard: register once per realm. Without this, SPA re-injections stack
 * duplicate listeners → double-fires, memory leaks. */
export function initCouponRunner() {
    _caramelEvaluatedUrls.add(location.href)

    if (!window.__caramel_listeners_bound) {
        window.__caramel_listeners_bound = true

        window.addEventListener('message', ev => {
            const session = caramelSessionFromRelay(ev)
            if (session) caramelSetSession(session, tryInitialize)
        })
        // Website→extension sign-in relay: on our own site, when the extension
        // has no session yet, announce ourselves — a signed-in page answers
        // with a token (accepted by the listener above, allowlisted origins
        // only). The page mints at most once; see caramelAnnounceToWebsite for
        // why we say it more than once.
        //
        // This used to carry a `typeof CARAMEL_ALLOWED_ORIGINS !== 'undefined'`
        // guard, because it ran at module-eval time and the old vitest harness
        // evaluated each source file separately, where another file's top-level
        // const simply did not exist. The import at the top of this file is
        // that guarantee now, so the guard would be dead weight.
        if (CARAMEL_ALLOWED_ORIGINS.has(location.origin)) {
            caramelStampPresence()
            caramelAnnounceToWebsite()
            caramelCaptureInstallFirstTouch().catch(err =>
                logError('INSTALL_FIRST_TOUCH_FAILED', err),
            )
        }

        currentBrowser.runtime.onMessage.addListener((req, _s, send) => {
            if (req.action === 'userLoggedIn') {
                log('AUTO_INSERT_TRIGGERED_BY_MESSAGE', {
                    t: performance.now(),
                })
                // Fire-and-forget: an async listener returns a Promise (not
                // `true`), so Chrome would close the channel before a
                // post-await send(). Reply immediately and run the long apply
                // flow detached.
                getDomainRecord(caramelStoreHost())
                    .then(rec => startApplyingCoupons(rec))
                    .catch(err => {
                        logError('apply flow error', err)
                        hideTestingModal()
                    })
                send({ success: true })
                return false
            }
            // The popup asks which store a Shop Pay checkout belongs to
            // (background.js getActiveTabDomainRecord).
            if (req.action === 'caramelStoreHost') {
                send({ host: caramelStoreHost() })
                return false
            }
            if (req.action === 'caramelUrlChanged') {
                caramelHandleUrlChanged(req.url)
                send({ success: true })
                return false
            }
        })
    }
}
