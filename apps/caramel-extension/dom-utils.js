// owns: DOM visibility/wait helpers, a store's own overlays, price parsing, CSS/XPath query helpers, the mid-attempt navigation handoff (_isVisible, caramelVisible, caramelShownOverlays, caramelOverlayCloseControl, caramelPressEscape, waitForVisible, pickBestMatch, waitForElement, waitForTotalChange, waitUntilReady, getPrice, _isXPath, qOne, qAll, caramel{Mark,Clear,Take}PendingSubmit, caramel{Hold,Take}AppliedWin)
// load after: caramel-base.js
//
// ES module since the WXT P1 port (2026-08-12). Module scope replaces the
// script global scope; the `oxlint-disable-next-line no-unused-vars` pragmas
// that only existed because oxlint's per-file analysis cannot see a cross-file
// content-script call are gone, because `export` is now that statement. The
// file has NO top-level side effects — no listeners, no DOM reads, no chrome
// API calls, no window publication — so it exports no init function.
import { caramelTabHandoff, log, sleep } from './caramel-base.js'

/* ---------- DOM waiters ---------- */
/* ---------- visibility helpers ---------- */
// "Can the user actually see this?" — checkVisibility() correctly handles
// display:none ancestors (collapsed accordions), visibility:hidden and
// content-visibility, and (unlike the old offsetParent test) doesn't
// false-negative inside position:fixed/sticky containers, where order-summary
// rails and their coupon UIs commonly live.
export function _isVisible(el) {
    if (!el) return false
    try {
        if (typeof el.checkVisibility === 'function')
            return el.checkVisibility()
    } catch {
        /* fall through to the legacy heuristic */
    }
    return el.offsetParent !== null
}

const _caramelStyleOf = el => el.ownerDocument.defaultView.getComputedStyle(el)

// Rendered AND given a box. An ancestor collapsed to zero height hides us
// without a style of our own, so that is checked too.
export function caramelVisible(el) {
    if (!el || !el.isConnected || !_isVisible(el)) return false
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return false
    let p = el.parentElement
    for (let i = 0; i < 8 && p; i++, p = p.parentElement) {
        const ps = _caramelStyleOf(p)
        if (ps.overflow === 'hidden' && p.getBoundingClientRect().height < 2)
            return false
    }
    return true
}

/* ---------- a store's own overlays ---------- */
// Noted before something the extension does, and closed afterwards the way a
// shopper would when that something opened one: the finder's undo of a reveal
// click (coupon-box-discovery.js) and the apply flow's close of a store alert
// that answered a code (coupon-apply.js).
const DIALOG_SEL =
    'dialog[open], [role="dialog"], [role="alertdialog"], [aria-modal="true"]'
const OVERLAY_NAME_RE = /modal|popup|dialog|overlay|lightbox|drawer/i
const CLOSE_NAME_RE = /\b(close|dismiss)\b/i
const CLOSE_CLASS_RE = /(^|[\s_-])close($|[\s_-])/i
const CLOSE_TEXT_RE = /^(close|dismiss|[×✕✖✗x])$/i

const _caramelClassOf = el =>
    typeof el.className === 'string'
        ? el.className
        : el.getAttribute('class') || ''

// Marked or named as a popup, unlike a header pinned to the top of the page.
export const caramelOverlayIsModal = el =>
    el.matches(DIALOG_SEL) ||
    OVERLAY_NAME_RE.test(_caramelClassOf(el) + ' ' + el.id)

// A dialog, or anything pinned over the page (position: fixed), in view. Our
// own prompt and cards are never the store's overlay.
export function caramelOverlayShown(el) {
    if (el.closest('[id^="caramel"]') || !caramelVisible(el)) return false
    return el.matches(DIALOG_SEL) || _caramelStyleOf(el).position === 'fixed'
}

// Where a popup lives: an element the page marks as a dialog, a direct child
// of <body> (where most popup scripts put theirs), or one named like one.
// Only these are styled, so a long page is not read element by element.
export function caramelShownOverlays(doc) {
    const out = new Set()
    if (!doc.body) return out
    const candidates = new Set(doc.querySelectorAll(DIALOG_SEL))
    for (const el of doc.body.children) candidates.add(el)
    for (const el of doc.body.getElementsByTagName('*'))
        if (OVERLAY_NAME_RE.test(_caramelClassOf(el) + ' ' + el.id))
            candidates.add(el)
    for (const el of candidates) if (caramelOverlayShown(el)) out.add(el)
    return out
}

// The overlay's own close control: a control named close or dismiss (aria
// label, title, class), or one whose whole text is "×". `refused` is what the
// caller will not click on top of an order-completing control.
export function caramelOverlayCloseControl(overlay, refused) {
    const controls = overlay.querySelectorAll(
        'button, [role="button"], a, input[type="button"], [class*="close"], [class*="Close"]',
    )
    for (const el of controls) {
        const text = (el.innerText || el.textContent || el.value || '')
            .toString()
            .trim()
            .toLowerCase()
        const named =
            CLOSE_NAME_RE.test(el.getAttribute('aria-label') || '') ||
            CLOSE_NAME_RE.test(el.title || '') ||
            CLOSE_CLASS_RE.test(_caramelClassOf(el)) ||
            CLOSE_TEXT_RE.test(text)
        if (
            named &&
            caramelVisible(el) &&
            !caramelIsForbiddenControl(el) &&
            !refused(el)
        )
            return el
    }
    return null
}

// Escape, as the key a shopper presses: popup scripts listen for it on the
// page (keydown or keyup). A native <dialog> closes on the browser's own
// Escape only, which a script's key event never reaches, so it is closed.
export function caramelPressEscape(doc, overlays) {
    const target = doc.activeElement || doc.body
    const Key = doc.defaultView.KeyboardEvent
    for (const type of ['keydown', 'keyup'])
        target.dispatchEvent(
            new Key(type, {
                key: 'Escape',
                code: 'Escape',
                keyCode: 27,
                which: 27,
                bubbles: true,
                cancelable: true,
            }),
        )
    for (const o of overlays)
        if (o.tagName === 'DIALOG' && o.open && typeof o.close === 'function')
            o.close()
}

// Wait (briefly: a popup may fade out) until done() holds. true when it does.
export async function caramelSettles(done) {
    for (let waited = 0; waited < 1000; waited += 100) {
        if (done()) return true
        await sleep(100)
    }
    return done()
}

// Wait until the selector matches a VISIBLE element. waitForElement only waits
// for presence — useless for reveal-toggles that unhide pre-rendered markup
// (the input already "exists" while still display:none). Checks ALL matches,
// not just the first: generic selectors often also hit hidden templates.
// Called from other split content-script files (see store-detect.js's
// startCheckoutDetection for why per-file analysis misses cross-file calls).
export function waitForVisible(sel, timeout = 3000) {
    return new Promise((res, rej) => {
        const t0 = performance.now()
        ;(function poll() {
            if (qAll(sel).some(_isVisible)) return res('visible')
            if (performance.now() - t0 > timeout)
                return rej(`waitForVisible timeout (${sel})`)
            setTimeout(poll, 120)
        })()
    })
}
// Pick the best element among ALL matches of a config selector. Config
// selectors are often generic on purpose (Magento's `.title[data-role=title]`
// matches EVERY accordion section — Estimate Shipping, Gift Cards, the promo
// block…), and querySelector's "first match" can land on a hidden or wrong
// section. Generic disambiguation, no store logic:
//   1. if an anchor is given (usually the coupon input), prefer the match
//      sharing the SMALLEST containing block with it — the promo toggle sits
//      in the same block as the promo input; unrelated accordions don't;
//   2. otherwise prefer a VISIBLE match;
//   3. otherwise fall back to the first match.
/* Controls the extension must NEVER activate, whatever a config says.
 *
 * pickBestMatch falls back to "first visible match on the page" when nothing
 * sits near the coupon input. That is the right call for a promo toggle, but it
 * means a stale or over-broad apply/showInput selector (`button[type=submit]`
 * and friends) can resolve to the checkout's own order-completing control — and
 * the apply path dispatches a FULL pointer+click sequence, which such buttons
 * happily accept. A wrong config should cost the user a missed discount, never
 * an order placed with their saved payment method.
 *
 * Matched on the control's visible label and its accessible/name attributes.
 * A coupon apply button is never called "Pay now" or "Place order", so this
 * cannot swallow a legitimate target.
 *
 * Vocabulary scope: manifest.json matches https://*./* — every locale, not just
 * English — so the order verbs cover the languages our store list actually
 * reaches. Cart destruction ("empty cart") and session destruction ("log out")
 * are here for the same reason order placement is: a stale selector that
 * resolves to one costs the user their cart or their session, and the QA sweep
 * on 2026-08-05 clicked all three. */
