// @vitest-environment jsdom
import CouponsInstallStrip from '@/components/coupons/CouponsInstallStrip'
import { COUPONS_BODY } from '@/lib/seo/guidePageCopy'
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

// The install strip sits under the hero of every coupons page, above the code
// list. It reports the same install_cta_click event as the sidebar card, with
// its own placement. growthEvents is a TEST DOUBLE (trackMock).
const { trackMock } = vi.hoisted(() => ({ trackMock: vi.fn() }))
vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: trackMock }))

beforeEach(() => {
    trackMock.mockReset()
    Object.defineProperty(window.navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36',
        configurable: true,
    })
})
afterEach(cleanup)

function renderStrip() {
    return render(
        <SurfaceProvider>
            <CouponsInstallStrip />
        </SurfaceProvider>,
    )
}

describe('CouponsInstallStrip', () => {
    it('links every browser store listed in COUPONS_BODY', async () => {
        renderStrip()
        await waitFor(() => screen.getByText('Firefox'))
        for (const browser of COUPONS_BODY.browsers) {
            const link = screen.getByText(browser.name).closest('a')
            expect(link?.getAttribute('href')).toBe(browser.href)
        }
    })

    it.each([
        [
            'an Android phone',
            'Firefox',
            'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Mobile Safari/537.36',
        ],
        [
            'an iPhone',
            'Safari',
            'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
        ],
    ])('shows %s only %s', async (_device, browser, userAgent) => {
        Object.defineProperty(window.navigator, 'userAgent', {
            value: userAgent,
            configurable: true,
        })
        renderStrip()
        await waitFor(() =>
            expect(
                screen.getAllByRole('link').map(link => link.textContent),
            ).toEqual([browser]),
        )
    })

    it('holds the room of one button on a small screen until the device is known', () => {
        const page = document.createElement('div')
        page.innerHTML = renderToString(<CouponsInstallStrip />)
        const links = [...page.querySelectorAll('a')]
        expect(links).toHaveLength(COUPONS_BODY.browsers.length)
        expect(
            links.filter(link => link.classList.contains('md:hidden')),
        ).toHaveLength(COUPONS_BODY.browsers.length - 1)
        expect(links[0]?.classList.contains('md:invisible')).toBe(true)
    })

    it('hides no button on a computer once the device is known', async () => {
        renderStrip()
        await waitFor(() =>
            expect(
                screen
                    .getAllByRole('link')
                    .filter(link =>
                        /md:(hidden|invisible)/.test(link.className),
                    ),
            ).toEqual([]),
        )
    })

    it('gives every pill a 44px minimum height on mobile', async () => {
        renderStrip()
        await waitFor(() => screen.getByText('Firefox'))
        for (const browser of COUPONS_BODY.browsers) {
            const link = screen.getByText(browser.name).closest('a')
            expect(link?.className).toContain('md:min-h-11')
        }
    })

    it('fires install_cta_click with the store and the coupons_inline placement', async () => {
        renderStrip()
        fireEvent.click(await waitFor(() => screen.getByText('Firefox')))
        expect(trackMock).toHaveBeenCalledExactlyOnceWith('install_cta_click', {
            store: 'firefox',
            placement: 'coupons_inline',
        })
    })

    it('renders nothing where the extension already is (the install gate)', async () => {
        document.documentElement.setAttribute('data-caramel-extension', '1')
        try {
            renderStrip()
            await waitFor(() =>
                expect(
                    screen.queryByTestId('coupons-install-strip'),
                ).toBeNull(),
            )
        } finally {
            document.documentElement.removeAttribute('data-caramel-extension')
        }
    })
})
