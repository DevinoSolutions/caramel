import {
    buildPaidFunnelProperties,
    CLIENT_PAID_FUNNEL_EVENT_NAMES,
    majorUnitsFromMinor,
    PAID_FUNNEL_EVENTS,
    PAID_FUNNEL_WEBHOOK_SOURCE,
    PaidFunnelPropertiesError,
    SERVER_ONLY_PAID_FUNNEL_EVENT_NAMES,
} from '@/lib/analytics/paidFunnelEvents'
import { describe, expect, it } from 'vitest'

// The fleet-wide paid-funnel vocabulary. These names are the contract with the
// other products' dashboards: a rename here is a breaking change, so they are
// pinned literally.

describe('paid funnel event names', () => {
    it('are exactly the six shared snake_case names', () => {
        expect(new Set(Object.values(PAID_FUNNEL_EVENTS))).toEqual(
            new Set([
                'checkout_completed',
                'checkout_started',
                'paywall_viewed',
                'subscription_payment_failed',
                'subscription_started',
                'upgrade_cta_clicked',
            ]),
        )
        expect(Object.keys(PAID_FUNNEL_EVENTS)).toHaveLength(6)
    })

    it('the browser may send three; the three that confirm money are server-only; together they are all six, with no overlap', () => {
        expect(new Set(CLIENT_PAID_FUNNEL_EVENT_NAMES)).toEqual(
            new Set([
                'paywall_viewed',
                'upgrade_cta_clicked',
                'checkout_started',
            ]),
        )
        expect(new Set(SERVER_ONLY_PAID_FUNNEL_EVENT_NAMES)).toEqual(
            new Set([
                'checkout_completed',
                'subscription_started',
                'subscription_payment_failed',
            ]),
        )
        const all = [
            ...CLIENT_PAID_FUNNEL_EVENT_NAMES,
            ...SERVER_ONLY_PAID_FUNNEL_EVENT_NAMES,
        ]
        expect(new Set(all).size).toBe(6)
        expect(new Set(all)).toEqual(new Set(Object.values(PAID_FUNNEL_EVENTS)))
    })

    it('the default server source is "webhook"', () => {
        expect(PAID_FUNNEL_WEBHOOK_SOURCE).toBe('webhook')
    })
})

describe('buildPaidFunnelProperties', () => {
    const valid = {
        plan: 'pro_monthly',
        price: 9.99,
        currency: 'usd',
        source: 'pricing_page',
    }

    it('keeps plan, price and source, and upper-cases the currency', () => {
        expect(buildPaidFunnelProperties('paywall_viewed', valid)).toEqual({
            plan: 'pro_monthly',
            price: 9.99,
            currency: 'USD',
            source: 'pricing_page',
        })
    })

    it.each([
        'pricing_page',
        'limit_gate',
        'settings_billing',
        'webhook',
        'a1',
    ])('accepts the source %s', source => {
        expect(
            buildPaidFunnelProperties('checkout_started', {
                ...valid,
                source,
            }).source,
        ).toBe(source)
    })

    it.each([
        ['an empty plan', { plan: '  ' }],
        ['a price in the wrong type', { price: '9.99' as unknown as number }],
        ['a negative price', { price: -1 }],
        ['NaN', { price: Number.NaN }],
        ['Infinity', { price: Number.POSITIVE_INFINITY }],
        ['a currency symbol', { currency: '$' }],
        ['a 4-letter currency', { currency: 'USDX' }],
        ['a Title Case source', { source: 'Pricing Page' }],
        ['a camelCase source', { source: 'pricingPage' }],
        ['an empty source', { source: '' }],
        ['a trailing underscore', { source: 'pricing_' }],
    ])('refuses %s, naming the event and the field', (_label, override) => {
        const call = () =>
            buildPaidFunnelProperties('upgrade_cta_clicked', {
                ...valid,
                ...override,
            })
        expect(call).toThrow(PaidFunnelPropertiesError)
        expect(call).toThrow(/^upgrade_cta_clicked: invalid paid-funnel/)
    })

    it('a free plan (price 0) is valid', () => {
        expect(
            buildPaidFunnelProperties('paywall_viewed', { ...valid, price: 0 })
                .price,
        ).toBe(0)
    })
})

describe('majorUnitsFromMinor', () => {
    it.each([
        [999, 'USD', 9.99],
        [500, 'JPY', 500],
        [1500, 'KWD', 1.5],
        [0, 'EUR', 0],
    ])('%i minor %s units is %f major', (minor, currency, major) => {
        expect(majorUnitsFromMinor(minor, currency)).toBe(major)
    })

    it('refuses a non-integer amount and an unknown currency', () => {
        expect(() => majorUnitsFromMinor(9.99, 'USD')).toThrow(RangeError)
        expect(() => majorUnitsFromMinor(100, 'ZZZZ')).toThrow(RangeError)
    })
})
