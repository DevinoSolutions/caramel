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
// "20USD", "20kr", "AED50" and "Rs.500" are amounts; "SAVE20" is not.
const CURRENCY =
    'USD|EUR|GBP|CAD|AUD|NZD|CHF|SEK|NOK|DKK|ISK|PLN|CZK|HUF|RON|INR|JPY|CNY|HKD|SGD|KRW|TWD|THB|MYR|IDR|PHP|VND|ZAR|AED|SAR|QAR|KWD|ILS|BRL|MXN|kr|Rs\\.?'
const AMOUNT_RE = new RegExp(
    `^(?:(?:${CURRENCY})\\d[\\d.,]*|\\d[\\d.,]*(?:${CURRENCY}|KG|PCS))$`,
    'i',
)
const CODE_WORD_RE = /\b(?:code|coupon|voucher|gutschein|rabattcode)\b/i
// What a remove button outside the applied rows has to speak of.
const COUPON_WORD_RE =
    /\b(?:codes?|coupons?|vouchers?|promos?|promocodes?|gutschein(?:code)?|rabatt(?:code)?|cup[oó]n|cupom)\b/i
const DISCOUNT_WORD_RE = /\bdiscounts?\b/i
// "Product code: 48213" is no coupon.
const OTHER_CODE_RE =
    /\b(?:product|item|style|model|article|colou?r|size|bar|qr|zip|post(?:al)?|area|country|reference|order)[\s-]*codes?\b/gi
