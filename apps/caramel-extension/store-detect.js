// owns: supported-store cache, checkout detection, init hook (STORE_CACHE_*, _getCacheTtl, getDomainRecord, _hostMatchesDomain, isCheckout, getCachedCodes, tryInitialize, startCheckoutDetection).
//
// An ES module since the WXT P1 port (2026-08-12). The old "load after:
// caramel-env.js, caramel-base.js, dom-utils.js" manifest ordering is now
// structural — every symbol this file reads arrives through an import below.
//
// There is no init() export because there is nothing to initialize: this file
// registers no listener, touches no DOM and calls no browser API at module
// scope. Its two column-0 statements (`getDomainRecord.cache = null` and the
// `_caramelCodes` guard) seed module-private caches and MUST stay at module
// scope — coupon-fetch and coupon-runner call getDomainRecord/getCachedCodes
// without this file being "started" first. The detection work all hangs off
// startCheckoutDetection(), which inject.js and coupon-runner.js call.
//
// The real cycles through this file are with coupon-fetch and coupon-runner
// (both import from here and are imported here). dom-utils is NOT one of
// them — it imports only caramel-base; the old claim of a dom-utils cycle was
// comment noise in the pre-port sources. Every imported binding below is read
// at CALL time, never during module evaluation, so no TDZ hazard exists.
import {
    caramelOwnHost,
    caramelRecordSaving,
    caramelSendMessage,
    currentBrowser,
    log,
    logError,
    recordTiming,
    sleep,
} from './caramel-base.js'
import { CARAMEL_ENV } from './caramel-env.js'
import {
    armCodeCapture,
    caramelNoteCheckoutForCapture,
} from './code-capture.js'
import {
    _getTriedCodes,
    caramelCodeOnOrder,
    caramelForgetTriedOnNewCart,
    caramelPostNavigationVerdict,
    caramelSinkTriedCodes,
    probeCartJson,
} from './coupon-apply.js'
import {
    caramelCouponBoxDiscoveryOn,
    caramelLoadedFinder,
    caramelLoadFinder,
} from './coupon-box-finder-loader.js'
import { fetchCoupons } from './coupon-fetch.js'
import {
    CARAMEL_CHECK_ORDER_MESSAGE,
    caramelArrivedCodeList,
    caramelArrivedMessage,
    caramelGiveBackArrived,
    caramelGiveBackHeld,
    caramelOnArrivedPage,
    caramelPaysMore,
} from './coupon-own-discount.js'
import {
    caramelCreditSettles,
    caramelSettleWindowMs,
    reportOutcome,
    startApplyingCoupons,
} from './coupon-runner.js'
import {
    _caramelLastOwed,
    caramelAwaitStoreHost,
    caramelBaselineFor,
    caramelClaimRunHop,
    caramelCouponAnchors,
    caramelCurrencyCode,
    caramelDisclosureFor,
    caramelEndRun,
    caramelForgetArrived,
    caramelHeldArrived,
    caramelSetCurrencySymbol,
    caramelStoreHost,
    caramelTakeAppliedWin,
    caramelTakeLinkRun,
    caramelTakePendingSubmit,
    getPrice,
    pickBestMatch,
    qOne,
    waitForElement,
} from './dom-utils.js'
import {
    hideTestingModal,
    insertCaramelPrompt,
    showFinalModal,
    showTestingModal,
} from './UI-helpers.js'

/* --------------------------------------------------  config cache */
const STORE_CACHE_KEY = 'caramel_supported_stores'
const STORE_CACHE_PROD_TTL = 60 * 60 * 1000 // 1 hour
const STORE_CACHE_DEV_TTL = 0 // bypass cache in a development-stamped build
// One retry, because the measured failure is a cold connection: the first
// fetch of the bulk store list is the slow one and the retry lands quickly.
const STORE_FETCH_ATTEMPTS = 2
const STORE_FETCH_RETRY_DELAY_MS = 750
// Must exceed background.js's FETCH_TIMEOUT_BULK_MS (30s) so we never abandon
// a request the worker is still serving.
const STORE_FETCH_MESSAGE_TIMEOUT_MS = 35000

function _getCacheTtl() {
    return CARAMEL_ENV.isProduction ? STORE_CACHE_PROD_TTL : STORE_CACHE_DEV_TTL
}

/* The list is cached packed (2026-10-30, T-10681). Served as JSON it is 1.5 MB
 * for 3,008 stores, and Safari refused to keep that ("Exceeded storage quota",
 * Sentry CARAMEL-1D on a fresh install): the extension has no unlimitedStorage
 * and Safari's cap is far below Chrome's. Most rows share their selectors
 * (6,880 distinct values across 3,008 rows), so each distinct value is kept
 * once and a row is a flat list of [key index, value index] pairs, about 0.6
 * MB. An entry without `v` is the old { data } shape and is still read. */
const STORE_CACHE_FORMAT = 2

function _indexIn(at, list, x) {
    if (!at.has(x)) {
        at.set(x, list.length)
        list.push(x)
    }
    return at.get(x)
}

export function _packStoreList(rows) {
    const keys = []
    const vals = []
    const keyAt = new Map()
    const valAt = new Map()
    return {
        v: STORE_CACHE_FORMAT,
        keys,
        vals,
        rows: rows.map(r =>
            Object.entries(r).flatMap(([k, val]) => [
                _indexIn(keyAt, keys, k),
                _indexIn(valAt, vals, val),
            ]),
        ),
    }
}

export function _unpackStoreList(entry) {
    if (entry?.v === undefined) return entry?.data
    if (entry.v !== STORE_CACHE_FORMAT || !Array.isArray(entry.rows)) return
    return entry.rows.map(pairs => {
        const row = {}
        for (let i = 0; i < pairs.length; i += 2)
            row[entry.keys[pairs[i]]] = entry.vals[pairs[i + 1]]
        return row
    })
}

// A refused write used to be an unhandled rejection on the shopper's page.
// Chrome reports it through lastError on the callback, Safari by rejecting
// the promise set() returns, so both are watched and reported once.
function _writeStoreCache(list) {
    const entry = { ..._packStoreList(list), ts: Date.now() }
    let reported = false
    const refused = err => {
        if (reported) return
        reported = true
        logError('storeCacheWrite', err)
        recordTiming('STORE_CACHE_WRITE_FAILED', {
            error: String(err?.message || err),
            bytes: JSON.stringify(entry).length,
        })
    }
    try {
        const pending = currentBrowser.storage.local.set(
            { [STORE_CACHE_KEY]: entry },
            () => {
                const err = currentBrowser.runtime?.lastError
                if (err) refused(err)
            },
        )
        if (typeof pending?.catch === 'function') pending.catch(refused)
    } catch (err) {
        refused(err)
    }
}

