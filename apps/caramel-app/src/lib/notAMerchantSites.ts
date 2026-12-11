// Sites that host OTHER merchants' checkouts, so no code filed under them is
// a code for the store the shopper is paying.
//
// Coupon listings sometimes file codes under the host that ran a checkout:
// codes for many unrelated Shopify stores under "shop.app" (Shop Pay), and
// codes for many unrelated businesses under "stripe.com" (Stripe Checkout).
// The extension resolves shop.app and checkout.stripe.com to these sites, so
// it offered those codes on every such checkout, and they almost never apply.
//
// Newer extension builds key a Shop Pay checkout on its merchant, but older
// installs still ask for shop.app, and a Stripe Checkout has no merchant
// lookup yet. Answering no codes for these sites stops every client from
// offering codes that cannot apply.
export const NOT_A_MERCHANT_SITES: ReadonlySet<string> = new Set([
    'shop.app',
    'stripe.com',
])

export function isNotAMerchantSite(baseSite: string): boolean {
    return NOT_A_MERCHANT_SITES.has(baseSite.toLowerCase())
}
