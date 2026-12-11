// Sites that host OTHER merchants' checkouts, so no code filed under them is
// a code for the store the shopper is paying.
//
// Coupon listings sometimes file codes under the host that ran a checkout:
// codes for many unrelated Shopify stores under "shop.app" (Shop Pay), and
// codes for many unrelated businesses under "stripe.com" (Stripe Checkout).
// The extension resolves shop.app and checkout.stripe.com to these sites, so
// it offered those codes on every such checkout, and they almost never apply.
//
// Newer extension builds key Shop Pay and Stripe checkouts on their merchant
// when the page (or the page the shopper came from) names it, and fall back
// to the host when it cannot; older installs always ask for the host.
// Answering no codes for these sites stops every client from offering codes
// that cannot apply.
export const NOT_A_MERCHANT_SITES: ReadonlySet<string> = new Set([
    'shop.app',
    'stripe.com',
])

export function isNotAMerchantSite(baseSite: string): boolean {
    return NOT_A_MERCHANT_SITES.has(baseSite.toLowerCase())
}
