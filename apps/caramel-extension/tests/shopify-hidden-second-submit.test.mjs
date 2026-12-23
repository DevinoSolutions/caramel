import { beforeEach, describe, expect, it } from 'vitest'

import { caramelSubmitBesideInput } from '../dom-utils.js'

// Shopify's one-page checkout, read live 2026-12-23 on 17 stores (desktop and
// phone, own checkout and Shop Pay): the discount form holds the Apply button
// and a second submit that no shopper can see or reach. Shopify also dropped
// the aria-label our configs name, so this fallback is all that finds the box's
// button, and "exactly one submit" made it answer none: on Shop Pay every run
// ended without one code typed.
beforeEach(() => {
    Element.prototype.checkVisibility = () => true
    document.body.innerHTML = `
        <form id="discount">
            <input name="reductions" type="text" placeholder="Discount code" />
            <button id="apply" type="submit" data-event-name="apply_discount">Apply</button>
            <button id="hidden" type="submit" tabindex="-1" aria-hidden="true">Submit</button>
        </form>`
})

const box = () => document.querySelector('input[name="reductions"]')

describe('caramelSubmitBesideInput on a form with a hidden second submit', () => {
    it('picks the Apply button the shopper sees', () => {
        expect(caramelSubmitBesideInput(box())?.id).toBe('apply')
    })

    it('still refuses to choose between two buttons a shopper can use', () => {
        document.getElementById('hidden').removeAttribute('aria-hidden')

        expect(caramelSubmitBesideInput(box())).toBeNull()
    })

    it('keeps the only submit a form has, even when it is marked hidden', () => {
        document.getElementById('apply').remove()

        expect(caramelSubmitBesideInput(box())?.id).toBe('hidden')
    })
})
