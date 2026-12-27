// @vitest-environment jsdom
import { gaPage, gaPageLiteral } from '@/lib/gtag'
import { expect, it } from 'vitest'

// Google Analytics gets the page's address without what signs somebody in, and
// each page as itself: a later event keeps the last address that was named.

const VALUE = 'q7Zk2Vb9Xw4Lp8Rt3Ns6'

it('names a cleaned address, and follows the visitor from page to page', () => {
    const inner = encodeURIComponent(`/reset-password?token=${VALUE}`)
    window.history.replaceState(
        {},
        '',
        `/login?redirect=${inner}&utm_source=mail&src=ext#${VALUE}`,
    )
    const first = gaPage()
    expect(first.page_location).toContain('/login?')
    expect(first.page_location).toContain('utm_source=mail')
    expect(first.page_location).toContain('src=ext')
    expect(gaPage()).toEqual(first)

    window.history.pushState({}, '', `/reset-password?token=${VALUE}`)
    const second = gaPage()
    expect(second.page_location).toMatch(/\/reset-password(\?|$)/)
    expect(second.page_referrer).toBe(first.page_location)

    window.history.pushState({}, '', '/coupons/example.com')
    const third = gaPage()
    expect(third.page_location).toMatch(/\/coupons\/example\.com$/)
    expect(third.page_referrer).toBe(second.page_location)
    expect(JSON.stringify([first, second, third])).not.toContain(VALUE)
})

it('cannot close the inline script it is written into', () => {
    window.history.pushState({}, '', '/x?utm_source=</script><b>')
    const text = gaPageLiteral()
    expect(text).not.toContain('<')
    expect(JSON.parse(text)).toEqual(gaPage())
})