const CARAMEL_FORBIDDEN_CONTROL_RE =
    /\b(place\s+(your\s+)?order|pay\s+(now|today)|complete\s+(your\s+)?(order|purchase)|submit\s+order|confirm\s+(and\s+pay|order|purchase)|buy\s+now|proceed\s+to\s+(pay|checkout)|checkout\s+now|delete\s+account)\b|\b(remove|delete)\s+(this\s+)?(item|product|line|all|address|card|everything|from\s+(bag|cart|basket|order))\b|\b(empty|clear)\s+(your\s+)?(cart|bag|basket|trolley)\b|\b(log|sign)\s*out\b|\b(jetzt\s+kaufen|kauf(en)?\s+abschlie(ss|ß)en|zahlungspflichtig\s+bestellen|bestellung\s+abschicken|commander(\s+et\s+payer)?|payer\s+maintenant|valider\s+(la\s+)?commande|realizar\s+(el\s+)?pedido|comprar\s+ahora|pagar\s+ahora|finalizar\s+(la\s+)?compra|acquista\s+ora|procedi\s+al\s+pagamento)\b/i

/* Order-completing labels the first regex does not cover (T-6221): the checkout
 * steps that precede or finish the purchase. Matched on the joined label like
 * the regex above. `complete` stands alone too ("Complete"), so it is a whole
 * word only: "autocomplete" and "completed" do not match. */
const CARAMEL_FORBIDDEN_CONTROL_EXTRA_RE =
    /\bpay\s*(?:[$£€¥₹]|\d)|\bcontinue\s+to\s+payment\b|\bcomplete\b|\breview\s+order\b/i
/* "Pay" as the WHOLE label, or ending one of the control's labels ("Secure
 * pay"): checked per label because "end of string" means nothing on the joined
 * text. */
const CARAMEL_FORBIDDEN_LABEL_END_RE = /\bpay\s*$/i

/* Every string a sighted or assistive-tech user would read as this control's
 * label. The guard used to read five properties; the QA sweep placed real
 * orders through three labelling patterns none of them covered — an icon
 * button labelled by <img alt>, by aria-labelledby, or by title=. Those are
 * not exotic: they are the three standard ways to label a button that shows
 * only an icon, which is exactly what checkout "pay" buttons often are. */
function _caramelControlLabelParts(el) {
    const parts = [
        el.innerText || el.textContent || '',
        el.getAttribute?.('aria-label') || '',
        el.getAttribute?.('title') || '',
        el.value || '',
        el.getAttribute?.('name') || '',
        el.id || '',
    ]
    // aria-labelledby points at the element(s) holding the real label.
    const labelledBy = el.getAttribute?.('aria-labelledby') || ''
    for (const id of labelledBy.split(/\s+/).filter(Boolean)) {
        try {
            const ref = el.ownerDocument?.getElementById(id)
            if (ref) parts.push(ref.innerText || ref.textContent || '')
        } catch {
            /* a malformed id is not a reason to skip the rest */
        }
    }
    // An icon button's only human-readable text is often its image's alt.
    try {
        for (const img of el.querySelectorAll?.('img[alt], svg title') || [])
            parts.push(img.getAttribute?.('alt') || img.textContent || '')
    } catch {
        /* ditto */
    }
    return parts
}

// Called from other split content-script files (cross-file content-script
// call — oxlint's per-file analysis can't see it).
export function caramelIsForbiddenControl(el) {
    if (!el) return false
    // id/name attributes spell the same words with separators ("pay-now",
    // "submit_order"), so flatten those to spaces before matching.
    const parts = _caramelControlLabelParts(el).map(part =>
        part.replace(/[-_]+/g, ' ').trim(),
    )
    const joined = parts.join(' ')
    return (
        CARAMEL_FORBIDDEN_CONTROL_RE.test(joined) ||
        CARAMEL_FORBIDDEN_CONTROL_EXTRA_RE.test(joined) ||
        parts.some(part => CARAMEL_FORBIDDEN_LABEL_END_RE.test(part))
    )
}

/* Fields that mean "submitting this form spends money". Matched on the
 * autocomplete tokens the HTML spec defines for payment instruments, plus the
 * name/id shapes checkouts use when they don't set autocomplete. */
const CARAMEL_PAYMENT_FIELD_SEL =
    'input[autocomplete^="cc-"], input[name*="cardnumber" i], input[name*="card_number" i], input[name*="cvv" i], input[name*="cvc" i], input[id*="cardnumber" i], input[id*="cardNumber"]'

/* Would activating this control submit something other than the coupon?
 *
 * The label guard above asks "is this element an order button". That is not
 * enough, because two proven order-placement paths never touch a labelled
 * order button at all: an apply button of type="submit" sitting inside the
 * checkout's own <form>, and the unconditional Enter keydown, which submits
 * whatever form the coupon input happens to live in. In both the element we
 * inspect is innocent ("Apply Discount") and the FORM is the danger.
 *
 * So this guards the ACTION rather than the element: a form carrying payment
 * credentials, or containing a control the label guard would refuse, is a form
 * we must never submit. A correctly-configured store is unaffected — Magento's
 * #discount-coupon-form and WooCommerce's .checkout_coupon are their own forms
 * and contain neither. */
export function caramelFormSubmitIsUnsafe(el) {
    let form = null
    try {
        form = el?.form || el?.closest?.('form') || null
    } catch {
        return false
    }
    // No owning form means there is no implicit submission to worry about.
    if (!form) return false
    try {
        if (form.querySelector(CARAMEL_PAYMENT_FIELD_SEL)) return true
        for (const control of form.querySelectorAll(
            'button, input[type="submit"], input[type="button"], input[type="image"], [role="button"]',
        ))
            if (caramelIsForbiddenControl(control)) return true
    } catch {
        /* an unreadable form is not evidence of safety, but it is also not
           evidence of danger — fall through to the caller's other checks */
    }
    return false
}

/* The most visible matches a coupon selector can have and still plausibly be
 * pointing at a coupon control.
 *
 * A promo input or its reveal toggle is ONE element. Configs legitimately list
 * a few alternatives ("#a, .b, [c]") and themes sometimes render a mobile and a
 * desktop copy, so a handful is normal — a live audit of the served catalogue
 * puts real configs at 1-3 visible matches. Anything past this is not a promo
 * box under any reading. */
const CARAMEL_MAX_COUPON_ANCHORS = 8

/* Visible elements a coupon selector resolves to, or [] if the selector is so
 * broad it cannot be describing a coupon control.
 *
 * Checkout detection asks "is a way to enter a code visible here?". A config
 * whose showInput contains a clause like `button:has(> *)` answers yes on
 * literally every page of the site — measured live on mejuri.com at 389 visible
 * matches on a category page, 48 on the homepage (QA sweep 2026-08-05). Today
 * that store is saved only by having no coupons in the database; the first code
 * scraped for it would put the prompt on every product and category page.
 *
 * Treating over-broad as NO match is the safe direction: a selector this loose
 * carries no information about where the promo box is, so acting on it means
 * guessing, and pickBestMatch's "first visible match in document order"
 * fallback would then be picking an arbitrary button on the page. Losing the
 * prompt on a misconfigured store costs a discount; keeping it costs the user a
 * prompt that follows them around the whole site and an apply flow aimed at
 * whatever element happened to sort first. */
export function caramelCouponAnchors(sel) {
    if (!sel) return []
    const visible = qAll(sel).filter(_isVisible)
    if (visible.length > CARAMEL_MAX_COUPON_ANCHORS) {
        log('CARAMEL_SELECTOR_TOO_BROAD', {
            sel: String(sel).slice(0, 120),
            visible: visible.length,
            max: CARAMEL_MAX_COUPON_ANCHORS,
        })
        return []
    }
    return visible
}

// Called from other split content-script files (cross-file content-script
// call — oxlint's per-file analysis can't see it).
export function pickBestMatch(sel, anchorEl) {
    const all = qAll(sel)
    if (!all.length) return null
    if (anchorEl) {
        let best = null
        let bestDepth = Infinity
        let bestVisible = false
        for (const cand of all) {
            let p = cand.parentElement
            let d = 0
            while (p && d < 8) {
                if (p.contains(anchorEl)) {
                    const v = _isVisible(cand)
                    if (
                        d < bestDepth ||
                        (d === bestDepth && v && !bestVisible)
                    ) {
                        bestDepth = d
                        best = cand
                        bestVisible = v
                    }
                    break
                }
                p = p.parentElement
                d++
            }
        }
        if (best) return best
    }
    return all.find(_isVisible) || all[0]
}

/* Shop Pay checkouts run on shop.app, not on the store's own domain
 * (2026-12-05). A shopper who picks Shop Pay on mykitsch.com lands on
 * shop.app/checkout/<shop id>/cn/<token>/..., which renders that store's own
 * Shopify checkout (its logo, its cart, its discount box). Keyed on the
 * hostname, every one of those pages looked like ONE store called "shop.app",
 * so shoppers were offered a pile of codes scraped for the Shop app itself
 * instead of the merchant's.
 *
 * The page names the merchant in its header: the "Cart" link (#cart-link) and
 * the logo link both point at the storefront (https://mykitsch.com/cart). That
 * link is what we read. Returns null anywhere else, and null when the header
 * has not rendered yet or names no merchant, so callers keep the hostname. */
