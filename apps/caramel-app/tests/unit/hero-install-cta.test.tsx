// @vitest-environment jsdom
import HeroInstallCta, { heroCtaFor } from '@/components/growth/HeroInstallCta'
import {
    CHROME_WEB_STORE_URL,
    EDGE_ADDONS_URL,
    FIREFOX_ADDONS_URL,
    SAFARI_APP_STORE_URL,
} from '@/lib/brandLinks'
import { HOME_HERO_COPY } from '@/lib/marketing/homeContent'
import { SurfaceProvider } from '@/lib/surface/SurfaceProvider'
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The home page's one button must lead somewhere useful on every device.
// growthEvents is a TEST DOUBLE (trackMock).
const { trackMock } = vi.hoisted(() => ({ trackMock: vi.fn() }))
vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: trackMock }))

const UA = {
    chrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36',
    firefox:
        'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0',
    iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    chromeOnIphone:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/128.0 Mobile/15E148 Safari/604.1',
    android:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Mobile Safari/537.36',
    edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36 Edg/128.0',
    safariOnMac:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
    firefoxOnAndroid:
        'Mozilla/5.0 (Android 14; Mobile; rv:130.0) Gecko/130.0 Firefox/130.0',
    shell: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 CaramelApp/1.6.0 (ios)',
}

function visitWith(userAgent: string): void {
    Object.defineProperty(window.navigator, 'userAgent', {
        value: userAgent,
        configurable: true,
    })
    render(
        <SurfaceProvider>
            <HeroInstallCta reduceMotion />
        </SurfaceProvider>,
    )
}

beforeEach(() => trackMock.mockReset())
afterEach(cleanup)

describe('the words of the first screen', () => {
    it('keep the two searches the home page is found with', () => {
        const text = Object.values(HOME_HERO_COPY).join(' ')
        expect(text).toContain('coupon extension')
        expect(text).toContain('alternative to the Honey extension')
        expect(text).toContain('We don’t take creators’ commissions.')
    })
})

describe('the home page button', () => {
    it.each([
        ['chrome', 'Add to Chrome', CHROME_WEB_STORE_URL],
        ['firefox', 'Add to Firefox', FIREFOX_ADDONS_URL],
        ['edge', 'Add to Microsoft Edge', EDGE_ADDONS_URL],
        ['safariOnMac', 'Add to Safari', SAFARI_APP_STORE_URL],
        ['iphone', 'Get it for Safari', SAFARI_APP_STORE_URL],
        ['chromeOnIphone', 'Get it for Safari', SAFARI_APP_STORE_URL],
        ['firefoxOnAndroid', 'Add to Firefox', FIREFOX_ADDONS_URL],
        ['android', 'Find codes for a shop', '/coupons'],
    ] as const)('on %s says "%s"', async (device, label, href) => {
        visitWith(UA[device])
        const button = await waitFor(() =>
            screen.getByRole('link', { name: label }),
        )
        expect(button.getAttribute('href')).toBe(href)
    })

    it('leads to the four browser buttons while the browser is not known', () => {
        const html = renderToString(<HeroInstallCta reduceMotion />)
        expect(html).toContain('href="#install-extension"')
        expect(html).toContain('Add to my browser')
        expect(heroCtaFor('unknown', 'other').href).toBe('#install-extension')
    })

    it('reports the press with the store and its place on the page', async () => {
        visitWith(UA.chrome)
        fireEvent.click(await screen.findByText('Add to Chrome'))
        expect(trackMock).toHaveBeenCalledWith('install_cta_click', {
            store: 'chrome',
            platform: 'windows',
            browser: 'chrome',
            placement: 'home_hero',
        })
    })

    it('does not count the way to the code search as an install', async () => {
        visitWith(UA.android)
        fireEvent.click(await screen.findByText('Find codes for a shop'))
        expect(trackMock).not.toHaveBeenCalled()
    })

    it('sends an iPad, which calls itself a Mac, to the same listing', async () => {
        Object.defineProperty(window.navigator, 'maxTouchPoints', {
            value: 5,
            configurable: true,
        })
        try {
            visitWith(UA.safariOnMac)
            expect(await screen.findByText('Get it for Safari')).not.toBeNull()
            expect(screen.getByText(/Works in Safari\./)).not.toBeNull()
        } finally {
            Object.defineProperty(window.navigator, 'maxTouchPoints', {
                value: 0,
                configurable: true,
            })
        }
    })

    it('is not there inside our own app', async () => {
        visitWith(UA.shell)
        await waitFor(() =>
            expect(screen.queryByTestId('hero-install')).toBeNull(),
        )
    })
})
