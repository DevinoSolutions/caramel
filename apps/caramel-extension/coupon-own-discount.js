// owns: the discount a cart arrived with, on the path that drives the promo box.
//
// Many stores take one code at a time: ours goes in, the shopper's comes off. The
// discount-link path checks for that and puts theirs back
// (_caramelRestoreArrivedDiscount); it can, because the cart payload names the code.
// Here only the page says what was on the cart, so it is read off the applied row
// before the first attempt and judged by the order's prices afterwards. A store
// that reloads after each code gets the same treatment: what the cart arrived
// with is held for the next page (dom-utils.js caramelHoldArrived).
import { log, sleep } from './caramel-base.js'
import {
    applyCoupon,
    caramelCodeOnOrder,
    caramelCouponRemoveButtons,
    caramelRowReadsRejected,
    caramelSinkTriedCodes,
    findAppliedSelector,
    removeAppliedCoupon,
} from './coupon-apply.js'
import { _caramelOwnCodeRow } from './coupon-cart-discount.js'
import {
    _isVisible,
    caramelCurrencySymbol,
    caramelHoldArrived,
    caramelWatchPageLeaving,
    qAll,
} from './dom-utils.js'

// Words a row prints in capitals that are no code.
const NOT_A_CODE_RE =
    /^(?:APPLIED|AUTOMATIC|CODES?|COUPONS?|DELETE|DISCOUNTS?|MEMBERS?|OFFERS?|ORDER|PRICE|PROMOS?|PROMOTIONS?|REMOVE|REWARDS?|SALE|SAVED?|SAVINGS?|TOTAL|VOUCHERS?|YOUR|CUPOM|CUP[OÓ]N|DESCONTO|DESCUENTO|GUTSCHEIN|RABATT|REMISE|SCONTO)$/i
// "20USD" is an amount.
const AMOUNT_RE = /^\d+(?:[.,]\d+)?(?:USD|EUR|GBP|CAD|AUD|CHF|KG|PCS)$/i
const CODE_WORD_RE = /\b(?:code|coupon|voucher|gutschein|rabattcode)\b/i
// How long a page that started to leave is given to go (coupon-runner.js).
const PAGE_LEAVE_GRACE_MS = 20000

/** The one code an applied row names, or null when it names none or several.
 * `texts` are the row's own pieces of text: glued together, "MYOWN20" and "-$20"
 * read as one word. */
export function caramelCodeInRow(texts) {
    const codes = [texts]
        .flat()
        .flatMap(
            text =>
                String(text || '').match(
                    /[\p{L}\p{N}][\p{L}\p{N}._-]{2,28}[\p{L}\p{N}]/gu,
                ) || [],
        )
        .filter(
            w =>
                /\p{L}/u.test(w) &&
                !NOT_A_CODE_RE.test(w) &&
                !AMOUNT_RE.test(w) &&
                (/\d/.test(w) || w === w.toUpperCase()),
        )
    const unique = new Set(codes.map(c => c.toUpperCase()))
    return unique.size === 1 ? codes[0] : null
}

// Text by text, without what the row's buttons and links say.
function textsOf(node) {
    if (node.nodeType === 3) return [node.nodeValue]
    if (/^(?:BUTTON|A|SCRIPT|STYLE)$/.test(node.nodeName)) return []
    return [...node.childNodes].flatMap(textsOf)
}

/* Read before the first attempt. `entered`: the discount is a code somebody typed
 * (the store offers to take it off again), not an offer the store runs by itself.
 * `code`: its name, when the page gives one. */
export function caramelReadArrived(rec) {
    const buttons = caramelCouponRemoveButtons(rec).candidates
    const rows = qAll(findAppliedSelector(rec)).filter(
        el => _isVisible(el) && !caramelRowReadsRejected(el),
    )
    let entered = false
    const codes = new Set()
    for (const el of rows) {
        const own = buttons.filter(
            b => el.contains(b) || b.parentElement?.contains(el),
        )
        if (own.length) entered = true
        const texts = [...el.childNodes].flatMap(textsOf)
        const code =
            caramelCodeInRow(texts) ??
            caramelCodeInRow(own.map(b => b.getAttribute('aria-label')))
        if (code && (own.length || CODE_WORD_RE.test(texts.join(' '))))
            codes.add(code.toUpperCase())
    }
    // Named only when the order reader sees it too: that reader is what says
    // later whether it is still on.
    const code = codes.size === 1 ? [...codes][0] : null
    return {
        entered,
        code: code && caramelCodeOnOrder(rec, [code]) ? code : null,
    }
}

