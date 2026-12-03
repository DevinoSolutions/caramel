import {
    captureServerPaidFunnelEvent,
    paidFunnelEventUuid,
} from '@/lib/analytics/paidFunnelServer'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The server half of the paid funnel. The posthog-node wrapper and Sentry are
// TEST DOUBLES (…Mock); nothing here talks to PostHog.

const { posthogServerMock } = vi.hoisted(() => ({
    posthogServerMock: { captureServerEvent: vi.fn() },
}))
vi.mock('@/lib/analytics/posthogServer', () => posthogServerMock)

const { sentryMock } = vi.hoisted(() => ({
    sentryMock: { captureException: vi.fn() },
}))
vi.mock('@sentry/nextjs', () => sentryMock)

beforeEach(() => {
    posthogServerMock.captureServerEvent.mockReset().mockResolvedValue(true)
    sentryMock.captureException.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

const base = {
    userId: 'user_1',
    plan: 'pro_monthly',
    price: 9.99,
    currency: 'usd',
    idempotencyKey: 'evt_1Nxyz',
}

const UUID_V5 =
    /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('paidFunnelEventUuid (retry safety)', () => {
    it('is a v5 UUID, stable for the same (event, key), different for a different event or key', () => {
        const a = paidFunnelEventUuid('checkout_completed', 'evt_1')
        expect(a).toMatch(UUID_V5)
        expect(paidFunnelEventUuid('checkout_completed', 'evt_1')).toBe(a)
        expect(paidFunnelEventUuid('subscription_started', 'evt_1')).not.toBe(a)
        expect(paidFunnelEventUuid('checkout_completed', 'evt_2')).not.toBe(a)
    })

    it('is pinned: changing the namespace would re-count every redelivered webhook', () => {
        expect(paidFunnelEventUuid('checkout_completed', 'evt_1')).toBe(
            'f65885f6-f30e-5742-a7dc-75602c1ec8db',
        )
    })
})

describe('captureServerPaidFunnelEvent', () => {
    it('sends under the app user id with plan, price, upper-case currency, source "webhook" by default, and the deterministic uuid', async () => {
        await expect(
            captureServerPaidFunnelEvent({
                ...base,
                event: 'checkout_completed',
            }),
        ).resolves.toBe(true)

        expect(posthogServerMock.captureServerEvent).toHaveBeenCalledWith({
            event: 'checkout_completed',
            distinctId: 'user_1',
            uuid: paidFunnelEventUuid('checkout_completed', 'evt_1Nxyz'),
            properties: {
                plan: 'pro_monthly',
                price: 9.99,
                currency: 'USD',
                source: 'webhook',
            },
        })
    })

    it('carries the source through from checkout metadata when there is one', async () => {
        await captureServerPaidFunnelEvent({
            ...base,
            event: 'subscription_started',
            source: 'limit_gate',
        })
        expect(
            posthogServerMock.captureServerEvent.mock.calls[0]![0].properties
                .source,
        ).toBe('limit_gate')
    })

    it('a redelivered webhook is the SAME event (same uuid both times)', async () => {
        for (let i = 0; i < 2; i++) {
            await captureServerPaidFunnelEvent({
                ...base,
                event: 'subscription_payment_failed',
            })
        }
        const [first, second] =
            posthogServerMock.captureServerEvent.mock.calls.map(c => c[0])
        expect(first.uuid).toBe(second.uuid)
    })

    it('event-specific extras ride along but can never override the shared four', async () => {
        await captureServerPaidFunnelEvent({
            ...base,
            event: 'subscription_payment_failed',
            extra: {
                failure_code: 'card_declined',
                price: 1,
                plan: 'x',
                environment: 'spoofed',
                app_id: 'spoofed',
                $set: { email: 'x@y.z' },
                $process_person_profile: false,
            },
        })
        expect(
            posthogServerMock.captureServerEvent.mock.calls[0]![0].properties,
        ).toMatchObject({
            failure_code: 'card_declined',
            price: 9.99,
            plan: 'pro_monthly',
        })
        const sent =
            posthogServerMock.captureServerEvent.mock.calls[0]![0].properties
        expect(sent).not.toHaveProperty('environment')
        expect(sent).not.toHaveProperty('app_id')
        expect(sent).not.toHaveProperty('$set')
        expect(sent).not.toHaveProperty('$process_person_profile')
    })

    it.each([
        ['an invalid price', { price: -1 }],
        ['a missing idempotency key', { idempotencyKey: '' }],
        ['a missing user id', { userId: '' }],
        ['a non snake_case source', { source: 'Pricing Page' }],
    ])(
        '%s: nothing is sent, Sentry gets it, resolves false, never throws',
        async (_label, override) => {
            await expect(
                captureServerPaidFunnelEvent({
                    ...base,
                    ...override,
                    event: 'checkout_completed',
                }),
            ).resolves.toBe(false)
            expect(posthogServerMock.captureServerEvent).not.toHaveBeenCalled()
            expect(sentryMock.captureException).toHaveBeenCalledTimes(1)
        },
    )

    it('passes through a PostHog failure as false (captureServerEvent already reported it)', async () => {
        posthogServerMock.captureServerEvent.mockResolvedValue(false)
        await expect(
            captureServerPaidFunnelEvent({
                ...base,
                event: 'checkout_completed',
            }),
        ).resolves.toBe(false)
    })
})
