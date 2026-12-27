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
    caramelFindMoney,
    caramelForgetArrived,
    caramelHeldArrived,
    caramelHoldArrived,
    caramelWatchPageLeaving,
    qAll,
    qOne,
} from './dom-utils.js'

// Words a row prints in capitals that are no code.
const NOT_A_CODE_RE =
    /^(?:APPLIED|AUTOMATIC|CODES?|COUPONS?|DELETE|DISCOUNTS?|MEMBERS?|OFFERS?|ORDER|PRICE|PROMOS?|PROMOTIONS?|REMOVE|REWARDS?|SALE|SAVED?|SAVINGS?|TOTAL|VOUCHERS?|YOUR|CUPOM|CUP[OÓ]N|DESCONTO|DESCUENTO|GUTSCHEIN|RABATT|REMISE|SCONTO)$/i
// "20USD", "20kr" and "AED50" are amounts.
const AMOUNT_RE = /^\d+(?:[.,]\d+)?(?:USD|EUR|GBP|CAD|AUD|CHF|KG|PCS)$/i
const isAmount = word =>
    AMOUNT_RE.test(word) ||
    [word, word.toLowerCase(), word.toUpperCase()].some(w => {
        const [money, more] = caramelFindMoney(w)
        return !!money && !more && w.replace(/[\d.,]/g, '') === money.marker
    })
const CODE_WORD_RE = /\b(?:code|coupon|voucher|gutschein|rabattcode)\b/i
// What a remove button outside the applied rows has to speak of.
const COUPON_WORD_RE =
    /\b(?:codes?|coupons?|vouchers?|promos?|promocodes?|discounts?|gutschein(?:code)?|rabatt(?:code)?|cup[oó]n|cupom)\b/i
const MONEY_OFF_RE = /[-−–]\s?[^\d\s-]{0,4}\s?\d/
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
                !isAmount(w) &&
                (/\d/.test(w) || w === w.toUpperCase()),
        )
    const unique = new Set(codes.map(c => c.toUpperCase()))
    return unique.size === 1 ? codes[0] : null
}

const sameCode = (a, b) =>
    !!a && !!b && String(a).toUpperCase() === String(b).toUpperCase()
const notTheirs = (codes, theirs) => codes.filter(c => !sameCode(c, theirs))

// Text by text, without what the row's buttons and links say.
function textsOf(node) {
    if (node.nodeType === 3) return [node.nodeValue]
    if (/^(?:BUTTON|A|SCRIPT|STYLE)$/.test(node.nodeName)) return []
    return [...node.childNodes].flatMap(textsOf)
}

// The row around a remove button that the store's applied selector misses, and
// null when that row is the promo box itself.
function rowOf(button, box) {
    let node = button.parentElement
    for (let up = 0; up < 3 && node; up++, node = node.parentElement) {
        if (box && node.contains(box)) return null
        if (textsOf(node).some(t => t?.trim())) return node
    }
    return null
}

/* Read before the first attempt. `entered`: the discount is a code somebody typed
 * (the store offers to take it off again, or lists it with what it took off), not
 * an offer the store runs by itself or a banner that advertises a code.
 * `code`: its name as the page spells it, when the page gives exactly one and
 * every code on the cart has one. */
export function caramelReadArrived(rec) {
    const buttons = caramelCouponRemoveButtons(rec).candidates
    const applied = qAll(findAppliedSelector(rec)).filter(
        el => _isVisible(el) && !caramelRowReadsRejected(el),
    )
    const rows = applied.map(el => ({
        el,
        own: buttons.filter(
            b => el.contains(b) || b.parentElement?.contains(el),
        ),
    }))
    const box = qOne(rec.couponInput)
    for (const b of buttons) {
        if (rows.some(r => r.own.includes(b))) continue
        const el = rowOf(b, box)
        const says = `${b.getAttribute('aria-label') || ''} ${el?.textContent || ''}`
        if (el && COUPON_WORD_RE.test(says) && !/gift\s?card/i.test(says))
            rows.push({ el, own: [b] })
    }
    let entered = false
    const nameless = new Set()
    const named = new Set()
    const codes = new Map()
    for (const { el, own } of rows) {
        const texts = [...el.childNodes].flatMap(textsOf)
        const said = texts.join(' ')
        const code =
            caramelCodeInRow(texts) ??
            caramelCodeInRow(own.map(b => b.getAttribute('aria-label')))
        const listed =
            !!code && CODE_WORD_RE.test(said) && MONEY_OFF_RE.test(said)
        if (!own.length && !listed) continue
        entered = true
        for (const b of own) (code ? named : nameless).add(b)
        if (code) codes.set(code.toUpperCase(), code)
    }
    // Named only when the order reader sees it too: that reader is what says
    // later whether it is still on.
    const code =
        codes.size === 1 && [...nameless].every(b => named.has(b))
            ? [...codes.values()][0]
            : null
    return {
        entered,
        code: code && caramelCodeOnOrder(rec, [code]) ? code : null,
    }
}

const cents = list =>
    (list || []).filter(p => Number.isFinite(p)).map(p => Math.round(p * 100))

