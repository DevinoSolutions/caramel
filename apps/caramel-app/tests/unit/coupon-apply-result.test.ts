import { beforeEach, describe, expect, it, vi } from 'vitest'

// The `coupon_apply_result` event (src/lib/analytics/couponApplyResult.ts):
// what it carries, what it never carries, and that no failure reaches the
// caller. Mocked like coupon-box-pick-outcome.test.ts: the PostHog capture is
// replaced and after() runs its task inline. The merchant lookup is the one SQL
// read (couponsRepo.readCouponMerchant); its query is pinned in
// coupon-apply-result-repo.test.ts and the two routes' wiring in
// coupon-apply-result-routes.test.ts.

interface CapturedEvent {
    event: string
    distinctId: string
    properties?: Record<string, unknown>
}

// MOCKS (announced): the PostHog capture and the merchant lookup.
const { captureMock, merchantMock, sentryMock, afterMock } = vi.hoisted(() => ({
    captureMock: vi.fn(async (_args: CapturedEvent) => true),
    merchantMock: vi.fn(
        async (
            _id: string,
        ): Promise<{
            merchantId: string
            source: 'catalog' | 'shared'
        } | null> => ({
            merchantId: 'shop.example',
            source: 'catalog',
        }),
    ),
    sentryMock: vi.fn(),
    afterMock: vi.fn((task: () => unknown) => {
        void task()
    }),
}))
vi.mock('@/lib/analytics/posthogServer', () => ({
    captureServerEvent: captureMock,
}))
vi.mock('@/lib/couponsRepo', () => ({ readCouponMerchant: merchantMock }))
vi.mock('@sentry/nextjs', () => ({ captureException: sentryMock }))
vi.mock('next/server', () => ({ after: afterMock }))

import {
    COUPON_APPLY_RESULT_EVENT,
    recordCouponApplyResult,
    scheduleCouponApplyResult,
} from '@/lib/analytics/couponApplyResult'

beforeEach(() => {
    captureMock.mockReset()
    captureMock.mockResolvedValue(true)
    merchantMock.mockReset()
    merchantMock.mockResolvedValue({
        merchantId: 'shop.example',
        source: 'catalog',
    })
    sentryMock.mockReset()
    afterMock.mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

describe('recordCouponApplyResult', () => {
    it('sends the verdict with the store and the kind of coupon, on one anonymous id and no person', async () => {
        const ok = await recordCouponApplyResult({
            via: 'report',
            worked: true,
            couponId: '42',
        })

        expect(ok).toBe(true)
        expect(merchantMock).toHaveBeenCalledWith('42')
        expect(captureMock).toHaveBeenCalledTimes(1)
        const sent = captureMock.mock.calls[0]![0]
        expect(sent.event).toBe(COUPON_APPLY_RESULT_EVENT)
        expect(sent.event).toBe('coupon_apply_result')
        expect(sent.distinctId).toBe('server:coupon-apply-result')
        expect(sent.properties).toEqual({
            via: 'report',
            worked: true,
            merchant_id: 'shop.example',
            source: 'catalog',
            $process_person_profile: false,
        })
    })

    it('reports a failed verdict as worked:false, and a shared coupon as source "shared"', async () => {
        merchantMock.mockResolvedValue({
            merchantId: 'other.example',
            source: 'shared',
        })
        await recordCouponApplyResult({
            via: 'report',
            worked: false,
            couponId: '43',
        })
        expect(captureMock.mock.calls[0]![0].properties).toMatchObject({
            worked: false,
            source: 'shared',
            merchant_id: 'other.example',
        })
    })

    it('leaves `worked` out when the route carries no verdict (increment)', async () => {
        await recordCouponApplyResult({
            via: 'increment',
            worked: null,
            couponId: '42',
        })
        const props = captureMock.mock.calls[0]![0].properties!
        expect(props.via).toBe('increment')
        expect('worked' in props).toBe(false)
    })

    it('carries ONLY ids, enums and booleans: no code, url, reason, amount, user or ip', async () => {
        await recordCouponApplyResult({
            via: 'report',
            worked: true,
            couponId: '42',
        })
        const sent = captureMock.mock.calls[0]![0]
        expect(Object.keys(sent.properties!).sort()).toEqual([
            '$process_person_profile',
            'merchant_id',
            'source',
            'via',
            'worked',
        ])
        // The coupon id is the lookup key, never a property.
        expect(JSON.stringify(sent)).not.toContain('"42"')
    })

    it('still counts the verdict, without the merchant, when the lookup throws, and reports the failure', async () => {
        merchantMock.mockRejectedValue(new Error('db down'))
        const ok = await recordCouponApplyResult({
            via: 'report',
            worked: true,
            couponId: '42',
        })
        expect(ok).toBe(true)
        expect(captureMock.mock.calls[0]![0].properties).toEqual({
            via: 'report',
            worked: true,
            $process_person_profile: false,
        })
        expect(sentryMock).toHaveBeenCalledTimes(1)
    })

    it('omits the store for a coupon that is not a catalog row', async () => {
        merchantMock.mockResolvedValue(null)
        await recordCouponApplyResult({
            via: 'report',
            worked: true,
            couponId: '999',
        })
        const props = captureMock.mock.calls[0]![0].properties!
        expect('merchant_id' in props).toBe(false)
        expect('source' in props).toBe(false)
    })

    it('resolves false (never throws) when PostHog is off, fails or throws', async () => {
        captureMock.mockResolvedValueOnce(false)
        await expect(
            recordCouponApplyResult({
                via: 'report',
                worked: true,
                couponId: '42',
            }),
        ).resolves.toBe(false)

        captureMock.mockRejectedValueOnce(new Error('boom'))
        await expect(
            recordCouponApplyResult({
                via: 'report',
                worked: true,
                couponId: '42',
            }),
        ).resolves.toBe(false)
        expect(sentryMock).toHaveBeenCalledTimes(1)
    })
})

describe('scheduleCouponApplyResult', () => {
    it('defers the capture to after(), so the response never waits for it', () => {
        scheduleCouponApplyResult({
            via: 'report',
            worked: true,
            couponId: '42',
        })
        expect(afterMock).toHaveBeenCalledTimes(1)
    })

    it('never throws into the request when after() is unavailable, and reports it', () => {
        afterMock.mockImplementationOnce(() => {
            throw new Error('after called outside a request scope')
        })
        expect(() =>
            scheduleCouponApplyResult({
                via: 'increment',
                worked: null,
                couponId: '42',
            }),
        ).not.toThrow()
        expect(sentryMock).toHaveBeenCalledTimes(1)
        expect(captureMock).not.toHaveBeenCalled()
    })
})
