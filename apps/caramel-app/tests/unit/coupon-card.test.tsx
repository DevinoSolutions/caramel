// @vitest-environment jsdom
import CouponCard from '@/components/coupons/coupon-card'
import type { Coupon } from '@/types/coupon'
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const toastMock = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock }))

// W1 — the web card surfaces the app-owned "worked Xh ago" trust line only
// when a recent lastWorkedAt is present. These pins prove it renders for a
// fresh signal and stays absent when there's none or it's stale — and since
// the signal table starts empty (W2 wires the reporting), "absent" is the
// common path this must get right. Mirrors coupons-section.test.tsx's jsdom +
// RTL shape; framer-motion renders plain elements under jsdom (unmocked, same
// as that suite).
const baseCoupon: Coupon = {
    id: '1',
    code: 'SAVE10',
    site: 'example.com',
    title: 'Save 10%',
    description: '10% off',
    rating: 4,
    discount_type: 'PERCENTAGE',
    discount_amount: 10,
    expiry: null,
    expired: false,
    timesUsed: 0,
}

afterEach(cleanup)

describe('CouponCard names its store where a list mixes stores', () => {
    it('links the store above the title', () => {
        render(
            <CouponCard
                now={Date.now()}
                coupon={baseCoupon}
                index={0}
                showStore
            />,
        )
        expect(
            screen
                .getByRole('link', { name: 'example.com' })
                .getAttribute('href'),
        ).toBe('/coupons/example.com')
    })

    it("stays without it on a store's own page", () => {
        render(<CouponCard now={Date.now()} coupon={baseCoupon} index={0} />)
        expect(screen.queryByTestId('coupon-store')).toBeNull()
    })
})

describe('CouponCard — worked-ago trust line (W1)', () => {
    it('shows "Worked Xh ago" when lastWorkedAt is recent', () => {
        const twoHoursAgo = new Date(
            Date.now() - 2 * 60 * 60 * 1000,
        ).toISOString()

        render(
            <CouponCard
                now={Date.now()}
                coupon={{ ...baseCoupon, lastWorkedAt: twoHoursAgo }}
                index={0}
            />,
        )

        expect(screen.getByText('Worked 2h ago')).toBeTruthy()
    })

    it('renders no worked-ago line when lastWorkedAt is absent (the normal W1 state)', () => {
        render(<CouponCard now={Date.now()} coupon={baseCoupon} index={0} />)

        expect(screen.queryByText(/worked/i)).toBeNull()
    })

    it('renders no worked-ago line when lastWorkedAt is older than 7 days', () => {
        const eightDaysAgo = new Date(
            Date.now() - 8 * 24 * 60 * 60 * 1000,
        ).toISOString()

        render(
            <CouponCard
                now={Date.now()}
                coupon={{ ...baseCoupon, lastWorkedAt: eightDaysAgo }}
                index={0}
            />,
        )

        expect(screen.queryByText(/worked/i)).toBeNull()
    })
})

describe('CouponCard — discount badge claim integrity', () => {
    it('shows the real discount when the catalog has one', () => {
        render(<CouponCard now={Date.now()} coupon={baseCoupon} index={0} />)

        expect(screen.getByText('10%')).toBeTruthy()
        expect(screen.getByText('off')).toBeTruthy()
    })

    it('falls back to a number-free DEAL badge when no discount amount exists (never a fabricated "20%")', () => {
        render(
            <CouponCard
                now={Date.now()}
                coupon={{ ...baseCoupon, discount_amount: null }}
                index={0}
            />,
        )

        expect(screen.getByText('DEAL')).toBeTruthy()
        expect(screen.queryByText('20%')).toBeNull()
        expect(screen.queryByText('off')).toBeNull()
    })
})

