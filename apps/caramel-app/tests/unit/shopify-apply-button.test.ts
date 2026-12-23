// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'

import {
    SHOPIFY_APPLY_BUTTON,
    servedApplyButton,
} from '@/lib/catalog/shopifyApplyButton'

// The rows below are shapes prod served on 2026-12-23.
const REDUCTIONS = 'input[name="reductions"]'
const OLD_LABEL = 'button[aria-label="Apply Discount Code"]'

describe('servedApplyButton', () => {
    it('puts the current Apply button first on a Shopify checkout row that names only the old label', () => {
        expect(servedApplyButton(REDUCTIONS, OLD_LABEL, true)).toBe(
            `${SHOPIFY_APPLY_BUTTON}, ${OLD_LABEL}`,
        )
    })

    it('leaves a row that already names the current button untouched', () => {
        const stored = `button[data-event-name="apply_discount"], ${OLD_LABEL}`

        expect(servedApplyButton(REDUCTIONS, stored, true)).toBe(stored)
    })

    it('leaves an XPath button alone: it cannot share a list with CSS', () => {
        const xpath = '//button[normalize-space(.)="Apply"]'

        expect(servedApplyButton(REDUCTIONS, xpath, true)).toBe(xpath)
    })

    it('never touches a store that is not a Shopify checkout', () => {
        expect(servedApplyButton('#coupon_code', '.apply', true)).toBe('.apply')
        expect(servedApplyButton(null, OLD_LABEL, true)).toBe(OLD_LABEL)
    })

    it('serves every row as stored when the kill switch is off', () => {
        expect(servedApplyButton(REDUCTIONS, OLD_LABEL, false)).toBe(OLD_LABEL)
    })
})

describe('SHOPIFY_APPLY_BUTTON', () => {
    it("matches the discount form's Apply button and no other button of the checkout", () => {
        document.body.innerHTML = `
            <form id="discount">
                <input name="reductions" />
                <button type="submit" data-event-name="apply_discount" id="apply">Apply</button>
                <button type="submit" tabindex="-1" aria-hidden="true">Submit</button>
            </form>
            <form id="address">
                <input name="postalCode" />
                <button type="submit">Save address</button>
            </form>
            <form id="gift"><input name="giftCard" /><button type="submit">Apply</button></form>
            <form id="stray"><button data-event-name="apply_discount">Apply</button></form>
            <button id="checkout-pay-button" data-event-name="pay_button_inline">Pay now</button>`

        expect(
            [...document.querySelectorAll(SHOPIFY_APPLY_BUTTON)].map(b => b.id),
        ).toEqual(['apply'])
    })
})
