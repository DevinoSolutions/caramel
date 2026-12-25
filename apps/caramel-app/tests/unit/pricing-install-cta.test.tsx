// @vitest-environment jsdom
import PricingSection from '@/components/PricingSection'
import { GITHUB_REPO_URL } from '@/lib/brandLinks'
import { PRICING_COPY } from '@/lib/marketing/pricingContent'
import { staticPageBuilders } from '@/lib/seo/markdownTwins/staticPages'
import { EXTENSION_STAMP_ATTRIBUTE } from '@/lib/surface/detectSurface'
import { SurfaceProvider } from '@/lib/surface/SurfaceProvider'
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The pricing card's button opened GitHub until 2026-12-25, so a shopper ready
// to install landed on source code. Pinned here: it leads to an install on
// every device, and the source code stays one click away under its own name.

const { trackMock } = vi.hoisted(() => ({ trackMock: vi.fn() }))
vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: trackMock }))

const DESKTOP_CHROME =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36'
const DESKTOP_FIREFOX =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0'
const ANDROID_CHROME =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Mobile Safari/537.36'

const page = (
    <SurfaceProvider>
        <PricingSection />
    </SurfaceProvider>
)

async function openOn(userAgent: string) {
    Object.defineProperty(window.navigator, 'userAgent', {
        value: userAgent,
        configurable: true,
    })
    const { container } = render(page)
    await waitFor(() =>
        expect(container.querySelector('[data-surface="web"]')).toBeTruthy(),
    )
    return screen.getByRole('link', { name: PRICING_COPY.cta })
}

beforeEach(() => {
    trackMock.mockReset()
    document.documentElement.removeAttribute(EXTENSION_STAMP_ATTRIBUTE)
    // framer-motion's whileInView needs it; jsdom has none.
    class MockIntersectionObserver {
        observe() {}
        disconnect() {}
        unobserve() {}
    }
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
})
afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
})

describe('the pricing card button', () => {
    it.each([
        ['Chrome', DESKTOP_CHROME, 'chromewebstore.google.com', 'chrome'],
        ['Firefox', DESKTOP_FIREFOX, 'addons.mozilla.org', 'firefox'],
    ])(
        'sends a computer with %s to that store and counts it',
        async (_, userAgent, host, store) => {
            const button = await openOn(userAgent)
            expect(new URL(button.getAttribute('href')!).host).toBe(host)
            fireEvent.click(button)
            expect(trackMock).toHaveBeenCalledWith(
                'install_cta_click',
                expect.objectContaining({ store, placement: 'pricing_card' }),
            )
        },
    )

    it('sends a phone to /apps, never to a store that has nothing for it', async () => {
        const button = await openOn(ANDROID_CHROME)
        expect(button.getAttribute('href')).toBe('/apps')
    })

    it('already leads to /apps in the server HTML, before the browser is known', () => {
        const root = document.createElement('div')
        root.innerHTML = renderToStaticMarkup(page)
        const button = Array.from(root.querySelectorAll('a')).find(
            link => link.textContent === PRICING_COPY.cta,
        )
        expect(button?.getAttribute('href')).toBe('/apps')
    })

    it('is gone where the extension is installed; the source code link stays', async () => {
        document.documentElement.setAttribute(
            EXTENSION_STAMP_ATTRIBUTE,
            '1.0.0',
        )
        render(page)
        await waitFor(() =>
            expect(
                screen.queryByRole('link', { name: PRICING_COPY.cta }),
            ).toBeNull(),
        )
        expect(
            screen
                .getByRole('link', { name: PRICING_COPY.sourceLink })
                .getAttribute('href'),
        ).toBe(GITHUB_REPO_URL)
    })

    it('says the same in the Markdown twin', async () => {
        const { body } = await staticPageBuilders['/pricing']()
        expect(body).toContain('](https://grabcaramel.com/apps)')
        expect(body).toContain(`](${GITHUB_REPO_URL})`)
    })
})