const cents = list => [
    ...new Set(
        (list || [])
            .filter(p => Number.isFinite(p))
            .map(p => Math.round(p * 100)),
    ),
]

/* Does the shopper pay more than when they pressed the button? null: cannot tell.
 *
 * A price box often holds more than the total ("$100.00 $80.00", the undiscounted
 * sum beside it), so the numbers that MOVED are compared: $80 gone, $90 come. */
export function caramelPaysMore(before, now) {
    const was = cents(before)
    const is = cents(now)
    if (!was.length || !is.length) return null
    const gone = was.filter(p => !is.includes(p))
    const came = is.filter(p => !was.includes(p))
    if (!gone.length && !came.length) return false
    return (
        Math.max(...(came.length ? came : is)) >
        Math.max(...(gone.length ? gone : was)) + 1
    )
}

/* What the shopper reads. Every sentence states only what was seen: a sum is
 * named only when the box held one number, so it is the total and nothing else. */
export function caramelArrivedMessage({ restored, code, before, now }) {
    if (restored)
        return code
            ? `Your ${code} is still your best deal: none of the codes we tried beat it, and we've put it back on your cart.`
            : 'Your cart already has a discount on it, and none of the codes we tried beat it.'
    const money = n => `${caramelCurrencySymbol()}${(n / 100).toFixed(2)}`
    const was = cents(before)
    const is = cents(now)
    const sums =
        was.length === 1 && is.length === 1
            ? ` Your total was ${money(was[0])} and is now ${money(is[0])}.`
            : ''
    return code
        ? `The store took your ${code} off while we were testing codes, and we couldn't put it back.${sums} Try putting ${code} back in before you pay.`
        : `Your total went up while we were testing codes.${sums} Check your cart before you pay.`
}

/* A run ended without a win on a cart that arrived with a discount. Is the
 * shopper still as well off as before? If not, their discount goes back on.
 *
 * Returns null when nothing was lost (or ours came off and theirs was still
 * there); else { restored, code, message }. `restored` is only ever true when the
 * page says so. A store that reloads takes this document away in the middle: the
 * next one reads the held record (stage 'back') and says how it went. */
export async function caramelGiveBackArrived({ rec, arrived, tried, prices }) {
    const { code, prices: before } = arrived
    const theirsOn = () => !!code && !!caramelCodeOnOrder(rec, [code])
    const ours = () =>
        caramelCodeOnOrder(
            rec,
            tried.filter(c => c.toUpperCase() !== code),
        )
    // Paying more, or one of ours in the place of theirs for nothing.
    const lost = () =>
        caramelPaysMore(before, prices()) === true ||
        (!!code && !theirsOn() && !!ours())
    // An order that is still being redrawn is no loss.
    for (let t = 0; t < 3; t++) {
        if (!lost()) return null
        await sleep(400)
    }
    if (!lost()) return null

    const leaving = caramelWatchPageLeaving()
    const settle = async () => {
        if (leaving.isLeaving()) await sleep(PAGE_LEAVE_GRACE_MS)
        for (let t = 0; t < 4 && lost(); t++) await sleep(400)
        return !lost()
    }
    await caramelHoldArrived({ ...arrived, stage: 'back' })
    const reenter = !!code && !theirsOn()
    const withOurs = prices()
    const replaced = ours()
    let restored = false
    if (reenter) {
        // Ours is not taken off first: theirs replaces it, and if the store
        // refuses theirs now, ours still beats nothing at all.
        await applyCoupon(code, rec)
        restored = await settle()
        if (!restored && replaced && caramelPaysMore(withOurs, prices())) {
            await applyCoupon(replaced, rec)
            await settle()
        }
    } else if (replaced) {
        await removeAppliedCoupon(rec, { code: replaced, hadPreExisting: true })
        restored = await settle()
    }
    leaving.stop()
    log('AUTO_INSERT_ARRIVED_DISCOUNT', { code, restored, reenter })
    if (restored && !reenter) return null
    // Theirs would not go back on, but the order costs the same without it.
    if (!restored && caramelPaysMore(before, prices()) === false) return null
    return {
        restored,
        code: reenter ? code : null,
        message: caramelArrivedMessage({
            restored,
            code: reenter ? code : null,
            before,
            now: prices(),
        }),
    }
}

/* The copy list under that card: their own code never among ours, and first when
 * it could not be put back, so it is one tap away. */
export function caramelArrivedCodeList({ restored, code }, codes) {
    const others = caramelSinkTriedCodes(
        codes.filter(c => String(c?.code).toUpperCase() !== code),
    )
    return code && !restored ? [_caramelOwnCodeRow(code), ...others] : others
}
