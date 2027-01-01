// @vitest-environment jsdom
import CouponsSection from '@/components/coupons/coupons-section'
import { provenLead } from '@/lib/relativeTime'
import type { Coupon, CouponFilters } from '@/types/coupon'
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// T-30031: on a phone the first code of a store page sat below the install strip
// and the filters, off the first screen. A code our own last try in the shop
// proved now stands above both, once.

// ANNOUNCED STUB: one button that applies a discount-type filter.
vi.mock('@/components/coupons/coupon-filters', () => ({
    default: (props: { onChange: (next: Partial<CouponFilters>) => void }) => (
        <button
            type="button"
            data-testid="filters-stub"
            onClick={() => props.onChange({ type: 'CASH' })}
        >
            filter
        </button>
    ),
}))
vi.mock('next/image', () => ({
    default: (props: { alt?: string }) => <img alt={props.alt ?? ''} />,
}))

const NOW = Date.parse('2027-01-01T20:00:00Z')
const hoursAgo = (hours: number) =>
    new Date(NOW - hours * 60 * 60 * 1000).toISOString()

function coupon(id: string, extra: Partial<Coupon> = {}): Coupon {
    return {
        id,
        code: `CODE${id}`,
        site: 'example.com',
        title: `Title ${id}`,
        description: 'desc',
        rating: 4,
        discount_type: 'PERCENTAGE',
        discount_amount: 10,
        expiry: null,
        expired: false,
        timesUsed: 0,
        keepsFailing: false,
        ...extra,
    }
}
const worked = { lastRealTry: { at: hoursAgo(3), result: 'works' as const } }
const refused = { lastRealTry: { at: hoursAgo(3), result: 'refused' as const } }

const page = (coupons: Coupon[], leadWithProven = true) => (
    <CouponsSection
        defaultFilters={{ site: 'example.com' }}
        initialCoupons={coupons}
        initialTotal={coupons.length}
        disableInitialFetch
        leadWithProven={leadWithProven}
        renderedAt={NOW}
    />
)

beforeEach(() => {
    vi.stubGlobal(
        'IntersectionObserver',
        class {
            observe() {}
            disconnect() {}
            unobserve() {}
        },
    )
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
            ok: true,
            json: async () => ({
                sites: [],
                discountTypes: [],
                coupons: [],
                total: 0,
            }),
        })),
    )
})
afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
})

describe('which code may lead', () => {
    it('is the first one that worked at our last try, never an untried or refused one', () => {
        const list = [
            coupon('1'),
            coupon('2', refused),
            coupon('3', worked),
            coupon('4', worked),
        ]
        expect(provenLead(list, NOW)?.id).toBe('3')
    })

    it('is none when a shopper reported it failing since, or it keeps failing', () => {
        expect(
            provenLead(
                [
                    coupon('1', { ...worked, keepsFailing: true }),
                    coupon('2', {
                        ...worked,
                        lastFailedAt: hoursAgo(1),
                        failWeight: 4,
                    }),
                ],
                NOW,
            ),
        ).toBeNull()
    })
})

describe('the store page', () => {
    it('shows the proven code with its date above the filters, in the server HTML, and only once', () => {
        const html = renderToString(
            page([coupon('1'), coupon('2', worked), coupon('3')]),
        )
        const dom = new DOMParser().parseFromString(html, 'text/html')
        const lead = dom.querySelector('[data-testid="proven-lead"]')
        const filters = dom.querySelector('[data-testid="filters-stub"]')
        expect(lead?.textContent).toContain('Title 2')
        expect(lead?.textContent).toContain(
            'Tried in the shop 3h ago: it worked',
        )
        // Visible as the server sends it, before any script has run.
        expect(lead?.innerHTML).not.toMatch(/opacity:\s*0[;"]/)
        expect(
            lead!.compareDocumentPosition(filters!) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
        expect(
            [...dom.querySelectorAll('h3')].filter(
                h => h.textContent === 'Title 2',
            ),
        ).toHaveLength(1)
        expect([...dom.querySelectorAll('h3')].map(h => h.textContent)).toEqual(
            ['Title 2', 'Title 1', 'Title 3'],
        )
    })

    it('opens as before when no code is proven, and on a list that did not ask for it', () => {
        render(page([coupon('1'), coupon('2', refused)]))
        expect(screen.queryByTestId('proven-lead')).toBeNull()
        cleanup()
        render(page([coupon('1', worked)], false))
        expect(screen.queryByTestId('proven-lead')).toBeNull()
    })

    it('keeps its own copy button working', async () => {
        const writeText = vi.fn(async () => {})
        vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
        render(page([coupon('1', worked)]))
        await act(async () => {
            fireEvent.click(
                within(screen.getByTestId('proven-lead')).getByRole('button', {
                    name: 'Get Coupon Code',
                }),
            )
        })
        expect(writeText).toHaveBeenCalledWith('CODE1')
    })

    it('steps back once the shopper filters', async () => {
        render(page([coupon('1', worked), coupon('2')]))
        expect(screen.getByTestId('proven-lead')).toBeTruthy()
        await act(async () => {
            fireEvent.click(screen.getByTestId('filters-stub'))
        })
        expect(screen.queryByTestId('proven-lead')).toBeNull()
    })
})