export async function getDomainRecord(domain) {
    if (!getDomainRecord.cache) {
        const ttl = _getCacheTtl()
        // Check chrome.storage.local for a recent cached copy first
        try {
            const stored =
                ttl > 0
                    ? await new Promise(r =>
                          currentBrowser.storage.local.get(
                              [STORE_CACHE_KEY],
                              r,
                          ),
                      )
                    : null
            const entry = stored?.[STORE_CACHE_KEY]
            const list = _unpackStoreList(entry)
            if (ttl > 0 && list?.length && Date.now() - entry.ts < ttl) {
                getDomainRecord.cache = list
                log('Loaded supported domains from local cache')
            }
        } catch {
            /* storage read failed, proceed to API */
        }

        // Fetch fresh configs from the backend.
        //
        // "The API answered with a list" and "we never reached the API" are
        // different facts and must not collapse into the same one. They used
        // to: any failure left the cache null, and a null cache reads as "this
        // domain isn't supported" — visually identical to a store we don't
        // cover. That is how a slow network became fleet-wide silence with
        // nothing logged (2026-08-07).
        //
        // So a failure is retried once, then falls through to the expired
        // cache below, and is recorded either way. An empty-but-successful
        // answer is a real answer: it is not retried and not cached, which
        // leaves the cache unpoisoned so a later call can still succeed.
        if (!getDomainRecord.cache) {
            let failure = null
            for (let attempt = 0; attempt < STORE_FETCH_ATTEMPTS; attempt++) {
                if (attempt > 0) await sleep(STORE_FETCH_RETRY_DELAY_MS)
                try {
                    const resp = await caramelSendMessage(
                        { action: 'fetchSupportedStores' },
                        STORE_FETCH_MESSAGE_TIMEOUT_MS,
                    )
                    // The worker reports its own fetch failures in-band rather
                    // than by rejecting, so an `error` field is a failure too.
                    if (resp?.error) {
                        failure = String(resp.error)
                        continue
                    }
                    failure = null
                    // Only a real list is kept, and only a kept list makes
                    // the store list known (see caramelStoreListKnown): an
                    // empty or malformed answer says nothing about which
                    // stores have a config.
                    if (
                        Array.isArray(resp?.supported) &&
                        resp.supported.length > 0
                    ) {
                        getDomainRecord.cache = resp.supported
                        _writeStoreCache(resp.supported)
                        log('Loaded supported domains from API')
                    }
                    break
                } catch (e) {
                    failure = String(e?.message || e)
                }
            }
            if (failure) {
                // Loud where we can read it: this is the difference between
                // diagnosing a silent install in seconds and bisecting for a
                // night.
                logError('fetchSupportedStores', failure)
                recordTiming('STORE_LIST_FETCH_FAILED', { error: failure })
            }
        }

        // If API failed, try expired cache as last resort
        if (!getDomainRecord.cache) {
            try {
                const stored = await new Promise(r =>
                    currentBrowser.storage.local.get([STORE_CACHE_KEY], r),
                )
                const list = _unpackStoreList(stored?.[STORE_CACHE_KEY])
                if (list?.length) {
                    getDomainRecord.cache = list
                    log('Loaded supported domains from expired cache')
                }
            } catch {
                /* nothing we can do */
            }
        }
    }
    // The most specific row wins, not the first. oldnavy.gap.com has its own
    // row, but gap.com is served before it, and a first-match scan gave Old
    // Navy's cart Gap's row: Gap's codes, Gap's selectors. 31 configured
    // stores in the 2026-10-16 list were shadowed by a parent store that way.
    // Specificity is the domain without its www. label, so a www. row and a
    // bare row of the same store tie, and the earlier row keeps it, as before.
    // A www. row only reaches hosts other than its own through that
    // normalisation; there it gives way to a bare row of the same store.
    //
    // A <shop>.myshopify.com host matched only by its shop label ranks below
    // every real match and keeps list order among its matches: the label says
    // nothing about which of princesspolly.com and princesspolly.com.au it
    // is, and ranking those by length would pick a row by the length of its
    // country suffix.
    const host = String(domain).toLowerCase()
    let best
    let bestRank = -1
    for (const r of getDomainRecord.cache || []) {
        if (!_hostMatchesDomain(host, r.domain)) continue
        const d = String(r.domain).toLowerCase()
        const rank = !_hostIsUnderDomain(host, d)
            ? 0
            : _withoutWww(d).length * 2 +
              (d.startsWith('www.') && d !== host ? 0 : 1)
        if (rank > bestRank) {
            best = r
            bestRank = rank
        }
    }
    return best
}
getDomainRecord.cache = null

/* The finder and the server's pick run only where the store list says a host
 * has no config. Without a list (the fetch failed, or the answer was empty or
 * not a list, and nothing is cached) that cannot be known, and every
 * configured store would read as one with none, so neither runs. */
export function caramelStoreListKnown() {
    return Array.isArray(getDomainRecord.cache)
}

// Match the active hostname to a supported-store domain. Accept an exact match,
// a real dotted subdomain (www./checkout./secure.<domain>), or a hyphen-prefixed
// checkout host (gapfactory-style `secure-<brand>.gapfactory.com`). Plain
// substring matching (the old behavior) false-matched unrelated hosts —
// `art.com` ⊂ `walmart.com`, `bestbuy.com` ⊂ `notbestbuy.com`, even
// `target.com` ⊂ `evil-target.com.attacker.net` — which would apply the wrong
// store's selectors to an unrelated site. Require a label boundary (start, '.'
// or '-') so only genuine same-site hosts match.
// Hyphen-joined checkout hosts are real (`secure-athleta.gap.com` serves
// `athleta.gap.com`'s checkout) but a bare "any prefix + '-'" rule also lets
// an ATTACKER-registered `evil-target.com` inherit `target.com`'s selectors
// and coupons. Every genuine hyphen host in the catalog is a known checkout
// prefix in front of a store that is a SUBDOMAIN of its registrable domain
// (`athleta` under `gap.com`), so require BOTH: an allow-listed prefix label,
// and a prefix that lands on a label below the registrable domain. Then
// `secure-athleta.gap.com` is still gap.com's own host, while
// `secure-target.com` and `secure-emmabridgewater.co.uk` are different
// registrable domains anyone could buy, and get nothing.
const HYPHEN_CHECKOUT_PREFIXES = new Set([
    'secure',
    'checkout',
    'www',
    'shop',
    'store',
])
// Two-label public suffixes, where a registrable domain has three labels
// (`x.co.uk`). Not the whole public-suffix list: the suffixes the store list
// uses plus the common country ones. A suffix missing here makes `x.<suffix>`
// look like a subdomain of `<suffix>` and lets its hyphen hosts match, which
// is how the rule behaved for every suffix before.
const TWO_LABEL_PUBLIC_SUFFIXES = new Set([
    'co.uk',
    'org.uk',
    'me.uk',
    'ac.uk',
    'com.au',
    'net.au',
    'org.au',
    'co.nz',
    'net.nz',
    'co.jp',
    'ne.jp',
    'com.br',
    'com.mx',
    'co.za',
    'com.sg',
    'com.hk',
    'co.in',
    'com.tr',
    'com.cn',
    'co.kr',
    'com.ar',
    'com.co',
    'com.my',
    'com.ph',
    'com.tw',
    'co.il',
    'co.id',
    'co.th',
])
// Does the domain have a label below its registrable domain?
function _isUnderRegistrableDomain(domain) {
    const labels = domain.split('.')
    const suffixLabels = TWO_LABEL_PUBLIC_SUFFIXES.has(
        labels.slice(-2).join('.'),
    )
        ? 2
        : 1
    return labels.length > suffixLabels + 1
}
/* A Shopify store's own checkout can live on its <shop>.myshopify.com host
 * rather than on the brand domain. 5starnutritionusa.com does exactly this
 * (QA sweep 2026-08-05): the shopper adds $44.99, hits checkout, lands on
 * 5starnutritionusa.myshopify.com — and the extension goes dark at the one
 * moment it matters, because the config's domain is the brand host and no
 * suffix rule connects the two. No coupon fetch happens at all.
 *
 * Matched on the shop LABEL equalling the config domain's first label, which
 * is how a store's myshopify host is named when it maps to its brand domain.
 * Deliberately narrow: the suffix is the fixed, Shopify-owned `myshopify.com`,
 * so this cannot be used to inherit another store's config the way a bare
 * "any prefix" rule could — nobody can register `target.myshopify.com` and
 * become target.com without Shopify handing them that shop name.
 *
 * Stores whose shop name does NOT match their brand label (naturepedic's is
 * `0vjjgk-zp.myshopify.com`) are not helped by this and still need their own
 * catalogue row; this fixes the aligned majority, not every case.
 */
const CARAMEL_SHOPIFY_HOST_SUFFIX = '.myshopify.com'
const _withoutWww = d => d.replace(/^www\./, '')
function _shopifyShopHostMatches(host, domain) {
    if (!host.endsWith(CARAMEL_SHOPIFY_HOST_SUFFIX)) return false
    const shop = host.slice(0, -CARAMEL_SHOPIFY_HOST_SUFFIX.length)
    // One label only: `a.b.myshopify.com` is not a shop host.
    if (!shop || shop.includes('.')) return false
    // The row as written: a www. row names no shop (`www.usa.canon.com` is not
    // the `usa` shop, and www.myshopify.com is Shopify's own site).
    const brandLabel = domain.split('.')[0]
    return !!brandLabel && brandLabel !== 'www' && shop === brandLabel
}

// Exported for tests/host-matches-domain.test.mjs, which pins this boundary
// directly (the rest of the file reaches it through getDomainRecord).
export function _hostMatchesDomain(host, domain) {
    if (!host || !domain) return false
    host = String(host).toLowerCase()
    domain = String(domain).toLowerCase()
    return (
        _hostIsUnderDomain(host, domain) ||
        _shopifyShopHostMatches(host, domain)
    )
}

// The host is the row's domain, a subdomain of it, or one of its hyphen
// checkout hosts. The myshopify rule is separate: it names a store by its
// first label only, so it is weaker evidence (see getDomainRecord).
function _hostIsUnderDomain(host, domain) {
    // A row written as www.x.com describes the store x.com: it matches x.com
    // and x.com's subdomains exactly as a bare x.com row does.
    domain = _withoutWww(domain)
    if (host === domain) return true
    const i = host.length - domain.length
    if (i <= 0) return false
    if (host.slice(i) !== domain) return false
    const sep = host[i - 1]
    if (sep === '.') return true
    if (sep !== '-') return false
    return (
        HYPHEN_CHECKOUT_PREFIXES.has(host.slice(0, i - 1)) &&
        _isUnderRegistrableDomain(domain)
    )
}