describe('CouponCard — "Just worked" is Verified, never beside "Unverified"', () => {
    const pending: Coupon = { ...baseCoupon, status: 'pending' }

    it('an Unverified code applied successfully minutes ago says "Just worked" and wears the Verified check badge', () => {
        const tenMinutesAgo = new Date(
            Date.now() - 10 * 60 * 1000,
        ).toISOString()

        render(
            <CouponCard
                now={Date.now()}
                coupon={{ ...pending, lastWorkedAt: tenMinutesAgo }}
                index={0}
            />,
        )

        expect(screen.getByText('Just worked')).toBeTruthy()
        expect(screen.queryByText(/worked 0h ago/i)).toBeNull()
        const badge = screen.getByText('✓ Verified')
        expect(badge.getAttribute('data-tier')).toBe('green')
        expect(badge.getAttribute('title')).toMatch(/last 24 hours/)
        expect(screen.queryByText('Unverified')).toBeNull()
    })

    it('the same code with no recent apply stays Unverified', () => {
        render(<CouponCard now={Date.now()} coupon={pending} index={0} />)

        expect(screen.getByText('Unverified')).toBeTruthy()
        expect(screen.queryByText('✓ Verified')).toBeNull()
    })

    it('an apply older than 24h keeps the trust line but not the Verified upgrade', () => {
        const twoDaysAgo = new Date(
            Date.now() - 2 * 24 * 60 * 60 * 1000,
        ).toISOString()

        render(
            <CouponCard
                now={Date.now()}
                coupon={{ ...pending, lastWorkedAt: twoDaysAgo }}
                index={0}
            />,
        )

        expect(screen.getByText('Worked 2d ago')).toBeTruthy()
        expect(screen.getByText('Unverified')).toBeTruthy()
    })
})

describe('CouponCard: keeps-failing codes lose the green Verified badge', () => {
    const verified = { ...baseCoupon, status: 'valid' as const }
    // One clock per test: the card's `now` and the fixture time come from the
    // same instant. Two Date.now() calls a millisecond apart made the fixture
    // 2h minus 1 ms old, which the card floors to "1h ago" on a slow runner.
    const hoursBefore = (now: number, h: number) =>
        new Date(now - h * 60 * 60 * 1000).toISOString()

    it('a verified code shows the Verified badge', () => {
        render(<CouponCard now={Date.now()} coupon={verified} index={0} />)
        expect(screen.getByText(/Verified/)).toBeTruthy()
    })

    it('the same code flagged keepsFailing shows the "Reported not working" hint and NO Verified badge', () => {
        const now = Date.now()
        render(
            <CouponCard
                now={now}
                coupon={{
                    ...verified,
                    keepsFailing: true,
                    failCount: 4,
                    failWeight: 6,
                    lastFailedAt: hoursBefore(now, 2),
                }}
                index={0}
            />,
        )
        expect(screen.getByText(/Reported not working 2h ago/)).toBeTruthy()
        expect(screen.queryByText(/Verified/)).toBeNull()
    })

    it('a merely-failing code (not keepsFailing) keeps its badge: only the collapse tier drops it', () => {
        const now = Date.now()
        render(
            <CouponCard
                now={now}
                coupon={{
                    ...verified,
                    keepsFailing: false,
                    failCount: 2,
                    failWeight: 4,
                    lastFailedAt: hoursBefore(now, 2),
                }}
                index={0}
            />,
        )
        expect(screen.getByText(/Verified/)).toBeTruthy()
    })
})

// Owner decision 2026-10-19 (T-2956): a code that only works for a new account
// (the kept referral codes) says so on the card, instead of being hidden.
describe('CouponCard — "New customers only" label', () => {
    it('shows the label when the coupon is flagged newCustomersOnly', () => {
        render(
            <CouponCard
                now={Date.now()}
                coupon={{ ...baseCoupon, newCustomersOnly: true }}
                index={0}
            />,
        )

        expect(screen.getByText('New customers only')).toBeTruthy()
    })

    it('shows no label when the flag is false or absent', () => {
        render(
            <CouponCard
                now={Date.now()}
                coupon={{ ...baseCoupon, newCustomersOnly: false }}
                index={0}
            />,
        )
        render(<CouponCard now={Date.now()} coupon={baseCoupon} index={1} />)

        expect(screen.queryByText('New customers only')).toBeNull()
    })
})

