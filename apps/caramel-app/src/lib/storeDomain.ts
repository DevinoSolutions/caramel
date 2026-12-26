import { getDomain, getPublicSuffix, parse } from 'tldts'

/**
 * The registrable domain a coupon `site` belongs to, or null if the input
 * doesn't name a real store.
 *
 * WHY THIS EXISTS. Two copies of a hand-rolled `getBaseDomain` used to do:
 *
 *     const parts = hostname.split('.')
 *     return parts.length > 2 ? parts.slice(-2).join('.') : hostname
 *
 * "last two labels" is only the registrable domain under single-label public
 * suffixes. Under a multi-label suffix it collapses to the SUFFIX ITSELF:
 * `mymemory.co.uk` has three labels, so it became `co.uk`. couponsRepo then
 * matched `(site = 'co.uk' OR site LIKE '%.co.uk')` — every UK store in the
 * catalogue.
 *
 * Measured on 2026-08-05: a shopper checking out a £29.99 USB stick on
 * mymemory.co.uk was offered bareMinerals makeup codes. EVERY .co.uk and
 * .com.au host returned the same mixed bucket — 230 of 2,670 supported stores
 * (8.6%) — including `notarealstore12345.co.uk`, an invented domain that
 * cheerfully returned 50 coupons. The same helper feeds the public
 * /coupons/[store] pages, so those rendered as indexable pages for a fictional
 * store called "co.uk" carrying another brand's codes.
 *
 * tldts resolves against the real Public Suffix List, so co.uk, com.au, co.nz,
 * github.io and the rest are handled by data rather than by a label count.
 *
 * Returns null (rather than a bare suffix) when the input resolves to a public
 * suffix with no registrable label in front of it — `co.uk` is not a store, and
 * treating it as one is what produced the 50-coupon response above. Callers
 * must reject that, not query on it.
 */
export function resolveStoreDomain(raw: string): string | null {
    const input = String(raw ?? '').trim()
    if (!input) return null

    let hostname = input
    try {
        hostname = new URL(
            // A scheme, not just the letters "http": `httpbin.org` is a host.
            /^https?:\/\//.test(input) ? input : `https://${input}`,
        ).hostname
    } catch {
        return null
    }

    // Keep the pre-existing character allowlist: this value reaches a SQL LIKE
    // pattern downstream, so anything outside hostname characters is refused
    // outright rather than sanitised.
    if (!/^[a-z0-9.-]+$/i.test(hostname)) return null

    const parsed = parse(hostname)
    // A bare public suffix ("co.uk", "com.au") names no store.
    if (parsed.isIcann === false && parsed.isPrivate === false) {
        // Unknown TLD (localhost, .test, an internal host) — not a store either.
        return null
    }
    if (!parsed.domain || parsed.domain === parsed.publicSuffix) return null

    const domain = getDomain(hostname)
    return domain ? domain.toLowerCase() : null
}

/**
 * The text to search the supported-store list with, from whatever a shopper
 * typed into /supported-stores.
 *
 * WHY THIS EXISTS. That search box's placeholder was `https://example.com`
 * until 2026-12-25, so
 * shoppers type or paste URLs: `https://www.amazon.com/dp/B09…`,
 * `www.amazon.it/`, `https://youtooz.com`. The catalogue stores bare
 * registrable domains (`amazon.com`) and the search is a substring match, so
 * any scheme, `www.` or path made a supported store come back as "We don't
 * support that store yet" and pushed the shopper to "Request Support" for a
 * store we already carry (PostHog, 2026-09: 60+ such clicks in 60 days,
 * several on supported stores).
 *
 * A complete host resolves to its store domain (subdomains collapse, as on
 * the coupon pages) — except under a PRIVATE suffix (`myshopify.com`,
 * `github.io`), where the label in front IS the store: `mystore.myshopify.com`
 * stays whole, or the search would list every Shopify store instead. Anything
 * that is not a complete host yet, a partial type-ahead (`amaz`, `amazon.c`),
 * keeps its stripped text, so the substring match still suggests as you type.
 *
 * A store NAME is joined the way its domain writes it: `Best Buy` -> `bestbuy`,
 * `Macy's` -> `macys`, `Bath & Body Works` -> `bathandbodyworks`. No domain
 * holds a space or an apostrophe, so until 2026-12-25 every such name found
 * nothing and a supported store was answered with "We don't support that store
 * yet" (checked live: best buy, foot locker, new balance, home depot, macy's).
 */
export function storeSearchTerm(raw: string): string {
    const host = String(raw ?? '')
        .trim()
        .toLowerCase()
        .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
        .split(/[/?#]/)[0]
        .replace(/:\d*$/, '')
        .replace(/^www\d*\./, '')
        .replace(/\.$/, '')
    // An email address is not a store; resolving it would read the part
    // before `@` as URL credentials and search the mail provider instead.
    if (host.includes('@')) return host
    // A host with other characters (`macy’s.com`) resolves as punycode, which
    // the catalogue does not hold, so it is joined like a name.
    if (!/^[a-z0-9.-]+$/.test(host) || !resolveStoreDomain(host)) {
        return joinedStoreName(host)
    }
    return getDomain(host, { allowPrivateDomains: true }) ?? host
}

/** A typed store name in the characters a domain can hold. Text with none of
 * them (another script) stays as typed: an empty term would list every store. */
function joinedStoreName(name: string): string {
    const joined = name
        .normalize('NFKD')
        // `J.Crew` -> `jcrew`, `L.L.Bean` -> `llbean`; `amazon.c` stays
        .replace(/^(?:[a-z]{1,2}\.)+(?=[a-z]{3,}$)/, initials =>
            initials.replace(/\./g, ''),
        )
        // `Dr. Martens` -> `drmartens`, `J. Crew` -> `jcrew`
        .replace(/\b([a-z]{1,3})\.\s+/g, '$1')
        // `H & M` -> `hm`
        .replace(/\b([a-z])\s*&\s*/g, '$1')
        // `Barnes & Noble` and `Barnes&Noble` -> `barnesandnoble`
        .replace(/\s+&\s+|(?<=[a-z0-9]{3})&(?=\S)/g, 'and')
        .replace(/[^a-z0-9.-]/g, '')
    return /^[a-z0-9]/.test(joined) ? joined : name
}

/**
 * The domains a bare store NAME may stand for, likeliest first: `nike` and
 * `Best Buy` are `nike.com` and `bestbuy.com`, `argos` is `argos.co.uk`. The
 * caller checks which of them Caramel carries. Empty for anything that is a
 * host already, or no name at all.
 */
export function storeNameDomains(raw: string): string[] {
    // Written like a name: letters, digits and what names hold between them.
    if (
        !/^[a-z0-9\u00c0-\u024f][a-z0-9\u00c0-\u024f .&'’-]*$/i.test(raw.trim())
    )
        return []
    const name = storeSearchTerm(raw)
    if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(name)) return []
    return [`${name}.com`, `${name}.co.uk`]
}

/**
 * Whether a store domain sits under a UK public suffix (`co.uk`, `org.uk`,
 * `uk`, ...), so its page can speak the words UK shoppers search with.
 *
 * Search Console (28 days to 2026-09-22): 90% of the impressions on UK store
 * pages came from "<store> discount code" / "voucher code" queries, which a
 * "coupons & promo codes" title never mentions.
 */
export function isUkStoreDomain(domain: string): boolean {
    const suffix = getPublicSuffix(domain)
    return suffix === 'uk' || (suffix?.endsWith('.uk') ?? false)
}