/* What the shopper pays now against when they pressed the button: 1 more, 0 the
 * same, -1 less, null cannot tell.
 *
 * A price box often holds more than the total ("$100.00 $80.00", subtotal and tax
 * beside it), so every amount is compared with the one that stood in its place,
 * and all that moved have to agree. A box that gained or lost an amount is judged
 * by the numbers that came and went and by its last one, which have to agree. */
export function caramelPriceMove(before, now) {
    const was = cents(before)
    const is = cents(now)
    if (!was.length || !is.length) return null
    const sign = n => (n > 1 ? 1 : n < -1 ? -1 : 0)
    const agree = signs => {
        const moved = new Set(signs.filter(Boolean))
        return moved.size > 1 ? null : ([...moved][0] ?? 0)
    }
    if (was.length === is.length)
        return agree(is.map((p, i) => sign(p - was[i])))
    const gone = was.filter(p => !is.includes(p))
    const came = is.filter(p => !was.includes(p))
    if (!gone.length && !came.length) return 0
    return agree([
        sign(
            Math.max(...(came.length ? came : is)) -
                Math.max(...(gone.length ? gone : was)),
        ),
        sign(is.at(-1) - was.at(-1)),
    ])
}

/* Does the shopper pay more than when they pressed the button? null: cannot tell. */
export function caramelPaysMore(before, now) {
    const move = caramelPriceMove(before, now)
    return move === null ? null : move === 1
}

export const CARAMEL_CHECK_ORDER_MESSAGE =
    "We couldn't tell what our codes did to your total. Check your order summary before you pay."

/* What the shopper reads. Every sentence states only what was seen: a sum is
 * named only when the box held one number, so it is the total and nothing else. */
export function caramelArrivedMessage({
    restored,
    code,
    before,
    now,
    unsure = false,
}) {
    if (restored && code && unsure)
        return `We couldn't tell if one of our codes beats your ${code}, so we've put it back on your cart.`
    if (restored)
        return code
            ? `Your ${code} is still your best deal: none of the codes we tried beat it, and we've put it back on your cart.`
            : 'Your cart already has a discount on it, and none of the codes we tried beat it.'
    const money = n => `${caramelCurrencySymbol()}${(n / 100).toFixed(2)}`
    const was = cents(before)
    const is = cents(now)
    if (code && caramelPaysMore(before, now) !== true)
        return `The store took your ${code} off while we were testing codes, and we couldn't see it go back on. Check your order summary before you pay.`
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
export async function caramelGiveBackArrived({
    rec,
    arrived,
    tried,
    prices,
    unsure = false,
}) {
    const { code, prices: before } = arrived
    const theirsOn = () => !!code && !!caramelCodeOnOrder(rec, [code])
    const ours = () => caramelCodeOnOrder(rec, notTheirs(tried, code))
    // Paying more, or theirs is gone and what is there instead is not cheaper.
    const lost = () => {
        const move = caramelPriceMove(before, prices())
        if (move === 1) return true
        if (!code || theirsOn()) return false
        return move === null || (move === 0 && !!ours())
    }
    // An order that is still being redrawn is no loss.
    for (let t = 0; t < 3; t++) {
        if (!lost()) return null
        await sleep(400)
    }
    if (!lost()) return null
    unsure ||= caramelPriceMove(before, prices()) === null

    const leaving = caramelWatchPageLeaving()
    const settle = async () => {
        if (leaving.isLeaving()) await sleep(PAGE_LEAVE_GRACE_MS)
        const back = () => !lost() && (!reenter || theirsOn())
        for (let t = 0; t < 4 && !back(); t++) await sleep(400)
        return back()
    }
    const reenter = !!code && !theirsOn()
    await caramelHoldArrived({ ...arrived, stage: 'back', unsure })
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
            unsure,
            code: reenter ? code : null,
            before,
            now: prices(),
        }),
    }
}

/* A run that ended without its last step: the page went away between two tries,
 * or the next one could not go on. Same promise, from the held record. Acts only
 * where the page shows the swap itself: one of ours on the order, or the page the
 * run was on without theirs. */
export async function caramelGiveBackHeld({ rec, tried, prices }) {
    const arrived = await caramelHeldArrived()
    if (!arrived) return null
    await caramelForgetArrived()
    const { code, path } = arrived
    const swapped =
        !!caramelCodeOnOrder(rec, notTheirs(tried, code)) ||
        (!!code &&
            path === location.pathname &&
            !caramelCodeOnOrder(rec, [code]))
    if (!swapped) return null
    const given = await caramelGiveBackArrived({
        rec,
        arrived,
        tried,
        prices,
        unsure: arrived.unsure,
    })
    await caramelForgetArrived()
    return given
}

/* The copy list under that card: their own code never among ours, and first when
 * it could not be put back, so it is one tap away. */
export function caramelArrivedCodeList({ restored, code }, codes) {
    const others = caramelSinkTriedCodes(
        codes.filter(c => !sameCode(c?.code, code)),
    )
    return code && !restored ? [_caramelOwnCodeRow(code), ...others] : others
}