// T-6893: the browser can refuse the clipboard write (document not focused,
// in-app browsers, Permissions-Policy: Sentry CARAMEL-2F). The click used to
// reject unhandled and do nothing at all; the code must still be shown.
describe('CouponCard: "Get Coupon Code" when the clipboard is refused', () => {
    const setClipboard = (writeText: () => Promise<void>) =>
        Object.defineProperty(window.navigator, 'clipboard', {
            value: { writeText: vi.fn(writeText) },
            configurable: true,
        })

    beforeEach(() => {
        toastMock.success.mockReset()
        toastMock.info.mockReset()
    })

    it('a refused write still shows the code, asks to copy it by hand, and keeps the "Did it work?" vote', async () => {
        setClipboard(() =>
            Promise.reject(
                new DOMException('Document is not focused.', 'NotAllowedError'),
            ),
        )
        render(<CouponCard now={Date.now()} coupon={baseCoupon} index={0} />)

        fireEvent.click(screen.getByRole('button', { name: 'Get Coupon Code' }))

        await waitFor(() =>
            expect(screen.getByText('Select the code to copy it')).toBeTruthy(),
        )
        // On the card itself: an overlay would cover it and the way to the shop.
        expect(screen.getByTestId('coupon-taken-code').textContent).toContain(
            'SAVE10',
        )
        expect(screen.queryByText('Your Code:')).toBeNull()
        expect(screen.queryByText('Code copied to clipboard!')).toBeNull()
        expect(screen.getByText('Did it work?')).toBeTruthy()
        expect(toastMock.info).toHaveBeenCalledWith(
            'Copy the code shown on the card',
        )
        expect(toastMock.success).not.toHaveBeenCalled()
    })

    it('a successful write still says the code was copied', async () => {
        setClipboard(() => Promise.resolve())
        render(<CouponCard now={Date.now()} coupon={baseCoupon} index={0} />)

        fireEvent.click(screen.getByRole('button', { name: 'Get Coupon Code' }))

        await waitFor(() =>
            expect(screen.getByText('Code copied to clipboard!')).toBeTruthy(),
        )
        expect(toastMock.success).toHaveBeenCalledWith('Coupon code copied!')
        expect(toastMock.info).not.toHaveBeenCalled()
        expect(screen.getByText('Did it work?')).toBeTruthy()
    })
})

// The code is used at the shop. The overlay that shows it closes after 3
// seconds, and until now nothing on the card led to the shop.
describe('CouponCard: the way to the shop once a code is taken', () => {
    beforeEach(() => {
        Object.defineProperty(window.navigator, 'clipboard', {
            value: { writeText: vi.fn(() => Promise.resolve()) },
            configurable: true,
        })
    })

    const takeCode = async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Get Coupon Code' }))
        await screen.findByTestId('coupon-taken-code')
    }

    it('keeps the code readable and links to the plain shop address, only after the code is taken', async () => {
        render(<CouponCard now={Date.now()} coupon={baseCoupon} index={0} />)
        expect(screen.queryByRole('link')).toBeNull()

        await takeCode()

        expect(screen.getByTestId('coupon-taken-code').textContent).toBe(
            'Your code: SAVE10',
        )
        const link = screen.getByRole('link', { name: 'Open example.com' })
        expect(link.getAttribute('href')).toBe('https://example.com')
        expect(link.getAttribute('rel')).toBe('nofollow noopener noreferrer')
    })

    it.each(['', 'example', 'example.com/sale', 'user@example.com', 'a b.com'])(
        'shows no link when the catalog has %j where a shop address belongs',
        async site => {
            render(
                <CouponCard
                    now={Date.now()}
                    coupon={{ ...baseCoupon, site }}
                    index={0}
                />,
            )
            await takeCode()
            expect(screen.queryByRole('link')).toBeNull()
        },
    )
})

