import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { caramelShopPayMerchantHost, caramelStoreHost } from '../dom-utils.js'

// A Shop Pay checkout runs on shop.app but renders the merchant's own Shopify
// checkout. Its header carries the merchant's storefront links; this is the
// shape read live off shop.app/checkout/10469048384/cn/... for mykitsch.com
// on 2026-12-05 (classes and the logo image trimmed).
const SHOP_PAY_HEADER = `
<header>
  <a href="https://mykitsch.com"><span>Navigate to Online Store</span></a>
  <a aria-label="Cart" id="cart-link" href="https://mykitsch.com/cart"></a>
</header>
<main><a href="https://privacy.shopify.com/en-TN">Your Privacy Choices</a></main>`

const doc = html => new DOMParser().parseFromString(html, 'text/html')
const at = url => {
    const u = new URL(url)
    return { hostname: u.hostname, pathname: u.pathname, href: u.href }
}
const CHECKOUT =
    'https://shop.app/checkout/10469048384/cn/hWNJvKmQjKDR3Vj5hAIT3UCh/en-tn/shoppay_login'

describe('Shop Pay checkout resolves to the merchant', () => {
    it('reads the merchant from the cart link', () => {
        expect(
            caramelShopPayMerchantHost(doc(SHOP_PAY_HEADER), at(CHECKOUT)),
        ).toBe('mykitsch.com')
    })

    it('falls back to the header logo link when there is no cart link', () => {
        const d = doc(
            '<header><a href="https://www.kitsch.example/">KITSCH</a></header>',
        )
        expect(caramelShopPayMerchantHost(d, at(CHECKOUT))).toBe(
            'www.kitsch.example',
        )
    })

    it('never names Shopify or the Shop app as the merchant', () => {
        const d = doc(`<header>
            <a id="cart-link" href="https://shop.app/cart"></a>
            <a href="https://privacy.shopify.com/en-TN">Privacy</a>
            <a href="https://cdn.shopifycdn.com/x">x</a></header>`)
        expect(caramelShopPayMerchantHost(d, at(CHECKOUT))).toBeNull()
    })

    it('returns null before the header has rendered', () => {
        expect(
            caramelShopPayMerchantHost(doc('<main></main>'), at(CHECKOUT)),
        ).toBeNull()
    })

    it('ignores shop.app pages that are not a checkout', () => {
        for (const url of ['https://shop.app/', 'https://shop.app/m/kitsch']) {
            expect(
                caramelShopPayMerchantHost(doc(SHOP_PAY_HEADER), at(url)),
            ).toBeNull()
        }
    })

    it('ignores every other host, merchant checkouts included', () => {
        const url =
            'https://mykitsch.com/checkouts/cn/hWNJvKmQjKDR3Vj5hAIT3UCh/en-tn'
        expect(
            caramelShopPayMerchantHost(doc(SHOP_PAY_HEADER), at(url)),
        ).toBeNull()
    })

    it('keeps the hostname off shop.app', () => {
        expect(caramelStoreHost()).toBe(location.hostname)
    })
})

// The store-identity entry points must ask caramelStoreHost(); a call that
// slips back to location.hostname puts shop.app's codes on every Shop Pay
// checkout again. Page-level uses (pause list, cart URL shapes, permissions)
// legitimately stay on the hostname and are not matched here.
describe('store lookups key on the store, not the page host', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..')
    const src = f => readFileSync(join(root, f), 'utf8')
    it.each([
        ['store-detect.js', /getDomainRecord\(location\.hostname\)/],
        ['store-detect.js', /caramelConfiglessRecord\(location\.hostname\)/],
        ['store-detect.js', /_finderMayOffer\(location\.hostname\)/],
        ['store-detect.js', /domain: location\.hostname/],
        ['coupon-runner.js', /getDomainRecord\(location\.hostname\)/],
        ['coupon-runner.js', /fetchCoupons\(location\.hostname/],
        ['coupon-runner.js', /domain: location\.hostname/],
        ['code-capture.js', /site: location\.hostname/],
    ])('%s has no %s', (file, re) => {
        expect(src(file)).not.toMatch(re)
    })
})