const SHOP_PAY_HOST = 'shop.app'
const SHOP_PAY_CHECKOUT_PATH = /^\/checkout\//
const NOT_A_MERCHANT_HOST = /(^|\.)(shop\.app|shopify\.com|shopifycdn\.com)$/i
// Exported for tests/shop-pay-merchant.test.mjs.
export function caramelShopPayMerchantHost(doc = document, loc = location) {
    if (String(loc?.hostname || '').toLowerCase() !== SHOP_PAY_HOST) return null
    if (!SHOP_PAY_CHECKOUT_PATH.test(String(loc?.pathname || ''))) return null
    const links = [
        doc.querySelector('a#cart-link[href]'),
        ...doc.querySelectorAll('header a[href], [role="banner"] a[href]'),
    ]
    for (const a of links) {
        if (!a) continue
        let host = ''
        try {
            host = new URL(a.getAttribute('href'), loc.href).hostname
        } catch {
            continue // a malformed href names no merchant; try the next link
        }
        host = host.toLowerCase()
        if (host && !NOT_A_MERCHANT_HOST.test(host)) return host
    }
    return null
}

/* Stripe-hosted checkouts are the same case on Stripe's hosts (2026-12-05): a
 * Payment Link (buy.stripe.com/...) or a Checkout Session
 * (checkout.stripe.com/c/pay/...) is ONE merchant's checkout, but keyed on the
 * hostname it matched our "stripe.com" store and offered codes scraped for
 * Stripe instead of the merchant's.
 *
 * A Payment Link page shows only the business name, with no link to its site,
 * so the page cannot name the merchant. The page the shopper came from can:
 * clicking "Buy" on mykitsch.com lands on buy.stripe.com with
 * document.referrer "https://www.mykitsch.com/" (read live). Referrers that
 * are not a store (search, social, mail, code hosts, Stripe and Link
 * themselves, us) are refused, and so is an empty one: then the page keeps
 * its hostname, as before. */
const STRIPE_CHECKOUT_HOST = /^(checkout|buy)\.stripe\.com$/i
const NOT_A_MERCHANT_REFERRER =
    /(^|\.)(stripe\.com|stripe\.network|link\.com|grabcaramel\.com|google\.[a-z.]+|bing\.com|duckduckgo\.com|yahoo\.com|facebook\.com|instagram\.com|t\.co|x\.com|twitter\.com|linkedin\.com|reddit\.com|youtube\.com|tiktok\.com|pinterest\.com|github\.com|live\.com|outlook\.com|gmail\.com|discord\.com|slack\.com)$/i
// Exported for tests/shop-pay-merchant.test.mjs.
export function caramelStripeMerchantHost(doc = document, loc = location) {
    if (!STRIPE_CHECKOUT_HOST.test(String(loc?.hostname || ''))) return null
    let host = ''
    try {
        host = new URL(doc.referrer).hostname.toLowerCase()
    } catch {
        return null // no referrer (typed, bookmarked, opened from mail)
    }
    if (!host || NOT_A_MERCHANT_REFERRER.test(host)) return null
    return host
}
// Called from other split content-script files (cross-file content-script
// call — oxlint's per-file analysis can't see it).
//
// The store this page belongs to: the merchant on a Shop Pay or Stripe-hosted
// checkout, the hostname everywhere else. Use it wherever the host names the
// STORE (codes, store config, savings, shared codes); keep location.hostname
// where it names the PAGE (per-site pause, permissions, URL shapes).
export function caramelStoreHost() {
    return (
        caramelShopPayMerchantHost() ||
        caramelStripeMerchantHost() ||
        location.hostname
    )
}
// Called from other split content-script files (cross-file content-script
// call — oxlint's per-file analysis can't see it).
//
// The Shop Pay checkout is a single-page app: its header can render after the
// content script starts. On that page only, wait briefly for the merchant link
// before anything keys on the store. Resolves either way; a page that never
// names a merchant keeps the hostname, as before.
export async function caramelAwaitStoreHost(timeout = 5000) {
    if (location.hostname.toLowerCase() !== SHOP_PAY_HOST) return
    if (!SHOP_PAY_CHECKOUT_PATH.test(location.pathname)) return
    if (caramelShopPayMerchantHost()) return
    await waitForElement('a#cart-link[href]', timeout).catch(() => {
        log('SHOP_PAY_MERCHANT_UNRESOLVED', { path: location.pathname })
    })
}
// Called from other split content-script files (cross-file content-script
// call — oxlint's per-file analysis can't see it).
export function waitForElement(sel, timeout = 4000) {
    return new Promise((res, rej) => {
        if (qOne(sel)) return res('found-immediately')
        const mo = new MutationObserver(() => {
            if (qOne(sel)) {
                mo.disconnect()
                res('appeared')
            }
        })
        mo.observe(document.documentElement, { childList: true, subtree: true })
        setTimeout(() => {
            mo.disconnect()
            rej(`waitForElement timeout (${sel})`)
        }, timeout)
    })
}
// Called from other split content-script files (cross-file content-script
// call — oxlint's per-file analysis can't see it).
//
// Resolves 'text-changed' once the total named by `find()` reads differently
// from `startText`, or 'price-nochange' after `timeout`. The total is found
// afresh on every look: a store that answers by drawing a new total element
// leaves the old one unchanged forever, so watching the element we started
// with waited out the whole timeout on a code that worked. Measured on a
// saved box at bumbleandbumble.com (2026-10-22): the store replaced its total
// about 2s after Apply, and every code then took the full 10s. A reading with
// no digit in it ("Updating…", an empty row mid-render) is not the store's
// answer yet, so it does not end the wait.
export function waitForTotalChange(find, startText, timeout = 3000) {
    return new Promise(res => {
        const startedAt = performance.now()
        ;(function look() {
            const now = find()?.textContent
            if (now != null && now !== startText && /\d/.test(now))
                return res('text-changed')
            if (performance.now() - startedAt >= timeout)
                return res('price-nochange')
            setTimeout(look, 150)
        })()
    })
}
/* ---------- UI readiness helper ---------- */
// Called from other split content-script files (cross-file content-script
// call — oxlint's per-file analysis can't see it).
export async function waitUntilReady(rec, timeout = 2000) {
    const btn = qOne(rec.couponSubmit)
    const start = performance.now()
    return new Promise(resolve => {
        ;(function loop() {
            if (!btn || !btn.disabled) return resolve()
            if (performance.now() - start > timeout) return resolve() // hard fallback
            requestAnimationFrame(loop)
        })()
    })
}

/* --------------------------------------------------  price grabber
 *
 * Money on a page, in the shapes the world actually writes it.
 *
 * The old reader required one of $ £ € IMMEDIATELY BEFORE the digits, and then
 * parsed by stripping everything except [0-9.]. That reads the United States,
 * the UK, and nowhere else. Measured against live storefronts during the QA
 * sweep (2026-08-05/06):
 *
 *   "Zwischensumme: 565.89 ت"  motoin.de      → no match, "getPrice: no price
 *                                               found" on a real €565 basket
 *   "AED 949.00"               mango.com/ae   → no match
 *   "DT 445.00 → DT 356.00"    rag-bone.com   → no match; a genuine 20% win
 *                                               was applied and the shopper was
 *                                               never told the number
 *   "3,49 €"                   rosegal.com    → no match
 *   "1.234,56 €"               German         → also MIS-PARSED to 1.234 by the
 *                                               old strip — a 1000x understatement
 *
 * Every continental-European locale writes the symbol after the number with a
 * comma decimal, so the product's headline feature — "you saved X" — silently
 * degraded to "review the discount before you check out" across all of them.
 *
 * A currency MARKER is still required (before or after), so a bare "2" from
 * "Qty 2" or a size can never be read as money. Letter codes must be uppercase
 * (USD, AED, CHF, DT, RM) or one of the few well-known lowercase/other-script
 * ones — that is what keeps "Save 10" and "Total 5" from parsing as prices.
 */
const CARAMEL_CURRENCY_SYMBOLS = '$£€¥₹₩₪₺₽฿₫₴₦₱﷼¢ت'
// Lowercase or non-Latin markers common enough to be worth naming explicitly.
// Uppercase codes are matched by shape instead (see the pattern below).
const CARAMEL_CURRENCY_WORDS = [
    'kr',
    'zł',
    'Kč',
    'Ft',
    'lei',
    'zt',
    'руб',
    'грн',
    'Rp',
    '원',
    '元',
    '円',
]
const _caramelMarkerAlt = [
    `[${CARAMEL_CURRENCY_SYMBOLS}]`,
    // Marks with a letter shape the patterns below would miss or misread:
    // R$ S$ A$ C$ (Brazil, Singapore, Australia, Canada: one letter before
    // the $, where the code pattern needs two), Rs. (India, Pakistan), Fr.
    // (Swiss francs), R (South Africa, only as a word of its own), and the
    // dirham and riyal written in Arabic script.
    String.raw`\b[RACS]\$|\bRs\.?(?![a-z])|\bFr\.(?![a-z])|د\.إ|ر\.س`,
    String.raw`\b[A-Z]{2,4}\$?`, // USD, AED, CHF, DT, RM, CA$
    String.raw`\bR\b`,
    CARAMEL_CURRENCY_WORDS.map(w =>
        w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    ).join('|'),
].join('|')
// Digits with either grouping convention: 1,234.56 / 1.234,56 / 1 234,56,
// the Swiss apostrophe grouping: CHF 1'249.90 / 1’249.90, and the Indian lakh
// grouping: ₹1,23,456.00 (tried first: the others stop at "1,23" and read it
// as 1.23, a hundred-thousandth of the price).
const _caramelNumberPart = String.raw`\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d{1,2})?|\d{1,3}(?:['’.,   ]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`
const _caramelMoneyRe = new RegExp(
    `(?:(${_caramelMarkerAlt})\\s?(${_caramelNumberPart}))|(?:(${_caramelNumberPart})\\s?(${_caramelMarkerAlt}))`,
    'g',
)