// CARAMEL-18: the card's relative-time lines are computed from the `now` it is
// given (the server's render time), never from the machine's clock. A visitor
// whose clock was 3 h ahead got "Reported not working 14h ago" where the server
// HTML said "11h ago", and React threw a hydration error (#418) on the store
// page. Reproduced on prod 2026-11-03 with the page clock shifted +3 h.
describe('CouponCard — relative time follows the page clock, not the machine clock (CARAMEL-18)', () => {
    const HOUR = 60 * 60 * 1000
    const serverNow = Date.parse('2026-11-03T16:00:00Z')

    afterEach(() => {
        vi.useRealTimers()
    })

    it('renders the same "Reported not working" text when the browser clock is 3 h ahead', () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(serverNow + 3 * HOUR)
        const failing = {
            ...baseCoupon,
            failWeight: 5,
            lastFailedAt: new Date(serverNow - 11 * HOUR).toISOString(),
        }

        render(<CouponCard now={serverNow} coupon={failing} index={0} />)

        expect(screen.getByText('Reported not working 11h ago')).toBeTruthy()
        expect(screen.queryByText(/14h ago/)).toBeNull()
    })

    it('renders the same "Worked Xh ago" text when the browser clock is 3 h behind', () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(serverNow - 3 * HOUR)
        const worked = {
            ...baseCoupon,
            lastWorkedAt: new Date(serverNow - 5 * HOUR).toISOString(),
        }

        render(<CouponCard now={serverNow} coupon={worked} index={0} />)

        expect(screen.getByText('Worked 5h ago')).toBeTruthy()
    })
})

describe('CouponCard — where a verified code works', () => {
    const verified: Coupon = { ...baseCoupon, status: 'valid' }

    it('prints the country beside the Verified badge', () => {
        render(
            <CouponCard
                now={Date.now()}
                coupon={{
                    ...verified,
                    verificationMessage: 'Works in the United Kingdom',
                }}
                index={0}
            />,
        )
        expect(screen.getByTestId('coupon-works-in').textContent).toBe(
            'Works in the United Kingdom',
        )
    })

    it('prints no line for a code that works everywhere, or that is not verified', () => {
        render(<CouponCard now={Date.now()} coupon={verified} index={0} />)
        render(
            <CouponCard
                now={Date.now()}
                coupon={{
                    ...verified,
                    id: '2',
                    status: 'product_restriction',
                    verificationMessage: 'Not valid on sale items.',
                }}
                index={1}
            />,
        )
        expect(screen.queryByTestId('coupon-works-in')).toBeNull()
    })
})

describe('CouponCard: our own last try in the shop (T-29179)', () => {
    const daysAgo = (days: number) =>
        new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
    const card = (coupon: Partial<Coupon>) =>
        render(
            <CouponCard
                now={Date.now()}
                coupon={{ ...baseCoupon, ...coupon }}
                index={0}
            />,
        )

    it('shows the line for a code that worked and keeps its Verified badge', () => {
        card({
            status: 'valid',
            lastRealTry: { at: daysAgo(2), result: 'works' },
        })
        expect(screen.getByTestId('coupon-real-try').textContent).toBe(
            'Tried in the shop 2d ago: it worked',
        )
        expect(screen.getByText('✓ Verified')).toBeTruthy()
    })

    it('shows no green badge beside "refused"', () => {
        card({
            status: 'valid',
            lastRealTry: { at: daysAgo(2), result: 'refused' },
        })
        expect(screen.getByTestId('coupon-real-try').textContent).toBe(
            'Tried in the shop 2d ago: refused',
        )
        expect(screen.queryByText('✓ Verified')).toBeNull()
    })

    it('shows nothing for a code that was never really tried', () => {
        card({ status: 'valid' })
        expect(screen.queryByTestId('coupon-real-try')).toBeNull()
    })
})
