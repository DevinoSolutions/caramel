// @vitest-environment jsdom
import GetStartedChecklist from '@/app/profile/sections/GetStartedChecklist'
import ProfileInstallLink from '@/components/profile/ProfileInstallLink'
import type { ProfileOverview } from '@/lib/profile/types'
import { SurfaceProvider } from '@/lib/surface/SurfaceProvider'
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// "Get the extension" on the profile page opened the Chrome store in every
// browser until 2026-12-25. trackGrowthEvent is a TEST DOUBLE.

const { trackMock } = vi.hoisted(() => ({ trackMock: vi.fn() }))
vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: trackMock }))

const FIREFOX =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0'
const CHROME =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36'
const ANDROID =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Mobile Safari/537.36'

function openOn(
    userAgent: string,
    page = <ProfileInstallLink placement="profile_checklist" />,
) {
    Object.defineProperty(window.navigator, 'userAgent', {
        value: userAgent,
        configurable: true,
    })
    render(<SurfaceProvider>{page}</SurfaceProvider>)
    return () => screen.getByRole('link', { name: 'Get the extension' })
}

beforeEach(() => trackMock.mockReset())
afterEach(cleanup)

describe('"Get the extension" on the profile page', () => {
    it.each([
        ['Firefox', FIREFOX, 'https://addons.mozilla.org/', 'firefox'],
        ['Chrome', CHROME, 'https://chromewebstore.google.com/', 'chrome'],
    ])(
        'opens the store of %s and counts that store',
        async (_, userAgent, start, store) => {
            const link = openOn(userAgent)
            await waitFor(() =>
                expect(link().getAttribute('href')?.startsWith(start)).toBe(
                    true,
                ),
            )
            fireEvent.click(link())
            expect(trackMock).toHaveBeenCalledWith(
                'install_cta_click',
                expect.objectContaining({
                    store,
                    placement: 'profile_checklist',
                }),
            )
        },
    )

    it('opens /apps on a phone', () => {
        expect(openOn(ANDROID)().getAttribute('href')).toBe('/apps')
    })

    it('is what the "Get started" list of the page itself shows', async () => {
        // Only the fields the list reads.
        const overview = {
            hasExtensionActivity: false,
            favorites: [],
            savings: { syncEnabled: false },
        } as unknown as ProfileOverview
        const link = openOn(
            FIREFOX,
            <GetStartedChecklist overview={overview} />,
        )
        await waitFor(() =>
            expect(link().getAttribute('href')).toMatch(
                /^https:\/\/addons\.mozilla\.org\//,
            ),
        )
    })
})
