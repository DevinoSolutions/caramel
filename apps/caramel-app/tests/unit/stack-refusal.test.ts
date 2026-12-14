import { isStackRefusalReason } from '@/lib/stackRefusal'
import { describe, expect, it } from 'vitest'

// The sentences the extension's caramelRefusedForExistingDiscount
// (coupon-apply.js) treats as a stack refusal, and the ones it must not. Both
// copies of the pattern have to agree on these (src/lib/stackRefusal.ts).
describe('isStackRefusalReason', () => {
    it.each([
        "SAVE20 couldn't be used with your existing discounts.",
        'WELCOME10 couldn’t be used with your existing discounts.',
        'Cannot be combined with other offers',
        'This code cannot be combined with other promo codes.',
        'Only one promo code per order.',
        'A discount has already been applied to your order.',
        'Ein Rabatt wurde bereits angewendet',
        'Ce code ne peut pas être cumulé avec une autre remise',
        'No se puede combinar con otros descuentos',
    ])('stack refusal: %s', reason => {
        expect(isStackRefusalReason(reason)).toBe(true)
    })

    it.each([
        'This code is invalid or your bag doesn’t qualify. Please try again',
        'Sorry, the promo code you entered has expired!',
        'Enter a valid discount code',
        'SPRING15 discount code isn’t available to you right now',
        'Invalid code. Cannot be combined with other offers.',
        'Minimum spend $50',
        '',
        null,
        undefined,
    ])('not a stack refusal: %s', reason => {
        expect(isStackRefusalReason(reason)).toBe(false)
    })
})
