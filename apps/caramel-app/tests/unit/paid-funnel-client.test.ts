import { trackPaidFunnelEvent } from '@/lib/analytics/paidFunnelClient'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The browser half of the paid funnel. posthogBrowser and Sentry are TEST
// DOUBLES (…Mock).

const { posthogBrowserMock } = vi.hoisted(() => ({
    posthogBrowserMock: { capturePosthog: vi.fn() },
}))
vi.mock('@/lib/analytics/posthogBrowser', () => posthogBrowserMock)

const { sentryMock } = vi.hoisted(() => ({
    sentryMock: { captureException: vi.fn() },
}))
vi.mock('@sentry/nextjs', () => sentryMock)

beforeEach(() => {
    posthogBrowserMock.capturePosthog.mockReset()
    sentryMock.captureException.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

const input = {
    plan: 'pro_monthly',
    price: 9.99,
    currency: 'usd',
    source: 'pricing_page',
}

describe('trackPaidFunnelEvent', () => {
    it.each([
        'paywall_viewed',
        'upgrade_cta_clicked',
        'checkout_started',
    ] as const)(
        '%s is captured with exactly plan, price, currency (upper-case) and source',
        event => {
            expect(trackPaidFunnelEvent(event, input)).toBe(true)
            expect(posthogBrowserMock.capturePosthog).toHaveBeenCalledTimes(1)
            const [name, properties] =
                posthogBrowserMock.capturePosthog.mock.calls[0]!
            expect(name).toBe(event)
            expect(properties).toEqual({
                plan: 'pro_monthly',
                price: 9.99,
                currency: 'USD',
                source: 'pricing_page',
            })
        },
    )

    it('refuses invalid properties loudly: nothing is sent, Sentry gets it, the caller sees false', () => {
        expect(
            trackPaidFunnelEvent('paywall_viewed', { ...input, price: -5 }),
        ).toBe(false)
        expect(posthogBrowserMock.capturePosthog).not.toHaveBeenCalled()
        expect(sentryMock.captureException).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'PaidFunnelPropertiesError' }),
            expect.objectContaining({
                tags: expect.objectContaining({ event: 'paywall_viewed' }),
            }),
        )
    })

    it('a capture that fails inside PostHog is reported, not thrown', () => {
        posthogBrowserMock.capturePosthog.mockImplementation(
            (_name: string, _props: unknown, onError: (e: unknown) => void) =>
                onError(new Error('posthog threw')),
        )
        expect(trackPaidFunnelEvent('checkout_started', input)).toBe(true)
        expect(sentryMock.captureException).toHaveBeenCalledTimes(1)
    })

    it('the server-only events are not accepted by type', () => {
        // @ts-expect-error checkout_completed is server-only (paidFunnelServer.ts)
        trackPaidFunnelEvent('checkout_completed', input)
        // @ts-expect-error subscription_started is server-only
        trackPaidFunnelEvent('subscription_started', input)
        // @ts-expect-error subscription_payment_failed is server-only
        trackPaidFunnelEvent('subscription_payment_failed', input)
        expect(true).toBe(true)
    })
})