/* Turn one matched number string into a Number, working out which separator is
 * the decimal one. Both conventions appear on real carts and guessing wrong is
 * a factor-of-1000 error in the direction of understating a saving.
 *   both separators → the LAST one is the decimal ("1.234,56", "1,234.56")
 *   one separator, 3 trailing digits → thousands ("1.234" = 1234, "1,234" = 1234)
 *   one separator, 1-2 trailing digits → decimal ("89,99", "356.00")
 */
// Consumed by the matcher below and pinned directly by tests.
export function caramelParseMoneyNumber(raw) {
    if (typeof raw !== 'string') return NaN
    const text = raw.replace(/[   ]/g, '')
    const lastDot = text.lastIndexOf('.')
    const lastComma = text.lastIndexOf(',')
    let decimalAt = -1
    if (lastDot >= 0 && lastComma >= 0) {
        decimalAt = Math.max(lastDot, lastComma)
    } else if (lastDot >= 0 || lastComma >= 0) {
        const only = Math.max(lastDot, lastComma)
        if (text.length - only - 1 !== 3) decimalAt = only
    }
    const digitsOnly = s => s.replace(/\D/g, '')
    const whole =
        decimalAt >= 0 ? digitsOnly(text.slice(0, decimalAt)) : digitsOnly(text)
    const frac = decimalAt >= 0 ? digitsOnly(text.slice(decimalAt + 1)) : ''
    if (!whole && !frac) return NaN
    return Number(`${whole || '0'}.${frac || '0'}`)
}

/* Every money amount in a block of text, newest-first order preserved, as
 * { value, marker }. The marker is whatever currency mark sat with it. */
// Consumed by getPrice; pinned directly by tests.
function _caramelMoneyTokens(text) {
    if (typeof text !== 'string' || !text) return []
    // A label and a code-marked amount in adjacent inline elements read as one
    // word ("TotalCHF 89.90"): no \b before the code, so no money at all.
    // Same for the one-letter marks ("TotalRs. 1,23,456", "TotalS$ 129.00").
    text = text.replace(
        /([a-z])(?=(?:[A-Z]{2,4}\$?|[RACS]\$|Rs\.?|Fr\.|R)\s?\d)/g,
        '$1 ',
    )
    const out = []
    let end = 0
    _caramelMoneyRe.lastIndex = 0
    let m
    while ((m = _caramelMoneyRe.exec(text)) !== null) {
        const marker = m[1] || m[4] || ''
        const number = m[2] || m[3] || ''
        const value = caramelParseMoneyNumber(number)
        if (!isNaN(value))
            out.push({
                value,
                marker,
                before: text.slice(end, m.index),
                after: text.slice(m.index + m[0].length),
            })
        end = m.index + m[0].length
    }
    return out
}
export function caramelFindMoney(text) {
    return _caramelMoneyTokens(text).map(({ value, marker }) => ({
        value,
        marker,
    }))
}

// The amounts of a price box that say what is paid. What the page calls the total,
// each time it does ("Order total $100.00 ... Amount due $80.00"), with the numbers
// right behind it ("Total $100.00 $80.00", the old price struck through). Only
// known words may stand between "Total" and its amount: "Total coupon savings
// $20.00" is none. No total named: all amounts except what came off ("-$20.00",
// "$20.00 off", "You saved $120.00").
const _TOTAL_WORD_RE =
    /(^|[^\p{L}])(?:totale?|totalt|totaal|gesamt(?:summe|betrag|preis)?|(?:end|rechnungs)?(?:summe|betrag)|razem|celkem|(?:amount|balance) (?:due|payable)|[àa] payer|a pagar|zu zahlen|te betalen|att betala|summa|(?:you|to|please) pay|pay now|final (?:price|amount))(?![\p{L}])/giu
const _NOT_THE_TOTAL_BEFORE_RE =
    /(?:sub|items?|products?|merchandise|discounts?|coupons?|promos?|sav(?:ed|ings?)|tax(?:es)?|shipping|delivery|retail|recurring|monthly|yearly|regular|original|old|previous|points?|rewards?)[^\p{L}\n]*$/iu