// "-$20.00" as a row prints it; not "SPRING-30", not "SUMMER30 - $30 off".
const MONEY_OFF_RE =
    /(?:^|[\s:(])[-−–]\s?[^\d\s-]{0,4}\s?\d[\d.,]*(?![\d.,]|\s*%|\s*off\b)|[-−–][$€£¥]\s?\d[\d.,]*(?![\d.,]|\s*off\b)/i
const ADVERT_RE = /\b(?:use|enter|try|get)\b[^.!]{0,24}\bcode\b/i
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
 * every code on the cart has one. `maybe`: a code the page names in a row that may
 * as well be a banner; typed in again only when it is gone and the order costs more. */
export function caramelReadArrived(rec) {
    // A wrapper around a button is not a second one.
    const buttons = caramelCouponRemoveButtons(rec).candidates.filter(
        (b, _i, all) => !all.some(o => o !== b && b.contains(o)),
    )
    const applied = qAll(findAppliedSelector(rec)).filter(
        el => _isVisible(el) && !caramelRowReadsRejected(el),
    )
    const box = qOne(rec.couponInput)
    const rows = applied.flatMap(el => {
        const own = buttons.filter(
            b => el.contains(b) || b.parentElement?.contains(el),
        )
        // One element around several codes: each button speaks for its own row.
        return own.length > 1
            ? own.map(b => ({ el: rowOf(b, box) ?? el, own: [b] }))
            : [{ el, own }]
    })
    for (const b of buttons) {
        if (rows.some(r => r.own.includes(b))) continue
        const el = rowOf(b, box)
        if (!el) continue
        const label = b.getAttribute('aria-label') ?? ''
        // "Remove Blue shirt": a name of several words is a product, whatever its
        // line says ("Promo: 3 for 2"). A code has no spaces.
        if (
            /^\s*\p{L}+\s+\S+\s+\S/u.test(label) &&
            !COUPON_WORD_RE.test(label) &&
            !DISCOUNT_WORD_RE.test(label) &&
            !MONEY_OFF_RE.test(textsOf(el).join(' '))
        )
            continue
        const says = [
            b.getAttribute('aria-label'),
            b.textContent,
            ...textsOf(el),
        ]
            .join(' ')
            .replace(OTHER_CODE_RE, '')
        if (
            (COUPON_WORD_RE.test(says) ||
                // A product line has its price beside "Sale discount -$5.00".
                (DISCOUNT_WORD_RE.test(says) &&
                    caramelFindMoney(says).length < 2)) &&
            !/gift\s?card/i.test(says)
        )
            rows.push({ el, own: [b] })
    }
    let entered = false
    const nameless = new Set()
    const named = new Set()
    const codes = new Map()
    const unlisted = new Set()
    for (const { el, own } of rows) {
        const texts = [...el.childNodes].flatMap(textsOf)
        const said = texts.join(' ')
        const shared = rows.some(r => r.el === el && r.own[0] !== own[0])
        const code = shared
            ? null
            : (caramelCodeInRow(texts) ??
              caramelCodeInRow(own.map(b => b.getAttribute('aria-label'))))
        const listed =
            !!code &&
            CODE_WORD_RE.test(said) &&
            MONEY_OFF_RE.test(said) &&
            !ADVERT_RE.test(said)
        if (!own.length && !listed) {
            if (code) unlisted.add(code)
            continue
        }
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
    const seen = c => (c && caramelCodeOnOrder(rec, [c]) ? c : null)
    return {
        entered,
        code: seen(code),
        maybe: !entered && unlisted.size === 1 ? seen([...unlisted][0]) : null,
    }
}

// Theirs by name: also the code of a row that could have been a banner, once it is
// gone from the order.
const theirCode = (rec, { code, maybe }) =>
    code ?? (maybe && !caramelCodeOnOrder(rec, [maybe]) ? maybe : null)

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

/* The largest step down between the same amounts before and now, 0 when the box
 * gained or lost one. */
export function caramelCameOff(before, now) {
    const was = cents(before)
    const is = cents(now)
    if (was.length !== is.length) return 0
    return Math.max(0, ...was.map((p, i) => p - is[i])) / 100
}

/* Does the shopper pay more than when they pressed the button? null: cannot tell. */
export function caramelPaysMore(before, now) {
    const move = caramelPriceMove(before, now)
    return move === null ? null : move === 1
}

export const CARAMEL_CHECK_ORDER_MESSAGE =
    "We couldn't tell what our codes did to your total. Check your order summary before you pay."

/* What the shopper reads. Every sentence states only what was seen: a sum is
 * named only when the box held one number, so it is the total and nothing else.
 * `on`: their code stands on the order right now. */
export function caramelArrivedMessage({
    restored,
    code,
    before,
    now,
    unsure = false,
    on = false,
}) {
    if (restored && code && unsure)
        return `We couldn't tell if one of our codes beats your ${code}, so we've put it back on your cart.`
    if (restored)
        return code
            ? `Your ${code} is still your best deal: none of the codes we tried beat it, and we've put it back on your cart.`
            : 'Your cart already has a discount on it, and none of the codes we tried beat it.'
    if (code && on)
        return `Your ${code} is on your cart. Check your order summary before you pay.`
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

const samePath = path => path.replace(/\/+$/, '')
/** Is this the page the shopper pressed the button on? */
export const caramelOnArrivedPage = arrived =>
    !arrived.path || samePath(arrived.path) === samePath(location.pathname)

/* A run ended without a win on a cart that arrived with a discount. Is the
 * shopper still as well off as before? If not, their discount goes back on.
 *
 * Returns null when nothing was lost (or ours came off and theirs was still
 * there); else { restored, on, code, message }. `restored` is only ever true when the
 * page says so. `withdrawn`: the best of ours the run took off again, with what the
 * order cost then. A store that reloads takes this document away in the middle: the
 * next one reads the held record (stage 'back') and says how it went. */
export async function caramelGiveBackArrived({
    rec,
    arrived,
    tried,
    prices,
    unsure = false,
    withdrawn = null,
}) {
    const { prices: before } = arrived
    const code = theirCode(rec, arrived)
    const theirsOn = () => !!code && !!caramelCodeOnOrder(rec, [code])
    const ours = () => caramelCodeOnOrder(rec, notTheirs(tried, code))
    // Paying more, or theirs is gone and what is there instead is not cheaper.
    // A page without the cart (a product) says nothing about theirs.
    const elsewhere = !caramelOnArrivedPage(arrived)
    const lost = () => {
        if (elsewhere && !ours() && !qOne(rec.couponInput)) return false
        const now = prices()
        const move = caramelPriceMove(before, now)
        if (move === 1) return true
        // Amounts that disagree: only the order as it was is surely no worse.
        if (move === null && now.length && before.length && ours()) return true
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
    await caramelHoldArrived({ ...arrived, code, stage: 'back', unsure })
    const replaced = ours()
    // The lesser harm when theirs stays away.
    const fallback = replaced ? { code: replaced, prices: prices() } : withdrawn
    let restored = false
    if (reenter) {
        // Ours is not taken off first: theirs replaces it, and if the store
        // refuses theirs now, ours still beats nothing at all.
        await applyCoupon(code, rec)
        restored = await settle()
    } else if (replaced) {
        await removeAppliedCoupon(rec, { code: replaced, hadPreExisting: true })
        restored = await settle()
    }
    if (
        !restored &&
        !theirsOn() &&
        fallback &&
        caramelPaysMore(fallback.prices, prices())
    ) {
        await applyCoupon(fallback.code, rec)
        await settle()
    }
    leaving.stop()
    log('AUTO_INSERT_ARRIVED_DISCOUNT', { code, restored, reenter })
    if (restored && !reenter) return null
    // Theirs would not go back on, but the order costs the same without it.
    if (!restored && caramelPaysMore(before, prices()) === false) return null
    const on = theirsOn()
    return {
        restored,
        on,
        code: reenter ? code : null,
        // The next checkout step may add shipping and name no code: there a
        // higher sum does not say that theirs came off.
        message:
            elsewhere && !restored && !on && !replaced
                ? CARAMEL_CHECK_ORDER_MESSAGE
                : caramelArrivedMessage({
                      restored,
                      on,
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
    const code = theirCode(rec, arrived)
    const here = caramelOnArrivedPage(arrived)
    const oursOn = !!caramelCodeOnOrder(rec, notTheirs(tried, code))
    // Another page without the order: the record waits for the cart.
    if (!here && !oursOn) return null
    await caramelForgetArrived()
    if (!oursOn && (!code || caramelCodeOnOrder(rec, [code]))) return null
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
export function caramelArrivedCodeList({ restored, on, code }, codes) {
    const others = caramelSinkTriedCodes(
        codes.filter(c => !sameCode(c?.code, code)),
    )
    return code && !restored && !on
        ? [_caramelOwnCodeRow(code), ...others]
        : others
}