/* --------------------------------------------------  checkout detector */

/* Does this URL name a cart or checkout? Generic across platforms — a word in
 * the path, never a store-specific rule. Used only to decide whether a live
 * cart probe is worth making, so a miss costs nothing but a missed probe.
 * `bag` is deliberately absent here: /collections/bag is a product category
 * on a great many stores, and the prompt has no business appearing there. The
 * bag is a cart only as a whole page of its own, CARAMEL_BAG_FILE_RE below.
 *
 * The word must END its path segment. It may begin mid-segment (/shopping-cart
 * is a cart), but a segment that CONTINUES past it is a slug that merely starts
 * with the word — /products/cart-organizer is a product, and it used to be read
 * as a checkout, prompt and cart probe and all. Trading /cart-page away is the
 * price, and it is the cheap side of that trade: a missed probe costs nothing,
 * a prompt on the wrong page is the defect this whole file guards against.
 *
 * One continuation is allowed: a short number on a segment that IS the word
 * (/cart-2/). That is how WordPress names a page whose slug was taken, and
 * WooCommerce carts live there; measured on a live store whose cart is /cart-2/
 * and which was never offered a code. Only there: /products/golf-cart-3,
 * /collections/gift-basket-50 and /blog/checkout-2024 are not carts, and a
 * product slug does not stop at a number (/products/cart-2-pack stays out).
 *
 * The older platforms' spellings (/cart.php, /mycart) are a separate rule,
 * _caramelCartFilePath below, because they are only safe at the top of a path. */
// Localised stores (WooCommerce and PrestaShop translate the page slugs) name
// the same pages in their own language: /warenkorb/ + /kasse/, /winkelmand/ +
// /afrekenen/, /carrito/ + /finalizar-compra/, /koszyk/, /varukorg/, /kassa/.
// Only words that are never a product's name are here; a cart word that is
// also something a store sells (panier, cesta, kurv) is CARAMEL_CART_FILE_RE's.
const CARAMEL_CART_WORDS =
    'cart|carts|basket|checkout|checkouts|warenkorb|kasse|winkelwagen|winkelmand|afrekenen|carrito|carrello|carrinho|finalizar-compra|koszyk|varukorg|kassa|ostoskori|handlekurv'
const CARAMEL_CART_PATH_RE = new RegExp(
    `(?:^|[/\\-_])(${CARAMEL_CART_WORDS})(?:[/?#]|$)|(?:^|\\/)(?:${CARAMEL_CART_WORDS})-\\d\\d?(?:[/?#]|$)`,
    'i',
)

/* The cart page in an older platform's spelling: a file extension (/cart.php is
 * every BigCommerce cart) or the word joined to my/view/show/shop(ping)
 * (/mycart, /my_cart.aspx, /ShoppingCart.asp). Measured: six of the stores the
 * live runs left silent had a promo box and a total in plain view on exactly
 * these pages, and the finder was never asked.
 *
 * Only as the LAST segment of the PATH, and only when every segment before it is
 * a locale or a word that names the store's own shop (/en/cart.html,
 * /shop/basket.aspx). Anywhere else the same spelling is a page about carts:
 * /products/shopping-cart.html and /garden/cart.html are products (Magento names
 * its product pages .html), /help/checkout.html is a help page, and a query
 * string (?redirect=/cart.php) is not where the shopper is. */
// The localised cart and checkout words that are also things a store sells
// (a panier, a cesta and a kurv are baskets; a caisse is a crate) count only
// here, as the whole last segment under a locale or the shop's own name:
// /fr/panier and /commande are PrestaShop's cart and checkout, while
// /products/panier-osier and /collections/panier stay product pages.
const CARAMEL_CART_FILE_RE =
    /^(?:(?:my|view|show|shop|shopping)[-_]?)?(?:cart|carts|basket|checkout|checkouts|panier|cesta|kurv|caisse|commande|pagamento|kassan|zamowienie)(?:\.(?:php|aspx?|html?|jsp|cfm|do))?$/i
/* A parent may also be the shop's own name for itself: store or shop, with no
 * prefix or a generic one (/webshop/, /eshop/, /onlinestore/), or after the
 * start of the store's OWN name (/acestore/ on acefitness.org and on
 * shop.acefitness.org, measured with a promo box and a total in view). That
 * last form is the capture group, at least three letters, and the caller
 * checks it against the start of one of the host's own labels: any other
 * prefix is an ordinary word (/workshop/, /giftshop/, /bishop/), and two
 * letters are too few to name a store (/restore/ on restorationhardware.com).
 * A bare web is the server's own folder for the shop's pages, like app
 * (halloweenexpress.com's cart is /web/shoppingcart, measured 2026-10-31
 * with a promo box and a total in view). */
const CARAMEL_CART_FILE_PARENT_RE =
    /^(?:[a-z]{2}(?:[-_][a-z]{2})?|(?:e|web|online|([a-z]{3,}))?(?:store|shop)|checkout|cart|basket|secure|orders?|app|web)$/i

/* A path segment that is an action on the cart, written as one word
 * (/app/manageCart/showManageOrder, the hosted order form of a checkout
 * platform many small stores use). Only verbs, and only the WHOLE segment, and
 * only near the top of the path under the same parents as a cart file, with
 * at most one segment after it (the page the action opens): /products/viewcart,
 * /docs/api/viewcart and /viewcart/help/how-to/faq are pages ABOUT the action. */
const CARAMEL_CART_ACTION_SEGMENT_RE = /^(?:manage|view)[-_]?(?:cart|basket)$/i

/* The shopping bag as a page (/bag on ulta.com, /shopping-bag, /en-us/mybag).
 * Stricter than a cart file: the whole last segment is the bag, singular, and
 * only locales may come before it. /handbags, /bags/leather-tote,
 * /products/tote-bag, /collections/bag and /shop/bag are product pages or
 * categories on many stores. */
const CARAMEL_BAG_FILE_RE =
    /^(?:(?:my|view|shopping)[-_]?)?bag(?:\.(?:php|aspx?|html?|jsp|cfm|do))?$/i
// A locale is read by its shape (en, en-us, en_GB), the same shape the cart
// file's parents already accept, not by a list of real language and country
// codes. Any two letters therefore pass (/xy/bag), and what that admits is
// still only a page whose whole last segment is the bag; a list of every
// language and country code would cost more bytes than that case is worth.
const CARAMEL_LOCALE_SEGMENT_RE = /^[a-z]{2}(?:[-_][a-z]{2})?$/i

// Exported for tests/cart-capability-gate.test.mjs (the store-name parent pins).
export function _caramelCartFilePath(pathname, hostname = location.hostname) {
    // A ;jsessionid=… (or any ;param) belongs to the server, not the page name.
    const segs = String(pathname || '')
        .replace(/;[^/]*/g, '')
        .split('/')
        .filter(Boolean)
    if (
        segs.length < 4 &&
        CARAMEL_BAG_FILE_RE.test(segs.at(-1)) &&
        segs.slice(0, -1).every(seg => CARAMEL_LOCALE_SEGMENT_RE.test(seg))
    )
        return true
    // Where the cart word sits: an action in the first two segments, or a cart
    // file as the last of at most three. Everything before it must be a parent.
    let at = segs
        .slice(0, 2)
        .findIndex(seg => CARAMEL_CART_ACTION_SEGMENT_RE.test(seg))
    if (segs.length - at > 2) at = -1
    if (at < 0 && segs.length < 4 && CARAMEL_CART_FILE_RE.test(segs.at(-1)))
        at = segs.length - 1
    // The store's own labels, without www and the top-level domain.
    const labels = String(hostname || '')
        .toLowerCase()
        .split('.')
        .slice(0, -1)
        .filter(l => l !== 'www')
    return (
        at >= 0 &&
        segs.slice(0, at).every(seg => {
            const m = CARAMEL_CART_FILE_PARENT_RE.exec(seg)
            return (
                m &&
                (!m[1] || labels.some(l => l.startsWith(m[1].toLowerCase())))
            )
        })
    )
}

