// Shopify checkout configs whose Apply button no longer matches.
//
// The pipeline wrote `button[aria-label="Apply Discount Code"]` for Shopify's
// one-page checkout. Shopify dropped that label, so the selector matches
// nothing there (checked live 2026-12-23 on 17 shops, desktop and phone, on
// their own checkout and on Shop Pay). The extension's own fallback
// (dom-utils.js caramelSubmitBesideInput) wants exactly one submit button in the
// code's form, and that form now also holds an aria-hidden "Submit", so it
// answers none. On Shop Pay (shop.app), where the cart cannot be read, the run
// then typed no code at all and the card said "Auto-apply didn't stick".
//
// The feed puts the button's current marker FIRST in such a row's couponSubmit,
// scoped to the form that holds the discount box: a pay, address or gift card
// button is never in that form. Only the served payload changes; the catalog row
// is left as the pipeline wrote it, and the stored selector stays behind it.
//
// SHOPIFY_APPLY_BUTTON_ENABLED='false' is the kill switch: every row is served
// as stored again.

/** The one-page checkout's own Apply button, inside the discount box's form. */
export const SHOPIFY_APPLY_BUTTON =
    'form:has(input[name="reductions"]) button[data-event-name="apply_discount"]'

// The checkout's own discount box: input[name="reductions"] (any quoting).
const SHOPIFY_CHECKOUT_INPUT = /\[name=["']?reductions["']?\]/

// An XPath cannot share a comma list with a CSS selector.
const XPATH = /^\s*[/(]/

/**
 * The couponSubmit to serve for a store config: the stored one, with the
 * Shopify one-page checkout's Apply button put first when the row's coupon input
 * is that checkout's box and its button does not already name the marker.
 */
export function servedApplyButton<T extends string | null | undefined>(
    couponInput: string | null | undefined,
    applyButton: T,
    enabled: boolean,
): T | string {
    if (!enabled) return applyButton
    // Every other row is served exactly as stored.
    if (!couponInput || !SHOPIFY_CHECKOUT_INPUT.test(couponInput))
        return applyButton
    const stored = applyButton?.trim()
    if (!stored) return SHOPIFY_APPLY_BUTTON
    if (stored.includes('apply_discount') || XPATH.test(stored))
        return applyButton
    return `${SHOPIFY_APPLY_BUTTON}, ${stored}`
}