const _TAX = '(?:vat|gst|hst|tax(?:es)?|mwst|btw|moms|iva|tva)'
const _TOTAL_AMOUNT_NEXT_RE = new RegExp(
    `^(?:[^\\p{L}\\d]|\\d+(?:[.,]\\d+)?\\s?%|(?:\\d+\\s+(?:items?|products?|articles?|artikel|art[ií]culos?)` +
        `|${_TAX}\\s+(?:in|ex)cl\\p{L}*` +
        `|(?:[ie](?:n|x)[ck]l\\p{L}*|with|plus|avec|con|com|mit|zzgl|hors|sans|ohne)[\\s.]+(?:(?:of|all|any)\\s+)?${_TAX}` +
        // "Total after discount", "Total con descuento"
        '|(?:after|with|incl\\p{L}*|apr[èe]s|avec|con|com|mit|nach|met|na)[\\s.]+(?:(?:your|the|all|la|le|el|o)\\s+)?(?:discounts?|coupons?|promos?|savings|remise|r[ée]duction|descuentos?|desconto|sconto|rabatt|korting)' +
        '|amount|price|cost|due|now|today|to|pay|paid|be|payable|order|for|your|this|cart|purchase|est|estimated|us|usd|cad|aud|nzd|eur|gbp|chf|ttc|ht' +
        '|[àa]|payer|r[ée]gler|pagar|pagare|zu|zahlen|te|betalen|att|betala|da|de|del|di|la|commande|pedido|ordine|compra|g[ée]n[ée]ral|geral)(?!\\p{L}))*$',
    'iu',
)
const _OFF_LABEL_RE =
    /(?:^|[^\p{L}])(?:saved?|savings?|discounts?|rabatte?|gespart|\p{L}*ersparnis|remises?|r[ée]duction|sconto|descuentos?|desconto|korting|coupons?|vouchers?|promos?|promotions?)(?:\s+(?:total|amount|betrag))?[\s:]*(?:\([^)]*\))?[\s:(]*$/iu
// "$20.00 saved", but "$80.00 Saved $20.00" labels the next amount.
const _OFF_AFTER_RE =
    /^\s*(?:off(?!\p{L})|(?:saved|rabatt|gespart|de descuento)(?!\p{L})(?![^\p{L}\d]*\d))/iu

// "$20.00 saved Total $80.00": "saved" belongs to the amount before it.
const _OFF_WORD_FIRST_RE =
    /^\s*(?:off|saved|rabatt|gespart)(?!\p{L})(?=[^\p{L}\d]*\p{L})/iu

function _namesTheTotal(label) {
    let last = null
    for (const m of label.matchAll(_TOTAL_WORD_RE)) last = m
    return (
        !!last &&
        !_NOT_THE_TOTAL_BEFORE_RE.test(
            label.slice(0, last.index + last[1].length),
        ) &&
        _TOTAL_AMOUNT_NEXT_RE.test(
            label
                .slice(last.index + last[0].length)
                .replace(/\([^()]*\)/g, ' '),
        )
    )
}

function _caramelOwedAmounts(text) {
    // Labels side by side in the page read as one word: "$20.00 offTotal".
    const tokens = _caramelMoneyTokens(
        text.replace(/(\p{Ll})(?=\p{Lu}\p{Ll})/gu, '$1 '),
    )
    let named = false
    let last = -1
    const kept = tokens.filter(({ before, after }, i) => {
        const off = /[-−–]$/.test(before) || _OFF_AFTER_RE.test(after)
        if (before.trim() || !named)
            named =
                !off && _namesTheTotal(before.replace(_OFF_WORD_FIRST_RE, ''))
        if (named && !off) last = i
        return named && !off
    })
    const cameOff = ({ before, after }) =>
        _OFF_AFTER_RE.test(after) ||
        /[-−–]\s*$/.test(before) ||
        _OFF_LABEL_RE.test(
            // "Discount MYOWN20 $20.00"
            before.replace(/\b[\w-]*\d[\w-]*\s*$/, ''),
        )
    if (last < 0) return tokens.filter(t => !cameOff(t)).map(t => t.value)
    // "Total $100.00 Discount -$20.00 Net $80.00": the one that is paid may stand
    // behind the total under a name we do not know. It has to add up: less than
    // that total, by no more than what came off in between. Without such a line it
    // is more than half of it, which a tax or one of several payments is not.
    const total = tokens[last].value
    let off = 0
    const paid = tokens.slice(last + 1).filter(t => {
        if (cameOff(t)) {
            off += t.value
            return false
        }
        return (
            t.value < total && t.value > (off ? total - off - 0.01 : total / 2)
        )
    })
    return [...kept, ...paid].map(t => t.value)
}

// Called from other split content-script files (cross-file content-script
// call — oxlint's per-file analysis can't see it).
export function getPrice(selector, { returnLargest } = {}) {
    let el = caramelPriceElement(selector)
    if (!el && typeof selector === 'string' && selector.includes('[id=')) {
        const id = selector.match(/\[id=['"]([^'"]+)['"]\]/)?.[1]
        if (id) el = document.getElementById(id)
    }
    if (!el) {
        log('getPrice: element NOT found', selector)
        return NaN
    }

    const tokens = caramelFindMoney(el.innerText)
    const prices = tokens.map(t => t.value)
    if (!prices.length) {
        log('getPrice: no price found')
        return NaN
    }
    if (returnLargest) {
        _caramelLastPrices = prices.slice()
        const owed = _caramelOwedAmounts(el.innerText)
        _caramelLastOwed = owed.length ? owed : prices.slice()
    }
    const idx = returnLargest ? prices.indexOf(Math.max(...prices)) : 0
    // Remember the marker that came with the price we actually returned, so
    // the savings we report back are denominated in the SAME currency the
    // cart is priced in. Reporting "$8.00" for an £8.00 saving is a bug the
    // user can see, and a config can't be trusted to tell us the currency.
    if (tokens[idx].marker) _caramelLastCurrency = tokens[idx].marker
    return prices[idx]
}

// Guarded `var` (re-injection convention). Defaults to '$' until a real
// price has been read.
if (typeof _caramelLastCurrency === 'undefined') {
    var _caramelLastCurrency = '$'
}

// EVERY price parsed out of the container on the last returnLargest read, not
// just the winner. A checkout panel routinely shows several ($42.00 total, a
// "$500 off" banner, an MSRP strikethrough) and the config can't tell us which
// is the order total — so the caller keeps the full set and picks the most
// conservative baseline it can defend. See caramelBaselineFor().
if (typeof _caramelLastPrices === 'undefined') {
    var _caramelLastPrices = []
}
// Read directly by coupon-apply.js (:469, :638) and coupon-runner.js (:757),
// which snapshot `.slice()` of it either side of an apply. Only this module
// ever writes it, so the live binding an importer gets is always the set
// getPrice last parsed. (global-map.json misses this one: its regex looks for
// column-0 declarations and this `var` sits inside the re-injection guard.)
export { _caramelLastPrices }
// The same read without the amounts that say what came off. Read by
// coupon-runner.js and store-detect.js on a cart that arrived with a discount.
if (typeof _caramelLastOwed === 'undefined') {
    var _caramelLastOwed = []
}
export { _caramelLastOwed }
// The one other writer: a finder read that is not a single container's price
// (a subtotal net of the summary's coupon lines) records the number it read,
// so the before and after sets stay like for like.
// Consumed by coupon-box-discovery.js (cross-file content-script call).
export function caramelSetLastPrices(prices) {
    _caramelLastPrices = prices.slice()
    _caramelLastOwed = prices.slice()
}

/* The tightest cart baseline consistent with an observed post-discount total:
 * the SMALLEST price seen in the container that is still >= `newTotal`.
 *
 * Taking the LARGEST number (what getPrice must do to find an order total) is
 * what lets a stray "$500 off" banner masquerade as the cart's original price
 * and turn a real $4.20 discount into a $462.20 headline. Choosing the smallest
 * candidate at or above the new total can never OVERSTATE a saving: any larger
 * candidate would have to be a number the discount didn't actually come off.
 *
 * Returns NaN when nothing qualifies (e.g. the total went UP) — the caller then
 * claims no figure at all. */
export function caramelBaselineFor(newTotal, prices = _caramelLastPrices) {
    if (typeof newTotal !== 'number' || isNaN(newTotal)) return NaN
    const candidates = (prices || []).filter(p => !isNaN(p) && p >= newTotal)
    return candidates.length ? Math.min(...candidates) : NaN
}
// Consumed by final-modal.js when rendering a measured saving.
export function caramelCurrencySymbol() {
    return _caramelLastCurrency || '$'
}

/* ISO code for the symbol we actually parsed off the page, for the savings
 * HISTORY. The modal renders the symbol, but the popup totals the history per
 * currency through Intl.NumberFormat (popup-core.js formatSavingsTotal),
 * which needs a code —
 * and banking every DOM-path win as 'USD' silently added £ and € savings into
 * the dollar bucket, overstating a non-US user's lifetime total.
 * '$' stays USD: a bare dollar sign can't distinguish USD/CAD/AUD, and USD is
 * the safest reading of an unqualified '$'. The discount-link path doesn't use
 * this — /cart.js hands it a real ISO code. */
// Consumed by coupon-runner.js (cross-file content-script call).
export function caramelCurrencyCode() {
    const marker = _caramelLastCurrency
    if (!marker || marker === '$' || marker === 'US$') return 'USD'
    const mapped = CARAMEL_MARKER_CODES[marker]
    if (mapped) return mapped
    // Kronor are Swedish, Norwegian, Danish or Icelandic: the store's own
    // domain says which.
    if (marker === 'kr' || marker === 'kr.') {
        const tld = /\.([a-z]+)$/.exec(globalThis.location?.hostname || '')?.[1]
        return { no: 'NOK', dk: 'DKK', is: 'ISK' }[tld] || 'SEK'
    }
    // A marker the page wrote as a three-letter code IS the code the store
    // uses (AED, CHF). Anything else is passed as XXX, the ISO code for "no
    // currency named": the account takes only ISO codes, and banking an
    // unknown mark as dollars would add it to the shopper's dollar total.
    if (/^[A-Z]{3}$/.test(marker)) return marker
    return 'XXX'
}

// Every currency mark caramelFindMoney reads, as the ISO 4217 code the
// savings history and the account are kept in. '¥' stays JPY (yuan pages
// mostly write 元 or CNY); a bare '$' is USD (see caramelCurrencyCode).
const CARAMEL_MARKER_CODES = {
    '£': 'GBP',
    '€': 'EUR',
    '¥': 'JPY',
    円: 'JPY',
    '₹': 'INR',
    Rs: 'INR',
    'Rs.': 'INR',
    '₩': 'KRW',
    원: 'KRW',
    元: 'CNY',
    '₽': 'RUB',
    руб: 'RUB',
    '₺': 'TRY',
    TL: 'TRY',
    zł: 'PLN',
    zt: 'PLN',
    Kč: 'CZK',
    Ft: 'HUF',
    lei: 'RON',
    '₪': 'ILS',
    '₫': 'VND',
    '฿': 'THB',
    '₱': 'PHP',
    '₦': 'NGN',
    '₴': 'UAH',
    грн: 'UAH',
    Rp: 'IDR',
    R$: 'BRL',
    R: 'ZAR',
    'Fr.': 'CHF',
    DT: 'TND',
    RM: 'MYR',
    CA$: 'CAD',
    C$: 'CAD',
    AU$: 'AUD',
    A$: 'AUD',
    NZ$: 'NZD',
    HK$: 'HKD',
    S$: 'SGD',
    NT$: 'TWD',
    MX$: 'MXN',
    'د.إ': 'AED',
    'ر.س': 'SAR',
    '﷼': 'SAR',
}

/* Set the symbol explicitly when the currency is known from data rather than
 * from a price we just parsed — the post-reload handoff (store-detect.js)
 * restores a saving recorded BEFORE the reload, so no price has been read in
 * this page yet and the parsed value would still be the '$' default. */
export function caramelSetCurrencySymbol(sym) {
    if (typeof sym === 'string' && /^[$£€]$/.test(sym)) {
        _caramelLastCurrency = sym
        return true
    }
    return false
}

/* --------------------------------------------------  disclosure reveal
 *
 * The control that would reveal a promo box the shopper cannot currently see,
 * found from the box itself rather than from a per-store selector.
 *
 * "Visible" is the right test for whether to offer help — themes ship dead
 * coupon markup on pages that have no checkout. But it conflates two very
 * different situations: markup that is hidden because it is inert, and markup
 * hidden behind a disclosure the shopper can open in one tap. The QA sweep on
 * 2026-08-05 measured what the second costs:
 *
 *   - allbirds.com on a phone: Shopify collapses the order summary into a bar,
 *     and the discount field lives inside it. 30s on the cart drawer and 30s at
 *     checkout produced nothing; expanding the summary produced the prompt
 *     within the same second. An A/B/A across three reloads (1440 shows, 390
 *     doesn't, 1440 shows) confirmed it, and 900/700/500 were silent too — so
 *     this is small laptops and split screens as well as phones.
 *   - allposters.com at 1440: promo box behind "+ Add a Promo Code". Same
 *     signature — in the DOM, not visible, no prompt for 25s, prompt the moment
 *     the section was opened.
 *
 * Configs can already name that toggle (`showInput`), and stores that carry one
 * work fine; most simply never got one. This finds the toggle generically, from
 * the standard disclosure vocabulary, and is deliberately narrow: the control
 * must govern an ANCESTOR of the coupon input the config itself names, must be
 * visible, must not already be expanded, and must pass the order-button guard.
 * When nothing matches it returns null and behaviour is exactly as before.
 */
// Eight, as pickBestMatch: lindtusa.com's collapsed panel is the seventh
// ancestor of its input.
const CARAMEL_MAX_DISCLOSURE_DEPTH = 8
// Consumed by store-detect.js and coupon-runner.js (cross-file calls).
export function caramelDisclosureFor(el) {
    // Only ever for a box the shopper CAN'T see. A visible box needs no reveal.
    if (!el || _isVisible(el)) return null
    const usable = c =>
        c &&
        _isVisible(c) &&
        c.getAttribute?.('aria-expanded') !== 'true' &&
        !caramelIsForbiddenControl(c)
    let node = el
    for (let up = 0; up < CARAMEL_MAX_DISCLOSURE_DEPTH && node; up++) {
        node = node.parentElement
        if (!node) break
        // Native disclosure: <details> closed, <summary> opens it.
        if (node.tagName === 'DETAILS' && !node.open) {
            const summary = node.querySelector('summary')
            if (usable(summary)) return summary
        }
        // ARIA disclosure: some control elsewhere on the page names this
        // container in aria-controls. That is the pattern both measured stores
        // use, and it is how a screen-reader user finds the same toggle.
        if (node.id) {
            let controllers = []
            try {
                const id =
                    typeof CSS !== 'undefined' && CSS.escape
                        ? CSS.escape(node.id)
                        : node.id
                controllers = Array.from(
                    document.querySelectorAll(`[aria-controls="${id}"]`),
                )
            } catch {
                /* an id we can't express as a selector — try the next ancestor */
            }
            const toggle = controllers.find(usable)
            if (toggle) return toggle
        }
        // Magento's collapsible widget (mage/collapsible: the Luma cart's
        // "Apply Discount Code", and themes that wrap the whole discount
        // block in one): the closed panel is a [data-role="content"] whose
        // header, the element just before it, is the [data-role="title"]
        // the widget gives role="tab" and aria-expanded, but no
        // aria-controls. lindtusa.com (2026-10-27): the box sits in such a
        // panel, seven levels above the input, and the config's toggle
        // selectors no longer match it.
        if (
            node.getAttribute('data-role') === 'content' ||
            node.getAttribute('role') === 'tabpanel'
        ) {
            const header = node.previousElementSibling
            if (
                header &&
                (header.getAttribute('data-role') === 'title' ||
                    header.getAttribute('role') === 'tab') &&
                usable(header)
            )
                return header
        }
    }
    return null
}

/* The apply button of the box a config names, when the config's own apply
 * selector matches nothing on the page. lindtusa.com (2026-10-27): its Amasty
 * multi-coupon form ships Luma's box with the button renamed from
 * `button.action.apply` to `button.amcoupons-apply`, so the config found the
 * input and no button, and every code failed before it was typed.
 *
 * Found from the input itself and deliberately narrow: the input's own form,
 * only when that form is the coupon box (the input is its one field a shopper
 * types into) and has exactly one visible submit control. A form with a choice
 * is not ours to guess in. A second submit marked aria-hidden is no choice: no
 * shopper can reach it (Shopify's checkout carries one beside Apply since
 * 2026-12). The caller still runs every order-button guard. */
const CARAMEL_TYPED_FIELD_SEL =
    'input:not([type]), input[type="text"], input[type="email"], input[type="tel"], input[type="number"], input[type="search"], textarea'
export function caramelSubmitBesideInput(input) {
    const form = input?.form
    if (!form) return null
    const fields = Array.from(
        form.querySelectorAll(CARAMEL_TYPED_FIELD_SEL),
    ).filter(_isVisible)
    if (fields.length !== 1 || fields[0] !== input) return null
    const submits = Array.from(
        form.querySelectorAll(
            'button:not([type]), button[type="submit"], input[type="submit"]',
        ),
    ).filter(_isVisible)
    if (submits.length === 1) return submits[0]
    const offered = submits.filter(
        button => button.getAttribute('aria-hidden') !== 'true',
    )
    return offered.length === 1 ? offered[0] : null
}

/* --------------------------------------------------  navigation handoff
 *
 * Submitting a promo code on a classic (non-SPA) checkout is a form POST: the
 * page navigates, the content script and every overlay it drew are destroyed
 * mid-attempt, and everything the run knew dies with them. Measured on
 * 1800petmeds.com (QA sweep 2026-08-05): THEO20 took a real $14.78 off the
 * order and the user was told NOTHING for the ~180s they sat there — the fresh
 * document just re-inserted the "Try Caramel Coupons" pill, as if the extension
 * had never run. A win we actually delivered read as a dead feature.
 *
 * The discount-link path already survives its own (deliberate) reload through
 * the background's per-tab handoff; this is the same handoff for the path that navigates without
 * being asked. The crucial difference: this record carries only what we KNEW
 * BEFORE submitting — the code, its id, and the prices then on the page — and
 * never an outcome. At write time we genuinely do not know whether the code
 * landed, so the next document measures that for itself
 * (store-detect.js:_resumePendingSubmit). A record that guessed would put a
 * fabricated saving in the user's history.
 *
 * These live here, in the leaf, rather than beside the apply loop: the writer
 * (coupon-runner.js) and the reader (store-detect.js) are different files, and
 * store-detect loads FIRST — sharing a key through a top-level const would
 * depend on load order that doesn't hold.
 *
 * Held by the background, per tab and per origin (tab-handoff.js), never in
 * the page's sessionStorage: the store's own page can write that, and this
 * record decides whether a code is reported as having worked and what saving
 * is recorded. A pending attempt can never surface on another site or in
 * another tab, and it dies with the tab.
 */
/* Which handoffs this tab MAY have left with the background, so a page load
 * with nothing pending does not wait on the background to say so. The page can
 * write this too, and it only ever decides WHETHER to ask: a hint the page
 * forged gets the background's own answer, which is nothing, and a hint the
 * page removed can only lose what this tab left (no report, no saving, no next
 * hop), never make one up. Storage we cannot read means ask. */
const CARAMEL_HANDOFF_HINT = 'caramel_handoff_hint'
function _caramelHinted() {
    try {
        const v = JSON.parse(sessionStorage.getItem(CARAMEL_HANDOFF_HINT))
        return Array.isArray(v) ? v : []
    } catch {
        return null
    }
}
// Exported for tests/handoff-hint.test.mjs.
export function caramelHandoffMayExist(kind) {
    const h = _caramelHinted()
    return h === null || h.includes(kind)
}
/* Reads and consumes one handoff kind. A take the background did not answer
 * (caramelTabHandoff's null: a stalled or waking worker) is not "nothing
 * pending": the record may still be there. It is asked once more, and the hint
 * is cleared only once the background has answered, so a record a stall hid
 * is still asked for by the next document instead of being dropped with its
 * result card. */
async function _caramelTakeHandoff(kind) {
    if (!caramelHandoffMayExist(kind)) return null
    let r = await caramelTabHandoff('take', kind)
    if (r === null) r = await caramelTabHandoff('take', kind)
    if (r === null) return null
    _caramelHint(kind, false)
    return r.value ?? null
}
function _caramelHint(kind, on) {
    const h = _caramelHinted()
    if (h === null) return
    const next = on ? [...new Set([...h, kind])] : h.filter(k => k !== kind)
    try {
        if (next.length)
            sessionStorage.setItem(CARAMEL_HANDOFF_HINT, JSON.stringify(next))
        else sessionStorage.removeItem(CARAMEL_HANDOFF_HINT)
    } catch (err) {
        log('HANDOFF_HINT_UNWRITABLE', { error: String(err?.message || err) })
    }
}

// Consumed by coupon-runner.js (cross-file content-script call).
// finder: false, or the row kind ('total' | 'subtotal') the baseline was read
// from when the attempt ran on a box the promo-box finder picked
// (coupon-box-discovery.js). The page after the reload is then read by the
// finder's own reader on the same row kind, never by a config selector.
// Awaited BEFORE the submit: a submit that navigates never comes back.
export async function caramelMarkPendingSubmit(
    code,
    id,
    prices,
    finder = false,
) {
    _caramelHint('pending_submit', true)
    await caramelTabHandoff('set', 'pending_submit', {
        code,
        id: id ?? null,
        prices: (prices || []).filter(p => typeof p === 'number' && !isNaN(p)),
        t: Date.now(),
        finder: _caramelFinderKind(finder),
        finderRow: _caramelFinderRow(finder),
    })
}
function _caramelFinderKind(v) {
    // A finder record ({ kind, label, rows }) is a finder attempt even when
    // it names no kind: reading the config's total instead would compare it
    // against prices the finder captured.
    if (v && typeof v === 'object') v = v.kind || 'total'
    if (v === 'subtotal') return 'subtotal'
    return v === 'total' || v === true ? 'total' : false
}
// The total row a finder attempt measured ({ label, rows }), so the page the
// submit loads reads that row and not whichever "Total" renders first.
function _caramelFinderRow(v) {
    return v && typeof v.label === 'string' && v.rows > 0
        ? { label: v.label, rows: v.rows }
        : null
}
// Consumed by coupon-runner.js (cross-file content-script call).
export async function caramelClearPendingSubmit() {
    await caramelTabHandoff('clear', 'pending_submit')
    _caramelHint('pending_submit', false)
}
/* Reads AND consumes the record: a pending attempt is reported once, on the
 * document that follows it, or not at all. Returns null when there is nothing
 * to resume or the record is stale/unreadable. */
// Consumed by store-detect.js (cross-file content-script call).
export async function caramelTakePendingSubmit(maxAgeMs = 120000) {
    const st = await _caramelTakeHandoff('pending_submit')
    if (!st || typeof st.code !== 'string' || !st.code) return null
    // A record older than the window belongs to a visit the user has moved on
    // from; announcing it over an unrelated page would be noise, not news.
    if (!(Date.now() - (st.t || 0) < maxAgeMs)) return null
    return {
        code: st.code,
        id: st.id ?? null,
        prices: Array.isArray(st.prices)
            ? st.prices.filter(p => typeof p === 'number' && !isNaN(p))
            : [],
        finder: _caramelFinderKind(st.finder),
        finderRow: _caramelFinderRow(st.finderRow),
    }
}

/* A discount-link win reloads the page so the store's own UI shows the
 * applied code; the fresh document then records the saving and shows the
 * result. Held by the background like the pending submit above, for the same
 * reason: it carries the saving that is recorded. */
// Consumed by coupon-runner.js (cross-file content-script call).
export async function caramelHoldAppliedWin(win) {
    _caramelHint('applied', true)
    await caramelTabHandoff('set', 'applied', { ...win, t: Date.now() })
}
// Consumed by store-detect.js (cross-file content-script call).
export async function caramelTakeAppliedWin(maxAgeMs = 120000) {
    const st = await _caramelTakeHandoff('applied')
    if (!st || typeof st.code !== 'string' || !st.code) return null
    if (!(Date.now() - (st.t || 0) < maxAgeMs)) return null
    const saved = Number(st.saved)
    return {
        code: st.code,
        id: st.id ?? null,
        saved: Number.isFinite(saved) && saved > 0 ? saved : 0,
        currency:
            typeof st.currency === 'string' && /^[A-Z]{3}$/.test(st.currency)
                ? st.currency
                : null,
    }
}

/* A discount-link run the store's own page reloads under (T-13322).
 *
 * The link path measures every code on one page and reloads only once, on
 * purpose, after its win. A store theme can reload the cart page by itself
 * when the cart changes under it: neweracap.com, Firefox, 1.4.34 gate
 * (2026-11-03), reloaded at try 5 of 8 with FREE (-$55.99) already on the
 * cart. The run died with the document, and the shopper got the best code
 * with no card and the "Try Caramel" pill back, as if nothing had run.
 *
 * So the run keeps what it knows here while it probes, and the page the reload
 * puts up picks it up (store-detect.js _caramelResumeLinkRun). Nothing in it is
 * reported as a saving: the next page reads its own cart, as the run does.
 * Cleared on every way the run ends on its own page, so our own reload after a
 * win (which hands over through 'applied' instead) never resumes it. A record
 * that was already resumed once is not resumed again: a theme that reloads on
 * every cart change cannot keep a run going. */
// Consumed by coupon-runner.js (cross-file content-script call).
export async function caramelHoldLinkRun(state) {
    _caramelHint('link_run', true)
    await caramelTabHandoff('set', 'link_run', { ...state, t: Date.now() })
}
// Consumed by coupon-runner.js (cross-file content-script call).
export async function caramelClearLinkRun() {
    if (!caramelHandoffMayExist('link_run')) return
    await caramelTabHandoff('clear', 'link_run')
    _caramelHint('link_run', false)
}
const _caramelIsCode = v => typeof v === 'string' && v.length > 0
const _caramelIsMinor = v => Number.isInteger(v) && v >= 0
// Consumed by store-detect.js (cross-file content-script call).
export async function caramelTakeLinkRun(maxAgeMs = 120000) {
    const st = await _caramelTakeHandoff('link_run')
    if (!st || typeof st !== 'object') return null
    if (!(Date.now() - (st.t || 0) < maxAgeMs)) return null
    // The shopper pressed × before the reload: the run is over.
    if (_caramelRunStopped()) return null
    // The run's own list, in its own order: { code, id } for each code.
    const planned = Array.isArray(st.planned)
        ? st.planned
              .filter(c => c && _caramelIsCode(c.code))
              .map(c => ({ code: c.code, id: c.id ?? null }))
        : []
    if (!planned.length || !_caramelIsMinor(st.base)) return null
    if (!_caramelIsMinor(st.items) || st.items < 1) return null
    if (!_caramelIsMinor(st.next) || st.next > planned.length) return null
    const best = _caramelIsCode(st.bestCode) && _caramelIsMinor(st.bestTotal)
    const arrived =
        st.arrivedWith && _caramelIsCode(st.arrivedWith.code)
            ? st.arrivedWith
            : null
    return {
        base: st.base,
        items: st.items,
        planned,
        next: st.next,
        bestCode: best ? st.bestCode : null,
        bestId: best ? (st.bestId ?? null) : null,
        bestTotal: best ? st.bestTotal : st.base,
        currency: typeof st.currency === 'string' ? st.currency : null,
        arrivedWith: arrived,
        measured: _caramelIsMinor(st.measured) ? st.measured : 0,
        sawHollowDrop: st.sawHollowDrop === true,
        resumed: st.resumed === true,
    }
}

/* --------------------------------------------------  run continuity
 *
 * One click should test more than one code.
 *
 * On a classic form-POST cart, submitting a promo code is a full page load, so
 * exactly ONE code gets tried per click and the shopper has to press the pill
 * again for the next one. motoin.de and proaudiostar.com both work this way:
 * with 20 codes in the list that is 20 clicks and 20 page reloads, each one
 * ~10 seconds, to do what takes a single click on a Shopify cart. Nobody
 * finishes that. The codes at the bottom of the list are effectively unreachable
 * — which is where the untried ones are, because the sink puts them there.
 *
 * The record below carries a run across those navigations so the loop picks
 * itself up on the new page. It is deliberately small and strictly bounded, and
 * every bound exists to answer the same question: this submits real codes to a
 * real merchant without the shopper clicking again, so what stops it?
 *
 *   · it only ever exists because the shopper clicked — nothing else writes it
 *   · CARAMEL_RUN_MAX_HOPS caps how many navigations one click may cause
 *   · CARAMEL_RUN_MAX_AGE_MS caps the whole chain in wall-clock time
 *   · each hop consumes at least one code from the tried-set, which also
 *     survives the navigation, so a chain cannot revisit the same code
 *   · cancelling (× or Esc) writes the flag that ends it, because
 *     _caramelCancelled itself does not survive a page load: in ONE background
 *     step, and first as a stop mark in this tab's sessionStorage, which the
 *     next page reads before it claims anything. The page can write that mark
 *     too, and all it can do is stop a run.
 *   · the caller additionally refuses to continue on a page with no coupon box
 *
 * Held by the background, like the pending-submit record above: a run the
 * store's page could start would submit codes without the shopper's click.
 */
const CARAMEL_RUN_KEY = 'run'
const CARAMEL_RUN_STOP = 'caramel_run_stop'
function _caramelRunStopped() {
    try {
        return sessionStorage.getItem(CARAMEL_RUN_STOP) !== null
    } catch {
        return false
    }
}
function _caramelMarkRunStop(on) {
    try {
        if (on) sessionStorage.setItem(CARAMEL_RUN_STOP, '1')
        else sessionStorage.removeItem(CARAMEL_RUN_STOP)
    } catch (err) {
        log('RUN_STOP_UNWRITABLE', { error: String(err?.message || err) })
    }
}
const CARAMEL_RUN_MAX_HOPS = 6
const CARAMEL_RUN_MAX_AGE_MS = 180000
// Consumed by coupon-runner.js (cross-file content-script call).
export async function caramelBeginRun() {
    const run = (await caramelTabHandoff('get', CARAMEL_RUN_KEY))?.value
    /* A run already in flight — this is a hop of it, not a new one, so the hop
     * count and the clock carry on.
     *
     * Unless it was CANCELLED. That record is a tombstone: hops pinned at the
     * cap so no continuation can claim one. Treating it as "in flight" would
     * let a single × silence continuation for the rest of the tab — the
     * shopper presses the pill again, deliberately, and gets the
     * one-code-per-reload behaviour back with no way to recover short of
     * closing the tab. Pressing the pill IS the consent this whole mechanism
     * runs on, so it starts a fresh run. */
    if (run && typeof run === 'object' && !run.cancelled) return
    // The shopper's own click: an earlier stop no longer applies.
    _caramelMarkRunStop(false)
    _caramelHint('run', true)
    await caramelTabHandoff('set', CARAMEL_RUN_KEY, { hops: 0, t: Date.now() })
}
// Consumed by store-detect.js + UI-helpers.js (cross-file content-script call).
export async function caramelEndRun() {
    await caramelTabHandoff('clear', CARAMEL_RUN_KEY)
    _caramelHint('run', false)
}
/* Claims the next hop of an in-flight run, or returns null if there isn't one
 * to claim. Writing the increment here (rather than at the call site) is what
 * makes the cap hold even if a caller returns early afterwards. */
/* The discount a cart arrived with, held across the reloads of one run: its code
 * (when the page named one) and the prices before our first try. `stage` is
 * 'trying' while our codes go in, 'back' once theirs is being put back.
 * Answers whether the background kept it. */
// Consumed by coupon-runner.js and coupon-own-discount.js.
export async function caramelHoldArrived({
    code,
    maybe,
    prices,
    stage = 'trying',
    unsure = false,
}) {
    _caramelHint('arrived', true)
    const r = await caramelTabHandoff('set', 'arrived', {
        code,
        maybe,
        prices,
        stage,
        unsure,
        path: location.pathname,
    })
    return r !== null
}
// Consumed by coupon-runner.js and store-detect.js.
export async function caramelHeldArrived() {
    if (!caramelHandoffMayExist('arrived')) return null
    let r = await caramelTabHandoff('get', 'arrived')
    if (r === null) r = await caramelTabHandoff('get', 'arrived')
    const v = r?.value
    if (!v || typeof v !== 'object' || !Array.isArray(v.prices)) return null
    return {
        code: typeof v.code === 'string' && v.code ? v.code : null,
        maybe: typeof v.maybe === 'string' && v.maybe ? v.maybe : null,
        prices: v.prices.filter(p => Number.isFinite(p)),
        stage: v.stage === 'back' ? 'back' : 'trying',
        unsure: v.unsure === true,
        path: typeof v.path === 'string' ? v.path : '',
    }
}
// Consumed by coupon-runner.js and store-detect.js.
export async function caramelForgetArrived() {
    if (!caramelHandoffMayExist('arrived')) return
    await caramelTabHandoff('clear', 'arrived')
    _caramelHint('arrived', false)
}
// Consumed by store-detect.js (cross-file content-script call).
export async function caramelClaimRunHop() {
    if (!caramelHandoffMayExist('run')) return null
    // The shopper pressed × on the page before this one.
    if (_caramelRunStopped()) {
        _caramelMarkRunStop(false)
        await caramelEndRun()
        return null
    }
    // An unanswered read (null) is not "no run": ask once more, as a take does.
    let answer = await caramelTabHandoff('get', CARAMEL_RUN_KEY)
    if (answer === null)
        answer = await caramelTabHandoff('get', CARAMEL_RUN_KEY)
    const run = answer?.value
    if (!run) return null
    if (typeof run !== 'object' || run.cancelled) {
        await caramelEndRun()
        return null
    }
    const hops = Number(run.hops) || 0
    const startedAt = Number(run.t) || 0
    if (hops >= CARAMEL_RUN_MAX_HOPS) {
        await caramelEndRun()
        return null
    }
    if (!(Date.now() - startedAt < CARAMEL_RUN_MAX_AGE_MS)) {
        await caramelEndRun()
        return null
    }
    // Only over the record just read: a cancel that landed in between wins.
    const saved = await caramelTabHandoff(
        'replace',
        CARAMEL_RUN_KEY,
        { hops: hops + 1, t: startedAt },
        run,
    )
    if (saved?.saved !== 'saved') return null
    return { hops: hops + 1, remaining: CARAMEL_RUN_MAX_HOPS - (hops + 1) }
}
/* Whether the document a run is applying on has started to navigate away.
 *
 * A form-POST cart answers a code on the page its submit loads, and the store
 * can be slower to send that POST than an attempt waits. 4inkjets.com
 * (Magento, 2026-10-27, T-9245): the POST left 9 s after the click, one second
 * before the 10 s wait ran out. The runner judged the code on the old page,
 * cleared the pending submit the next page reads, ended the run, and drew its
 * end card; the reload then wiped the card and loaded a page with nothing to
 * resume. The shopper saw the run vanish.
 *
 * beforeunload fires when a cross-document navigation starts, before the
 * request goes out, in every browser we ship to. The Navigation API's navigate
 * event says the same thing a beat earlier where it exists; a same-document
 * navigation (a SPA cart moving its address bar) is not leaving. Either can be
 * cancelled after the fact, which is why the caller only ever WAITS on this
 * and then carries on if the page is still here. */
// Consumed by coupon-runner.js (cross-file content-script call).
export function caramelWatchPageLeaving() {
    let leaving = false
    const onBeforeUnload = () => {
        leaving = true
    }
    const onNavigate = e => {
        if (e?.destination?.sameDocument === false) leaving = true
    }
    const nav = globalThis.navigation
    window.addEventListener('beforeunload', onBeforeUnload)
    nav?.addEventListener?.('navigate', onNavigate)
    return {
        isLeaving: () => leaving,
        // A navigation that was cancelled (the page vetoed it, or a
        // beforeunload prompt was answered "stay") leaves this document live.
        reset: () => {
            leaving = false
        },
        stop: () => {
            window.removeEventListener('beforeunload', onBeforeUnload)
            nav?.removeEventListener?.('navigate', onNavigate)
        },
    }
}

/* The × and Esc set _caramelCancelled, which dies with the document. A chain
 * spans documents, so "stop" has to be written down, and before the store's
 * form POST can take this document away: the stop mark is written at once,
 * and the tombstone in ONE background step sent at once (a read, then a write
 * after its reply, would lose the write to the navigation). */
// Consumed by UI-helpers.js (cross-file content-script call).
export async function caramelCancelRun() {
    _caramelMarkRunStop(true)
    await caramelTabHandoff('replace', CARAMEL_RUN_KEY, {
        hops: CARAMEL_RUN_MAX_HOPS,
        t: 0,
        cancelled: 1,
    })
}

/* --------------------------------------------------  selector helper
 * Configs may store either a CSS selector or an XPath expression. The agent
 * picks whichever uniquely identifies the element on each store. Detect by
 * leading char and dispatch to the right DOM API.
 *   "input#code"           → CSS  → querySelector
 *   "//input[@id='code']"  → XPath → document.evaluate
 *   "(//div)[2]"           → XPath
 */
// Exported for tests/shared-utils.test.mjs, which characterizes it directly.
export function _isXPath(sel) {
    if (typeof sel !== 'string' || !sel) return false
    const t = sel.trim()
    return t.startsWith('/') || t.startsWith('(/') || t.startsWith('./')
}
export function qOne(sel, root) {
    if (!sel) return null
    root = root || document
    try {
        if (_isXPath(sel)) {
            const res = document.evaluate(
                sel,
                root,
                null,
                XPathResult.FIRST_ORDERED_NODE_TYPE,
                null,
            )
            return res.singleNodeValue
        }
        return root.querySelector(sel)
    } catch {
        return null
    }
}
export function qAll(sel, root) {
    if (!sel) return []
    root = root || document
    try {
        if (_isXPath(sel)) {
            const res = document.evaluate(
                sel,
                root,
                null,
                XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
                null,
            )
            const out = []
            for (let i = 0; i < res.snapshotLength; i++)
                out.push(res.snapshotItem(i))
            return out
        }
        return Array.from(root.querySelectorAll(sel))
    } catch {
        return []
    }
}

/* The first element a config's selector LIST matches, trying each selector in
 * the list's order (T-12490). A config lists the store's own total first and a
 * broad fallback after it; querySelector(list) instead returns the first match
 * in the PAGE, and BigCommerce draws the Subtotal's [data-test="cart-price-value"]
 * above [data-test="cart-total"]: store.franklinplanner.com read $17.95 while
 * FPBDAY took the grand total to $14.36. Splits on top-level commas only, never
 * inside (), [] or quotes, so :is(a, b), [x="a,b"] and an XPath part stay whole. */
// An XPath part is evaluated as XPath (qOne), so a list mixing CSS and XPath,
// which querySelector threw on, reads its parts too. `accept` skips a match.
export function qFirstOfList(sel, root, accept = Boolean) {
    let depth = 0
    let quote = ''
    let from = 0
    for (let i = 0; sel && i <= sel.length; i++) {
        const ch = sel[i]
        if (ch === '\\') i++
        else if (quote) quote = ch === quote ? '' : quote
        else if (ch === '"' || ch === "'") quote = ch
        else if (ch === '(' || ch === '[') depth++
        else if (ch === ')' || ch === ']') depth--
        else if (!depth && (ch === ',' || i === sel.length)) {
            const el = qOne(sel.slice(from, i).trim(), root)
            if (accept(el)) return el
            from = i + 1
        }
    }
    return null
}

// The element a priceContainer is read from (getPrice, and the element the
// apply wait watches): the first part in list order whose match is shown and
// holds an amount, else one that holds an amount, else the first match. A
// first part that matches an empty skeleton or a hidden twin must not hide a
// later part's total (page order used to reach it).
const _caramelHasMoney = el => !!el && caramelFindMoney(el.innerText).length > 0
export function caramelPriceElement(sel) {
    return (
        qFirstOfList(sel, null, el => _caramelHasMoney(el) && _isVisible(el)) ||
        qFirstOfList(sel, null, _caramelHasMoney) ||
        qFirstOfList(sel)
    )
}
