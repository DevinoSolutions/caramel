// @vitest-environment jsdom
import VerificationRequestTemplate from '@/emails/VerificationRequestTemplate'
import { render } from '@react-email/render'
import { describe, expect, it } from 'vitest'

// The mail that stands between a new account and the codes (25 Dec 2026): it
// names what waits behind the click and the next step for somebody whose cart
// is still open in another tab.
describe('the mail that confirms an address', () => {
    const url = 'https://grabcaramel.com/api/auth/verify-email?token=t'
    const page = async () =>
        new DOMParser().parseFromString(
            await render(VerificationRequestTemplate({ url })),
            'text/html',
        )

    it('has one button, and it opens the personal link, which is also written out', async () => {
        const doc = await page()
        const buttons = [...doc.querySelectorAll('a')].filter(
            a => a.textContent?.trim() === 'Confirm my email',
        )
        expect(buttons.map(a => a.getAttribute('href'))).toEqual([url])
        expect(doc.body.textContent).toContain(url)
    })

    it('says what the click gives, the way back to the shop and how long the link works', async () => {
        const words = (await page()).body.textContent?.replace(/\s+/g, ' ')
        expect(words).toContain(
            'In the Caramel button in your browser you then see all the codes',
        )
        expect(words).toContain('Go back to your shop and open it again.')
        expect(words).toContain("Some won't work, and if none does")
        expect(words).toContain('The link works for 1 hour.')
    })
})
