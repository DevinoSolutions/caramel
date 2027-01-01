// owns: the supported-store list's cache format (STORE_CACHE_KEY, _packStoreList, _unpackStoreList) and the one rule that says whether a host is one of its stores (_hostMatchesDomain).
//
// Pure helpers, shared by two realms that cannot share anything else: the
// content script (store-detect.js, which fetches and caches the list and
// matches the page's host against it) and the service worker (background.js,
// which reads the same cached list to decide, on the device, whether a tab is
// a supported store before it asks the server anything about that tab). No
// import, no listener and no browser call at module scope, so either realm
// can load it.

/* --------------------------------------------------  config cache */
export const STORE_CACHE_KEY = 'caramel_supported_stores'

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
export const _withoutWww = d => d.replace(/^www\./, '')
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
export function _hostIsUnderDomain(host, domain) {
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

/* --------------------------------------------------  which tabs may be looked up */

// Names that only resolve inside a private network or on the device itself
// (RFC 6761 / 6762 / 8375 plus the ones corporate networks use by habit). A
// host ending in one is never a public store, so it is never looked up.
const NON_PUBLIC_TLDS = new Set([
    'localhost',
    'local',
    'localdomain',
    'internal',
    'intranet',
    'private',
    'lan',
    'corp',
    'home',
    'arpa',
    'test',
    'invalid',
    'example',
])

/* The host a tab may be looked up under, or null when the tab is not a
 * candidate store page at all.
 *
 * Only an https page can be a candidate: the extension's own host permission
 * is https only, so a store's pages are never served to it over http. After
 * that, only a name that could be a public store: not an IP address (v4 or
 * v6), not a single-label name (`intranet`, `jira`), not a name under a
 * private-network suffix. These checks do not decide that a host IS a store
 * (the cached store list does that); they only keep a private page from being
 * asked about even if a list row were to name it.
 *
 * The result is lowercase with a leading `www.` dropped, the form the coupon
 * count has always been requested under. */
export function publicStoreHost(tabUrl) {
    let url
    try {
        url = new URL(tabUrl)
    } catch {
        return null
    }
    if (url.protocol !== 'https:') return null
    // new URL() has already folded 0x7f.1, 2130706433 and the like into
    // dotted decimal, and keeps an IPv6 literal in brackets.
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    if (!host || host.startsWith('[')) return null
    const labels = host.split('.')
    if (labels.length < 2) return null
    const tld = labels[labels.length - 1]
    if (/^\d+$/.test(tld) || NON_PUBLIC_TLDS.has(tld)) return null
    return _withoutWww(host)
}