/* A query key that means "the cart drawer is open".
 *
 * Stores that answer /cart with a redirect say so in the query instead:
 * ?openCartDrawer=true, ?open_cart=1, ?cart-drawer=1. This matches the SHAPE of
 * such a key — an optional verb, the cart noun, an optional panel noun, in any
 * of the casings and separators the web writes them in — and never one store's
 * literal parameter. That distinction is what the ban above is about: a rule
 * naming a store (or a store's own parameter, which is the same thing wearing a
 * different hat) is still out of bounds; a rule about URL shape holds for every
 * store that writes its URL that way.
 *
 * `view` earns its place the same way the rest did: chomps.com and
 * drsquatch.com both answer /cart with a redirect to `/?viewcart=true`
 * (measured 2026-08-06). The alternation had been written from the two stores
 * in front of us at the time and stopped there, so the plainest verb of the set
 * was the one missing — chomps carries 15 catalogue codes and the extension was
 * silent on its own cart page.
 *
 * Anchored at both ends so `?discart=1` or `?cartoon=1` cannot ride in. */
const CARAMEL_CART_INTENT_PARAM_RE =
    /^(?:(?:open|show|toggle|view)[-_]?)?(?:cart|basket|minicart)(?:[-_]?(?:drawer|panel|modal|flyout))?$/i

/* Values that mean the flag is OFF. The key alone is not the signal — a store
 * that writes ?cart=false is telling us the drawer is closed. */
const CARAMEL_FALSY_FLAG_VALUES = new Set(['', '0', 'false'])

/* A path that is the site's front door: bare root, or a locale root. */
const CARAMEL_SITE_ROOT_RE = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?$/i

/* Did the shopper arrive here FROM this store's own cart URL, landing on its
 * front door? That is the signature of a cart route that redirects: the address
 * bar no longer says cart, and the referrer is the only thing left that does.
 *
 * Both halves are load-bearing. Same-origin, because another site's /cart says
 * nothing about this one. Landing on a ROOT, because leaving the cart to go
 * look at a product is the most ordinary move on any store — treating that as
 * cart intent would follow the shopper around the whole site. */
function _caramelReferrerCartBounce() {
    if (!document.referrer) return false
    let from
    try {
        from = new URL(document.referrer)
    } catch {
        return false
    }
    if (from.origin !== location.origin) return false
    if (
        !CARAMEL_CART_PATH_RE.test(from.pathname) &&
        !_caramelCartFilePath(from.pathname)
    )
        return false
    return CARAMEL_SITE_ROOT_RE.test(location.pathname)
}

/* Is the shopper in their cart, whatever the path happens to say?
 *
 * Measured live on 2026-08-06: allbirds.com answers /cart with a 302 to
 * /?openCartDrawer=true, and toms.com navigates /cart to /?open_cart=true and
 * then rewrites the address bar to a bare /. On both, the shopper is looking at
 * a full cart drawer and the path-only rule below saw an ordinary home page, so
 * the extension stayed silent for the entire visit.
 *
 * Returns the name of the signal that answered, or null — the caller logs it,
 * because "the gate opened" is not a useful thing to read in a dev console
 * without knowing which of four rules opened it.
 */
/* Does this HOST name a cart or checkout? Some platforms put the cart word in
 * the hostname, not the path: eBay's cart lives at cart.ebay.com/ (path "/"),
 * and checkout.* subdomains are a common SFCC/legacy shape. Same vocabulary as
 * CARAMEL_CART_PATH_RE, and only the FIRST label — a cart word deeper in the
 * host (secure.cart.example) is not what this page calls itself. Still a rule
 * about URL shape, never about one store. */
// Exported for tests/cart-capability-gate.test.mjs (the host-vocabulary pins).
export function _caramelCartHostname(hostname) {
    return /^(cart|carts|basket|checkout|checkouts)\./i.test(hostname)
}

