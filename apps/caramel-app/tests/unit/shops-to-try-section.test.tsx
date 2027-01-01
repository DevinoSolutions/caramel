// @vitest-environment jsdom
import WelcomePageClient from '@/app/welcome/WelcomePageClient'
import ShopsToTry from '@/components/ShopsToTry'
import ShopsToTrySection from '@/components/ShopsToTrySection'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The welcome page's "Try it now" block: plain links to the shops, one event per
// opened shop that names the shop and its place and nothing else, and no block
// at all when no shop qualifies or the read fails.

const { trackMock, readMock, sentryMock } = vi.hoisted(() => ({
    trackMock: vi.fn(),
    readMock: vi.fn(),
    sentryMock: { captureException: vi.fn() },
}))
vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: trackMock }))
vi.mock('@/lib/shopsToTryCache', () => ({ getShopsToTry: readMock }))
vi.mock('@sentry/nextjs', () => sentryMock)

const NOW = Date.parse('2027-01-02T12:00:00.000Z')
const shop = (domain: string, name: string, hoursAgo: number) => ({
    domain,
    name,
    lastWorkedAt: new Date(NOW - hoursAgo * 60 * 60 * 1000).toISOString(),
})
const SHOPS = [
    shop('soakandsleep.com', 'Soak and Sleep', 3),
    shop('511tactical.com', '5.11 Tactical', 50),
]

afterEach(() => {
    cleanup()
    trackMock.mockReset()
    readMock.mockReset()
    sentryMock.captureException.mockReset()
})

describe('ShopsToTry', () => {
    it('links straight to each shop in a new tab, with when a code last worked', () => {
        render(<ShopsToTry shops={SHOPS} renderedAt={NOW} />)
        expect(screen.getByRole('heading', { name: 'Try it now' })).toBeTruthy()
        const links = screen.getAllByRole('link')
        expect(links.map(a => a.getAttribute('href'))).toEqual([
            'https://soakandsleep.com',
            'https://511tactical.com',
        ])
        for (const link of links) {
            expect(link.getAttribute('target')).toBe('_blank')
            expect(link.getAttribute('rel')).toBe(
                'nofollow noopener noreferrer',
            )
        }
        expect(links[0]!.textContent).toContain('Code worked 3h ago')
        expect(links[1]!.textContent).toContain('Code worked 2d ago')
    })

    it('reports how many shops were shown once, and an opened shop with its place only', () => {
        const { rerender } = render(
            <ShopsToTry shops={SHOPS} renderedAt={NOW} />,
        )
        rerender(<ShopsToTry shops={SHOPS} renderedAt={NOW} />)
        expect(trackMock.mock.calls).toEqual([
            ['welcome_shops_shown', { shop_count: 2 }],
        ])
        fireEvent.click(screen.getAllByRole('link')[1]!)
        expect(trackMock).toHaveBeenLastCalledWith('welcome_shop_opened', {
            shop: '511tactical.com',
            position: 2,
        })
    })

    it('speaks of one shop when there is one', () => {
        render(<ShopsToTry shops={SHOPS.slice(0, 1)} renderedAt={NOW} />)
        expect(
            screen.getByText(/A code worked in this shop in the last 7 days\./),
        ).toBeTruthy()
    })
})

describe('ShopsToTrySection', () => {
    it('is nothing when no shop qualifies', async () => {
        readMock.mockResolvedValue([])
        expect(await ShopsToTrySection()).toBeNull()
    })

    it('is nothing, and reported, when the read fails', async () => {
        const boom = new Error('db down')
        readMock.mockRejectedValue(boom)
        expect(await ShopsToTrySection()).toBeNull()
        expect(sentryMock.captureException).toHaveBeenCalledWith(
            boom,
            expect.objectContaining({ tags: { area: 'welcome.shops-to-try' } }),
        )
    })
})

describe('the welcome page', () => {
    it('puts the block between the thank-you and the pin tip, and reads as before without it', () => {
        const { rerender } = render(
            <WelcomePageClient
                install={null}
                shopsToTry={<ShopsToTry shops={SHOPS} renderedAt={NOW} />}
            />,
        )
        const headings = () =>
            screen.getAllByRole('heading').map(h => h.textContent)
        expect(headings().slice(0, 3)).toEqual([
            'Caramel is installed. Thank you!',
            'Try it now',
            'Tip: pin Caramel so it is always one click away',
        ])
        rerender(<WelcomePageClient install={null} />)
        expect(headings()).not.toContain('Try it now')
    })
})