function _caramelCartIntentSignal() {
    if (
        CARAMEL_CART_PATH_RE.test(location.pathname + location.search) ||
        _caramelCartFilePath(location.pathname)
    )
        return 'path'
    if (_caramelCartHostname(location.hostname)) return 'host'
    for (const [key, value] of new URLSearchParams(location.search)) {
        if (!CARAMEL_CART_INTENT_PARAM_RE.test(key)) continue
        if (CARAMEL_FALSY_FLAG_VALUES.has(String(value).trim().toLowerCase()))
            continue
        return 'param'
    }
    // Leading '#' stripped so the fragment is matched as the path it stands in
    // for: '#cart' and '#/cart' are the same claim.
    if (CARAMEL_CART_PATH_RE.test(location.hash.replace(/^#/, '')))
        return 'hash'
    if (_caramelReferrerCartBounce()) return 'referrer'
    return null
}

/* Can we act here even though no promo box matched?
 *
 * The DOM check above asks whether the CONFIG matches this page. That is the
 * wrong question on a platform whose cart we can read and drive over the
 * network: the discount-link path (coupon-runner.js) needs no promo box at all,
 * and applies codes perfectly well on pages where the config's selectors — very
 * often written against the checkout, not the cart — match nothing.
 *
 * The 2026-08-05 QA sweep measured what that costs: roughly half the catalogue
 * (~1,300 stores) carries a checkout-only coupon selector, so a shopper sitting
 * on the cart page of a store WITH codes in our database sees nothing at all.
 * Silence on a store that has coupons is the defect the owner named directly.
 *
 * So gate on CAPABILITY rather than configuration: a live cart with something
 * in it means we can genuinely help here. Probed only on a cart-ish URL, so an
 * ordinary product page never pays for the request.
 */
async function _platformCartUsable() {
    const signal = _caramelCartIntentSignal()
    if (!signal) return false
    try {
        const cart = await probeCartJson()
        if (cart && cart.item_count > 0) {
            log('CHECKOUT_VIA_CART_PAYLOAD', {
                items: cart.item_count,
                signal,
                reason: 'no promo box matched, but the platform cart is readable and non-empty',
            })
            return true
        }
    } catch (e) {
        log('CART_PROBE_FAILED', { error: String(e) })
    }
    return false
}

/* A store we hold codes for that has no config row of its own.
 *
 * `domain` is the only thing the apply flow needs from a record that isn't a
 * selector — it is what fetches the codes (getCachedCodes). The discount-link
 * path uses no selectors at all, and if the cart stops being readable the
 * generic path already ends where it should: it reports that it couldn't find
 * a promo box and hands the codes over to copy. So there is nothing to flag and
 * nothing to special-case; a record carrying just the domain is the whole
 * difference between helping here and staying silent. */
// Exported for tests/configless-store.test.mjs, which drives the apply flow
// with exactly this record.
export function caramelConfiglessRecord(hostname) {
    return { domain: hostname, caramelNoConfig: true }
}

// Exported for tests/cart-capability-gate.test.mjs,
// tests/cart-host-intent.test.mjs and tests/disclosure-reveal.test.mjs, which
// pin this gate directly.
export async function isCheckout() {
    const rec = await getDomainRecord(caramelStoreHost())
    /* No config row is not the same as nothing we can do.
     *
     * _platformCartUsable already exists for configured stores whose selectors
     * were written against the checkout and match nothing on the cart. The
     * question it asks — can we read and drive this cart over the network? —
     * has nothing to do with whether a config row exists, but it was unreachable
     * without one, because of this early return.
     *
     * Sampled against the live catalogue on 2026-08-06: of 573 stores we hold
     * coupons for, 209 (36%) have no config row, and the shopper saw nothing at
     * all on those. The popup lists their codes — it keys on the catalogue —
     * but only if they think to open it; on the page itself the extension was
     * silent, which is the defect the owner named.
     *
     * How many that actually rescues was MEASURED, not assumed, because the
     * honest number is small: /cart.js was probed on 40 of those 209 domains
     * and exactly ONE answered (tog24.com). Config-less stores are mostly
     * config-less for a reason — airlines, restaurants, subscriptions, sites
     * with no cart to read at all. So this is a narrow win on the platform
     * stores hiding in that set, not a fix for 209 stores, and it should not be
     * described as one.
     *
     * The broad half of the same defect is in coupon-runner's no-record branch,
     * which told every one of those 209 stores' shoppers that we held no codes
     * for a store we had codes for.
     *
     * Still a high bar to appear: a cart-shaped URL, a readable cart with
     * something in it, and codes for the domain (tryInitialize). A store with
     * no codes, or a product page, is exactly as quiet as before. */
    if (!rec)
        return (
            (await _platformCartUsable()) ||
            (await _finderMayOffer(caramelStoreHost()))
        )
    // VISIBLE, not merely present: themes ship hidden coupon markup on
    // non-checkout pages, and some configs point showInput at site-wide
    // controls — the prompt belongs only where the user can actually see a
    // way to enter a code. Same semantics as the re-detection observer.
    //
    // caramelCouponAnchors rather than a raw visibility scan: a selector that
    // matches hundreds of visible elements is not describing a promo box, and
    // answering "yes, a checkout" from one puts the prompt on every page of the
    // site (see its comment for the measured case).
    const anyVisible = () =>
        [rec.couponInput, rec.showInput]
            .filter(Boolean)
            .some(sel => caramelCouponAnchors(sel).length > 0)
    if (anyVisible()) return true
    // Only wait on the selectors the config actually provides — a bare
    // `${null},${null}`/`,${x}` compound is a wasted 3s wait (or a thrown
    // selector that waitForElement just swallows).
    const waitSel = [rec.couponInput, rec.showInput].filter(Boolean).join(',')
    if (waitSel) {
        try {
            await waitForElement(waitSel, 3000)
        } catch (e) {
            log(e)
        }
    }
    if (anyVisible()) return true
    // A promo box the shopper can open in one tap is not a hidden box — it is a
    // closed drawer. Offering help there is the whole point; the apply flow
    // opens the same disclosure before it types (see caramelDisclosureFor for
    // the two stores that measured this, one of them at 1440 wide).
    const _hiddenBox = rec.couponInput ? pickBestMatch(rec.couponInput) : null
    if (_hiddenBox && caramelDisclosureFor(_hiddenBox)) {
        log('CHECKOUT_VIA_DISCLOSURE', {
            reason: 'the promo box is present behind a disclosure the shopper can open',
        })
        return true
    }
    // A store with a config never runs auto-detect: its config is the only
    // description of its box we act on. The finder is asked only for a
    // record that says it has none.
    return (
        (await _platformCartUsable()) ||
        (rec.caramelNoConfig === true && (await _finderMayOffer(rec.domain)))
    )
}

/* No config describes a promo box here, but a shopper could still see one.
 *
 * The finder (coupon-box-discovery.js) reads the page the way a shopper does.
 * It is asked only on a cart-shaped URL, the same bar _platformCartUsable sets,
 * and only while the server's couponBoxDiscovery flag is on; tryInitialize then
 * still requires codes for the domain before the prompt appears. Detection
 * never clicks anything: opening a folded box waits for the shopper's tap.
 * A box the server picked earlier in this tab counts too, found again by name
 * (caramelFinderSeesKeptPick): a cart that reloads to show each answer
 * (caramelFinderSees). */
async function _finderSeesBox(domain) {
    if (!caramelStoreListKnown() || !_caramelCartIntentSignal()) return false
    if (!(await caramelCouponBoxDiscoveryOn())) return false
    // Loaded only here, with the flag on and no box a config describes. A
    // finder that did not load sees nothing.
    const finder = await caramelLoadFinder()
    if (!finder) return false
    try {
        return await finder.caramelFinderSees(domain)
    } catch (e) {
        log('FINDER_FAILED', { error: String(e) })
        return false
    }
}

/* The prompt's half of the finder: a box the rules can see, or, while the
 * couponBoxLlm flag is on, a cart the server could still find one on once the
 * shopper taps (caramelFinderMayAsk). The reload chain (_caramelContinueRun)
 * keeps asking _finderSeesBox alone: the server is asked once per store and
 * kind of page (cart, checkout) per tab session, so a page after the ask
 * continues only on a box the rules see or the pick it kept. */
async function _finderMayOffer(domain) {
    if (await _finderSeesBox(domain)) return true
    if (!caramelStoreListKnown() || !_caramelCartIntentSignal()) return false
    if (!(await caramelCouponBoxDiscoveryOn())) return false
    const finder = await caramelLoadFinder()
    if (!finder) return false
    try {
        return await finder.caramelFinderMayAsk(domain)
    } catch (e) {
        log('FINDER_FAILED', { error: String(e) })
        return false
    }
}

/* Coupon-availability cache — fetched once when a checkout is detected so we
   can decide whether to even show the prompt, and reused by the apply flow
   (no double fetch). Keyed by domain. Guarded var for re-injection safety. */
if (typeof _caramelCodes === 'undefined') {
    var _caramelCodes = null // { domain, list }
}
/* The fetch in flight, shared by everyone who asks for the same store's codes
   before it answers (T-11238, 2026-11-03). The prompt check and the run each
   used to send their own; the last to answer was cached, and a fetch that
   failed or timed out was cached as an empty list. A slow failure landing
   after a good list wiped it: "No codes for this store" on a store with
   codes, for every later ask on the page. A failure is never cached now, so
   the next ask tries again. */
if (typeof _caramelCodesInFlight === 'undefined') {
    var _caramelCodesInFlight = null // { domain, promise }
}
/* Test seam (WXT P1, 2026-08-12): the cache used to be a script global the
   suites reset with `globalThis._caramelCodes = null`; module scope made it
   unreachable, and an import binding cannot be assigned from outside. Only
   the suites call this. */
export function _caramelResetCachedCodes() {
    _caramelCodes = null
    _caramelCodesInFlight = null
}
async function _caramelFetchCodes(domain) {
    try {
        const list = await fetchCoupons(domain, '', '')
        const codes = Array.isArray(list) ? list : []
        _caramelCodes = { domain, list: codes }
        return codes
    } catch (e) {
        // This ask gets no codes; the cache stays empty so the next one
        // fetches again instead of reading this failure for the whole page.
        log('CODES_FETCH_FAILED', { domain, error: String(e?.message || e) })
        return []
    }
}
export async function getCachedCodes(rec) {
    if (_caramelCodes && _caramelCodes.domain === rec.domain)
        return _caramelCodes.list
    if (_caramelCodesInFlight?.domain === rec.domain)
        return _caramelCodesInFlight.promise
    const flight = {
        domain: rec.domain,
        promise: _caramelFetchCodes(rec.domain),
    }
    _caramelCodesInFlight = flight
    try {
        return await flight.promise
    } finally {
        if (_caramelCodesInFlight === flight) _caramelCodesInFlight = null
    }
}

/* --------------------------------------------------  init hook */
export async function tryInitialize() {
    if (!(await isCheckout())) return
    // isCheckout() has already answered yes. With no config row the only way it
    // could have is the platform-cart capability check, so a stand-in record is
    // enough to fetch codes and run the link path — no second probe needed.
    const rec =
        (await getDomainRecord(caramelStoreHost())) ??
        caramelConfiglessRecord(caramelStoreHost())
    // Don't intercept a checkout we have no codes for — only show the prompt
    // when there's actually something to apply ("checkout without code → why the
    // intercept?"). The fetched list is cached for the apply step.
    const codes = await getCachedCodes(rec)
    if (codes.length) await insertCaramelPrompt(rec)
}

/* Finish an attempt the page interrupted by navigating (see
 * caramelMarkPendingSubmit in dom-utils.js for the 1800petmeds case this
 * exists for: a real $14.78 won, and 180 seconds of silence).
 *
 * The record says only which code was submitted and what the prices were
 * beforehand. Whether it WORKED is measured here, on the page the store just
 * served, so every outcome below is read off the live document:
 *
 *   total dropped        → a real, measured win: bank it and say so
 *   total didn't drop    → say that plainly, and hand over the other codes
 *   nothing readable     → say we can't tell, and point at the order summary
 *
 * The third case is the one worth being strict about. It is tempting to treat
 * "we submitted a code and the page reloaded" as success — that is exactly how
 * a tool starts claiming savings its user never got. Silence was the bug;
 * inventing a number would be a worse one.
 *
 * Returns true when it handled the page (a modal is up), false to continue with
 * normal checkout detection.
 */
/* Pick the loop back up on the page the store navigated us to.
 *
 * A submit on a classic form-POST cart is a page load, so one click tests one
 * code. motoin.de and proaudiostar.com both behave this way: 20 codes means 20
 * clicks and 20 reloads, and nobody gets to the bottom of that list — which is
 * exactly where the untried codes sit.
 *
 * The bounds that make this safe to do without asking again live on the run
 * record itself (hops, wall-clock, cancellation — see caramelBeginRun). Two more
 * are this function's own, because they are about the page we landed on rather
 * than the run:
 *
 *   · a coupon box has to be HERE. The shopper may have navigated themselves,
 *     and continuing on a product page would submit codes into nothing while
 *     spending the chain's budget on it.
 *   · there has to be a code we have not already tried, or the next hop is a
 *     guaranteed no-op that still costs a reload.
 */
async function _caramelContinueRun(rec, finder = false) {
    // A finder run picked its box itself, and the reload threw its marks away
    // (a server pick is also kept by name: caramelFinderSeesKeptPick). It goes on
    // only where the finder sees a box on THIS page (the run below finds it
    // again); a store with no config row runs on the stand-in record the first
    // click ran on.
    const runRec =
        rec ?? (finder ? caramelConfiglessRecord(caramelStoreHost()) : null)
    // Every refusal says which bound stopped the chain: on a form-POST cart the
    // shopper then gets one code per click, and which of these it was is the
    // whole diagnosis.
    const stop = reason => {
        log('AUTO_INSERT_RUN_STOPS', { reason, finder })
        return false
    }
    if (!runRec) return stop('no record')
    // A store with a config goes on only on its config's box, whatever the
    // page before ran: auto-detect never runs for it.
    if (finder && (!rec || rec.caramelNoConfig === true)) {
        if (!(await _finderSeesBox(runRec.domain))) return stop('no box')
    } else {
        const box = pickBestMatch(rec.couponInput)
        const toggle = rec.showInput ? pickBestMatch(rec.showInput) : null
        if (!box && !toggle) return stop('no box')
    }
    let codes = []
    try {
        codes = await getCachedCodes(runRec)
    } catch {
        return stop('no codes')
    }
    const tried = _getTriedCodes()
    const untried = (codes || []).filter(c => c && c.code && !(c.code in tried))
    if (!untried.length) return stop('all tried')
    const hop = await caramelClaimRunHop()
    if (!hop) return stop('no hop')
    log('AUTO_INSERT_RUN_CONTINUES', {
        hop: hop.hops,
        remaining: hop.remaining,
        untried: untried.length,
    })
    try {
        await startApplyingCoupons(runRec, { resumed: true })
    } catch (e) {
        // A throw here would leave the shopper behind an "Applying…" overlay
        // with nothing coming. Take the overlay down and report false, so the
        // caller falls through to telling them what happened to the code we
        // already submitted. The hop stays spent — we did try.
        log('AUTO_INSERT_RESUME_FAILED', { error: String(e) })
        hideTestingModal()
        return false
    }
    return true
}

// The order total; on a cart that arrived with a discount the number that moved,
// since the full price may stand beside it ("$100.00 $70.00").
function _caramelTotalAgainst(rec, arrived) {
    const largest = getPrice(rec.priceContainer, { returnLargest: true })
    if (!arrived?.prices.length || !Number.isFinite(largest)) return largest
    const top = Math.max(...arrived.prices)
    const moved = _caramelLastOwed.filter(
        p => p < top && !arrived.prices.includes(p),
    )
    return Math.max(...(moved.length ? moved : _caramelLastOwed))
}

// The total, read again until the store has drawn it; NaN after waitMs.
async function _caramelTotalOnceDrawn(read, waitMs = 6000) {
    const until = Date.now() + waitMs
    let total = read()
    while (!Number.isFinite(total) && Date.now() < until) {
        await sleep(250)
        total = read()
    }
    return total
}

// The page the shopper pressed the button on, or one with a promo box. Any other
// one (a product page) is not worth the wait for a total.
const _caramelMayHoldOrder = (rec, arrived) =>
    caramelOnArrivedPage(arrived) || !!qOne(rec.couponInput)

/* How putting the shopper's own code back went, on the page the store loaded for
 * it (coupon-own-discount.js caramelGiveBackArrived, stage 'back'). */
async function _caramelTellGivenBack(arrived) {
    const rec = await getDomainRecord(caramelStoreHost())
    if (!rec?.priceContainer || !_caramelMayHoldOrder(rec, arrived))
        return false
    const read = () => getPrice(rec.priceContainer, { returnLargest: true })
    if (!Number.isFinite(await _caramelTotalOnceDrawn(read))) return false
    await caramelForgetArrived()
    read()
    const now = _caramelLastOwed.slice()
    const { code, unsure } = arrived
    const on = !!code && !!caramelCodeOnOrder(rec, [code])
    const given = {
        restored:
            caramelPaysMore(arrived.prices, now) === false && (!code || on),
        on,
        code,
        unsure,
    }
    log('AUTO_INSERT_ARRIVED_DISCOUNT', { ...given, reloaded: true })
    let codes = []
    try {
        codes = await getCachedCodes(rec)
    } catch {
        /* no code list to offer: the message stands on its own */
    }
    showFinalModal(
        0,
        null,
        given.restored || on || caramelOnArrivedPage(arrived)
            ? caramelArrivedMessage({ ...given, before: arrived.prices, now })
            : CARAMEL_CHECK_ORDER_MESSAGE,
        false,
        caramelArrivedCodeList(given, codes || []),
    )
    return true
}

// The run on the page before this one was cut off between two tries.
async function _caramelGiveBackLeftOver(arrived) {
    const rec = await getDomainRecord(caramelStoreHost())
    if (!rec?.priceContainer || !_caramelMayHoldOrder(rec, arrived))
        return false
    const read = () => getPrice(rec.priceContainer, { returnLargest: true })
    if (!Number.isFinite(await _caramelTotalOnceDrawn(read))) return false
    let codes = []
    try {
        codes = await getCachedCodes(rec)
    } catch {
        /* the codes we typed are still known by name */
    }
    const given = await caramelGiveBackHeld({
        rec,
        tried: [
            ...new Set([
                ...Object.keys(_getTriedCodes()),
                ...(codes || []).map(c => String(c.code)),
            ]),
        ],
        prices: () => (Number.isFinite(read()) ? _caramelLastOwed.slice() : []),
    })
    if (!given) return false
    await caramelEndRun()
    showFinalModal(
        0,
        null,
        given.message,
        false,
        caramelArrivedCodeList(given, codes || []),
    )
    return true
}

const ORDER_PLACED_RE =
    /^(?!.*\/products?\/).*(?:thank[-_]?you|order[-_]?(?:received|confirm\w*|complete\w*|success)|\/(?:order|checkout|onepage)\/(?:success|finish)\b|\/(?:confirmation|receipt)\b)/i
async function _resumePendingSubmit() {
    const pending = await caramelTakePendingSubmit()
    let arrived = await caramelHeldArrived()
    // The order is placed: what comes next is another cart.
    if (arrived && ORDER_PLACED_RE.test(location.pathname)) {
        await caramelForgetArrived()
        arrived = null
    }
    // The store reloaded while the shopper's own code was going back on.
    if (arrived?.stage === 'back') return await _caramelTellGivenBack(arrived)
    if (!pending)
        return arrived ? await _caramelGiveBackLeftOver(arrived) : false
    const rec = await getDomainRecord(caramelStoreHost())
    // A finder attempt's baseline came from the finder's total row; reading a
    // config's priceContainer here would compare two different numbers.
    // A finder that does not load reads no total, so no saving is measured.
    // The finder is loaded here whatever the flag says now: pending.finder is
    // set only when the page before this navigation ran the finder.
    const finder = pending.finder ? await caramelLoadFinder() : null
    const readTotal = () =>
        pending.finder
            ? (finder?.caramelFinderReadTotal(
                  document,
                  pending.finder,
                  pending.finderRow,
              ) ?? NaN)
            : rec && rec.priceContainer
              ? _caramelTotalAgainst(rec, arrived)
              : NaN
    let now = readTotal()
    // A cart that draws its totals by script after load (Magento's summary on
    // 4inkjets.com, T-8654) has no total yet when this document looks: a code
    // that took 18% off was read as "unreadable" and the run went on over it.
    // The total was readable before the submit, so wait for it to be drawn.
    // A finder attempt is not: its reader already refuses a summary caught
    // mid-render (caramelFinderReadTotal), and it stops the run below.
    if (
        !Number.isFinite(now) &&
        !pending.finder &&
        rec?.priceContainer &&
        pending.prices.length
    )
        now = await _caramelTotalOnceDrawn(readTotal)
    // Same tightest-defensible-baseline rule the in-page path uses, against the
    // prices captured before the submit — it can never overstate a saving.
    // With a discount of the shopper's own on the cart, the saving is what they pay
    // less than when they pressed the button, not less than the page before (which
    // may have carried a weaker code of ours in its place).
    const baseline = Math.min(
        caramelBaselineFor(now, pending.prices),
        arrived?.prices.length
            ? caramelBaselineFor(now, arrived.prices)
            : Infinity,
    )
    let saved =
        Number.isFinite(now) && Number.isFinite(baseline) ? baseline - now : NaN
    const pricesNow = () => {
        const total = readTotal()
        if (pending.finder) return Number.isFinite(total) ? [total] : []
        return rec?.priceContainer && Number.isFinite(total)
            ? _caramelLastOwed.slice()
            : []
    }
    // Less than the page before is no win when the shopper's own code, which this
    // one pushed out, had the order lower still.
    const beatsArrived = () => {
        if (!arrived) return true
        const more = caramelPaysMore(arrived.prices, pricesNow())
        return more === false || (more === null && !arrived.code)
    }
    let measured = Number.isFinite(saved) && saved > 0 && beatsArrived()

    // The saving must still stand once the store settles (T-11366, see
    // caramelCreditSettles in coupon-runner.js) before the card, the "worked"
    // report or the box save. A drop the store takes back is not a win, and
    // the run goes on below as for any code that did not win.
    if (measured) {
        const orderNames = () => !!caramelCodeOnOrder(rec || {}, [pending.code])
        const settled = await caramelCreditSettles({
            code: pending.code,
            from: baseline,
            total: now,
            checkTotal: true,
            wasNamed: orderNames(),
            read: () => ({ total: readTotal(), named: orderNames() }),
            windowMs: caramelSettleWindowMs(baseline, now),
        })
        now = settled.total
        saved = baseline - now
        measured =
            settled.held &&
            Number.isFinite(saved) &&
            saved > 0 &&
            beatsArrived()
    }

    log('AUTO_INSERT_RESUMED', {
        code: pending.code,
        measured,
        saved: measured ? saved : null,
        readable: Number.isFinite(now),
    })

    if (measured) {
        // Won — the chain has its answer and must not continue.
        await caramelEndRun()
        await caramelForgetArrived()
        reportOutcome(pending.id, 'worked')
        caramelRecordSaving({
            domain: caramelStoreHost(),
            code: pending.code,
            amount: saved,
            currency: caramelCurrencyCode(),
            couponId: pending.id,
        })
        // A finder box the code worked through, on a store with no config:
        // saved as the store's config (the run held its box for this page).
        if (pending.finder)
            caramelLoadedFinder()?.caramelFinderConfirmedResumed()
        showFinalModal(saved, pending.code)
        return true
    }

    // Not a win. Deliberately NOT reported as a coupon failure: the page
    // navigating out from under us says nothing about the code, and the runner
    // holds the same line — only the store's own rejection words count.
    let others = []
    try {
        // A finder run on a store with no config row ran on the stand-in
        // record; its codes are still worth handing over.
        const codesRec =
            rec ??
            (pending.finder
                ? caramelConfiglessRecord(caramelStoreHost())
                : null)
        if (codesRec) others = await getCachedCodes(codesRec)
    } catch {
        /* no code list to offer — the message below still stands on its own */
    }
    /* The store usually answered on the page it sent us to.
     *
     * motoin.de prints “Dieser Gutschein ist abgelaufen” at the top of the fresh
     * cart, and we were telling the shopper to go and check their order summary
     * for themselves — asking them to work out something the merchant had
     * already spelled out. Only a verdict we can attribute is quoted (it names
     * our code, or it speaks in rejection vocabulary); see
     * caramelPostNavigationVerdict for why comparison isn't available here.
     */
    const verdict = caramelPostNavigationVerdict(rec, pending.code)
    const said = verdict ? `The store said: “${verdict.slice(0, 140)}”. ` : ''

    // That code didn't win, and on this kind of cart every code costs a page
    // load. Carry the run on rather than making the shopper click per code.
    // A run goes on only when it could read the total and it did not move: an
    // unreadable total may be hiding a win (the store renamed the row), and
    // submitting the next code onto that cart could replace it. A finder run
    // always measured one; a config run did when its total read before the
    // submit (a config whose total never reads still chains, as it always has).
    if (!Number.isFinite(now) && (pending.finder || pending.prices.length))
        log('AUTO_INSERT_RUN_STOPS', {
            reason: 'total unreadable',
            finder: !!pending.finder,
        })
    else if (await _caramelContinueRun(rec, !!pending.finder)) return true
    await caramelEndRun()

    if (arrived) {
        let givenBack = null
        if (rec && !pending.finder) {
            const tried = [
                ...new Set([pending.code, ...Object.keys(_getTriedCodes())]),
            ]
            await showTestingModal('Still checking codes…')
            givenBack = await caramelGiveBackArrived({
                rec,
                arrived,
                tried,
                prices: pricesNow,
            })
            hideTestingModal()
        } else if (!beatsArrived() && caramelOnArrivedPage(arrived))
            givenBack = {
                restored: false,
                code: null,
                message: caramelArrivedMessage({
                    before: arrived.prices,
                    now: pricesNow(),
                }),
            }
        // Another page than the cart keeps the record for the cart.
        if (givenBack || caramelOnArrivedPage(arrived))
            await caramelForgetArrived()
        if (givenBack) {
            showFinalModal(
                0,
                null,
                givenBack.message,
                false,
                caramelArrivedCodeList(givenBack, others),
            )
            return true
        }
    }

    const more = arrived && caramelPaysMore(arrived.prices, pricesNow())
    if (arrived && more !== false) {
        showFinalModal(
            0,
            null,
            `${said}${CARAMEL_CHECK_ORDER_MESSAGE}`,
            false,
            caramelArrivedCodeList(
                { restored: true, code: arrived.code },
                others,
            ),
        )
    } else if (arrived) {
        // Same warning as on a page that does not reload (coupon-runner.js):
        // "copy another code" is the advice that costs a live discount.
        showFinalModal(
            0,
            null,
            `${said}Your cart already has a discount on it, and none of the codes we tried beat it. Pasting another may replace what you've got, so only swap if you want to.`,
            false,
            caramelSinkTriedCodes(others),
        )
    } else if (Number.isFinite(now)) {
        // We could read the total and it did not move.
        showFinalModal(
            0,
            null,
            `${said}We submitted ${pending.code} before the page reloaded, but your total hasn't changed — copy another code below to try it yourself.`,
            false,
            caramelSinkTriedCodes(
                others.filter(
                    c =>
                        String(c && c.code).toUpperCase() !==
                        pending.code.toUpperCase(),
                ),
            ),
        )
    } else if (verdict) {
        // The store told us why, so there is nothing for the shopper to go and
        // check — say it, and move them on to the next code.
        showFinalModal(
            0,
            null,
            `${said}Copy another code below to try it yourself.`,
            false,
            caramelSinkTriedCodes(others),
        )
    } else {
        showFinalModal(
            0,
            null,
            `We submitted ${pending.code} just before the page reloaded — check your order summary to see whether it applied.`,
            false,
            caramelSinkTriedCodes(others),
        )
    }
    return true
}

/* Entry point. Beyond the one-shot load check, KEEP WATCHING: on SPA / drawer-
   cart stores (allsaints and most SFCC/Shopify sites) the coupon field is
   injected only when the user opens the bag/cart — with no page navigation, so
   a load-time check finds nothing and the user sees nothing even though the
   promo box is right there. Re-detect it: observe the DOM and show the prompt
   the moment the coupon field appears. Debounced + self-disconnects after it
   fires once, so it costs ~nothing and never nags. */
// Called from inject.js and from coupon-runner.js's URL-change re-detection.
/* A cart page with no served config gets the prompt only from the finder, and
 * the finder sees only what has rendered. A coupon box or a total drawn after
 * load (lasthunt.com, coversandall.com, harryrosen.com) missed the one look
 * detection took at load. So, while the finder is on, look again as the page
 * changes: at most once a second, for 15 seconds, on this URL only, and never
 * again once the finder offers. A same-page URL change re-runs detection
 * (caramelHandleUrlChanged), which ends this window and opens a new one.
 * Finder off, or not a cart page: nothing is observed. The platform cart probe
 * is not repeated: it reads the network, which late rendering cannot change. */
const CARAMEL_SECOND_LOOK_MS = 15000
const _caramelPromptUp = () =>
    [
        'caramel-small-prompt',
        'caramel-testing-overlay',
        'caramel-final-overlay',
    ].some(id => caramelOwnHost(id))

async function _caramelSecondLook() {
    window.__caramel_second_look?.()
    // No store list: this host may well have a config, so the finder is not
    // asked to look again (a failed list fetch would otherwise watch every
    // configured store's cart for 15 seconds).
    if (
        !caramelStoreListKnown() ||
        !_caramelCartIntentSignal() ||
        _caramelPromptUp() ||
        !(await caramelCouponBoxDiscoveryOn())
    )
        return
    window.__caramel_second_look?.()
    if (_caramelPromptUp()) return
    const href = location.href
    let timer = 0
    let done = false
    const stop = () => {
        done = true
        mo.disconnect()
        clearTimeout(timer)
        clearTimeout(end)
        if (window.__caramel_second_look === stop)
            window.__caramel_second_look = null
    }
    const look = async () => {
        if (location.href !== href) return stop()
        const offer =
            !_caramelPromptUp() && (await _finderMayOffer(caramelStoreHost()))
        if (done) return
        if (!offer && !_caramelPromptUp()) return
        stop()
        if (!offer) return
        const rec = caramelConfiglessRecord(caramelStoreHost())
        if ((await getCachedCodes(rec)).length && !_caramelPromptUp())
            await insertCaramelPrompt(rec)
    }
    const mo = new MutationObserver(() => {
        if (!timer)
            timer = setTimeout(
                () =>
                    look()
                        .catch(e => logError('second look failed', e))
                        .finally(() => {
                            timer = 0
                        }),
                1000,
            )
    })
    const end = setTimeout(stop, CARAMEL_SECOND_LOOK_MS)
    mo.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden'],
    })
    window.__caramel_second_look = stop
}

/* Carry on a discount-link run the store's own page reloaded under (T-13322,
 * dom-utils.js caramelHoldLinkRun). It is the same click, not a new run: the
 * record exists only because the shopper pressed the pill on the page before
 * this one, × ends it, and it is resumed at most once. Returns true when the
 * run took the page. */
async function _caramelResumeLinkRun() {
    const carry = await caramelTakeLinkRun()
    if (!carry) return false
    const cart = await probeCartJson()
    // Our own run changed this cart, not the shopper.
    await caramelForgetTriedOnNewCart(cart, true)
    if (carry.resumed) {
        log('AUTO_INSERT_LINK_RUN_NOT_RESUMED', {
            reason: 'already resumed once for this click',
        })
        return false
    }
    if (!cart || cart.item_count !== carry.items) {
        log('AUTO_INSERT_LINK_RUN_NOT_RESUMED', {
            reason: 'the cart is not the one the run was on',
            items: cart ? cart.item_count : null,
        })
        return false
    }
    const rec =
        (await getDomainRecord(caramelStoreHost())) ??
        caramelConfiglessRecord(caramelStoreHost())
    log('AUTO_INSERT_LINK_RUN_RESUMES', {
        next: carry.next,
        of: carry.planned.length,
        best: carry.bestCode,
    })
    try {
        await startApplyingCoupons(rec, { resumed: true, linkCarry: carry })
    } catch (e) {
        // As for a form-path hop: never leave the shopper behind an
        // "Applying…" overlay with nothing coming.
        log('AUTO_INSERT_RESUME_FAILED', { error: String(e) })
        hideTestingModal()
        return false
    }
    return true
}

export async function startCheckoutDetection() {
    // On a Shop Pay checkout the store is named by the page's header, which can
    // render after we start: resolve it before anything keys on the store.
    await caramelAwaitStoreHost()
    // A platform-hosted checkout (Shop Pay, Stripe) resolved to its merchant:
    // say which, since every code lookup below keys on it.
    if (caramelStoreHost() !== location.hostname)
        log('STORE_FROM_HOSTED_CHECKOUT', {
            page: location.hostname,
            store: caramelStoreHost(),
        })
    // Our own apply loop is running on this document (its overlay is up): a
    // re-detection now (the address bar moved, coupon-runner.js) must not take
    // the attempt it is in the middle of as if a reload had ended it. What the
    // loop left is the loop's to finish.
    const applying = !!caramelOwnHost('caramel-testing-overlay')
    if (applying) log('HANDOFF_RESUME_SKIPPED_WHILE_APPLYING', {})
    // A discount-link apply reloads the page so the store's own UI shows the
    // applied code; finish that flow on the fresh document by showing the
    // result modal instead of re-prompting.
    if (!applying)
        try {
            const st = await caramelTakeAppliedWin()
            if (st) {
                // Discount-link wins reload the page before the saving is
                // recorded — record it here, on the fresh document, from the
                // handoff the background held for this tab.
                caramelRecordSaving({
                    domain: caramelStoreHost(),
                    code: st.code,
                    amount: st.saved || 0,
                    currency: st.currency || 'USD',
                    couponId: st.id || null,
                })
                let amount = st.saved || 0
                let msg = null
                if (st.currency && st.currency !== 'USD' && amount > 0) {
                    // No price has been read on this freshly-reloaded page, so
                    // tell the UI the currency the saving was recorded in.
                    // Only then does the headline amount render as "£8.00".
                    let symbolKnown = false
                    try {
                        const sym = new Intl.NumberFormat(undefined, {
                            style: 'currency',
                            currency: st.currency,
                        })
                            .formatToParts(amount)
                            .find(p => p.type === 'currency')?.value
                        symbolKnown = caramelSetCurrencySymbol(sym)
                        if (!symbolKnown) {
                            // Symbol we can't render in the headline (e.g.
                            // "CA$", "R$"). Fall back to the applied-code
                            // presentation, which states the formatted amount
                            // in words rather than mislabelling it as "$".
                            msg = `Code ${st.code} saved you ${new Intl.NumberFormat(
                                undefined,
                                { style: 'currency', currency: st.currency },
                            ).format(amount)} — it's applied to your order.`
                            amount = 0
                        }
                    } catch {
                        /* unknown currency code — fall back to $ */
                    }
                }
                showFinalModal(amount, st.code, msg)
                // Our own code changed this cart, not the shopper.
                await caramelForgetTriedOnNewCart(await probeCartJson(), true)
                return
            }
        } catch (err) {
            // A malformed handoff costs only the result modal; detection goes on.
            log('APPLIED_WIN_UNREADABLE', {
                error: String(err?.message || err),
            })
        }
    // A discount-link run the store's own page reloaded under carries on here
    // (T-13322), before tryInitialize puts the pill back up over its work.
    if (!applying && (await _caramelResumeLinkRun())) return
    // An attempt the store's own form POST cut short finishes here, on the page
    // that replaced it — before tryInitialize can re-prompt as if nothing had
    // happened, which is precisely what the user saw before.
    if (!applying && (await _resumePendingSubmit())) {
        // Still a checkout page the shopper may type their own code into, so
        // watch for it. Arming only attaches gesture listeners (idempotent,
        // trusted shopper input only, silent while our overlay is up): it never
        // re-prompts, never applies, and cannot judge the resumed verdict above.
        // tryInitialize and the re-detection observer below stay skipped.
        const resumedRec = await getDomainRecord(caramelStoreHost())
        if (resumedRec) armCodeCapture(resumedRec)
        return
    }
    await tryInitialize()
    const rec = await getDomainRecord(caramelStoreHost())
    // Shopper-typed code capture (idempotent; needs the store's own selectors,
    // so an unsupported store has nothing to watch). Armed BEFORE the observer
    // guard below: that guard returns early on every later detection pass.
    if (rec) armCodeCapture(rec)
    if (window.__caramel_checkout_observer) return
    if (!rec) return _caramelSecondLook() // no config: only the finder's window
    let scheduled = false
    const recheck = () => {
        scheduled = false
        // A promo box that only appears later (drawer carts) is the moment
        // capture starts listening at a checkout: latched, so cheap per pass.
        caramelNoteCheckoutForCapture(rec)
        // Don't re-prompt if the prompt is already up or we're mid-apply.
        if (
            caramelOwnHost('caramel-small-prompt') ||
            caramelOwnHost('caramel-testing-overlay') ||
            caramelOwnHost('caramel-final-overlay')
        )
            return
        // Require the coupon box (or its reveal toggle) to be VISIBLE, not just
        // present — so a hidden, pre-rendered cart drawer doesn't pop the prompt
        // before the user actually opens the cart. Over-broad selectors are
        // rejected here on the same terms as isCheckout(): this observer runs on
        // every DOM mutation, so a selector matching hundreds of elements would
        // otherwise re-summon the prompt across the whole site.
        if (
            caramelCouponAnchors(rec.couponInput).length > 0 ||
            caramelCouponAnchors(rec.showInput).length > 0
        ) {
            // Only prompt if we actually have codes for this store (no empty
            // intercept). getCachedCodes is cached, so this is cheap.
            getCachedCodes(rec).then(codes => {
                if (
                    !codes.length ||
                    caramelOwnHost('caramel-small-prompt') ||
                    caramelOwnHost('caramel-testing-overlay') ||
                    caramelOwnHost('caramel-final-overlay')
                )
                    return
                insertCaramelPrompt(rec)
                if (window.__caramel_checkout_observer) {
                    window.__caramel_checkout_observer.disconnect()
                    window.__caramel_checkout_observer = null
                }
            })
        }
    }
    const mo = new MutationObserver(() => {
        if (scheduled) return
        scheduled = true
        setTimeout(recheck, 400)
    })
    // childList catches a freshly-inserted coupon box; attributes catches the
    // equally common SPA case of a pre-rendered box merely revealed via a
    // class/style/hidden toggle (no new node, so childList alone misses it).
    // Both feed the same debounced recheck above — no separate mechanism.
    mo.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden'],
    })
    window.__caramel_checkout_observer = mo
}
