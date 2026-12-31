import { POST as reportPOST } from '@/app/api/coupons/[id]/report/route'
import { POST as incrementPOST } from '@/app/api/coupons/increment/route'
import { resetReportDedupeForTests } from '@/lib/couponReportDedupe'
import { resetReportVelocityForTests } from '@/lib/couponReportVelocity'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The two routes that emit `coupon_apply_result`: it is scheduled AFTER the
// write landed and ONLY then (an unknown coupon, a deduped repeat and a thrown
// write count nothing), with the route's verdict and the validated coupon id.
// The event itself is pinned in coupon-apply-result.test.ts.
//
// MOCKS (announced): the signal writers are the whole DB write and the catalog
// gate (ids 41..43 are catalog rows); prisma is a minimal transaction stand-in;
// scheduleCouponApplyResult is replaced so the test sees exactly what each route
// asked for. The real write SQL is pinned in couponsRepo.test.ts and
// coupons-report.test.ts.
const { scheduleMock, signalMocks, catalogIds, getSessionMock } = vi.hoisted(
    () => {
        const catalogIds = new Set<string>()
        return {
            catalogIds,
            scheduleMock: vi.fn(),
            getSessionMock: vi.fn(
                async (_opts: { headers: Headers }) => null as unknown,
            ),
            signalMocks: {
                recordWorked: vi.fn(async (id: string) => catalogIds.has(id)),
                recordFailed: vi.fn(async (id: string) => catalogIds.has(id)),
                recordUsage: vi.fn(async (id: string) => catalogIds.has(id)),
                sweepExpiredReporters: vi.fn(async () => undefined),
            },
        }
    },
)
vi.mock('@/lib/analytics/couponApplyResult', () => ({
    scheduleCouponApplyResult: scheduleMock,
}))
vi.mock('@/lib/couponSignals', () => signalMocks)
vi.mock('@/lib/prisma', () => ({
    default: {
        $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
            fn({
                couponReport: {
                    findFirst: vi.fn(async () => null),
                    create: vi.fn(async () => ({})),
                },
            }),
        ),
    },
}))
vi.mock('@/lib/auth/auth', () => ({
    auth: { api: { getSession: getSessionMock } },
}))
vi.mock('@/lib/rateLimit', async importOriginal => {
    const actual = await importOriginal<typeof import('@/lib/rateLimit')>()
    return { ...actual, checkRateLimit: vi.fn(async () => null) }
})

const EXTENSION_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop'

function report(id: string, body: unknown, ip = '203.0.113.1') {
    return new NextRequest(`http://localhost/api/coupons/${id}/report`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
        body: JSON.stringify(body),
    })
}

function increment(id: string, ip = '203.0.113.1') {
    return new NextRequest(`http://localhost/api/coupons/increment?id=${id}`, {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            'cf-connecting-ip': ip,
            host: 'localhost',
            origin: EXTENSION_ORIGIN,
        },
        body: JSON.stringify({}),
    })
}

beforeEach(() => {
    resetReportDedupeForTests()
    resetReportVelocityForTests()
    scheduleMock.mockClear()
    for (const mock of Object.values(signalMocks)) mock.mockClear()
    catalogIds.clear()
    for (const id of ['41', '42', '43']) catalogIds.add(id)
    getSessionMock.mockReset()
    getSessionMock.mockResolvedValue(null)
})

describe('POST /api/coupons/[id]/report schedules coupon_apply_result', () => {
    it.each([
        ['worked', true],
        ['failed', false],
    ] as const)(
        'an anonymous %s report schedules worked:%s with the coupon id, after the write',
        async (outcome, worked) => {
            const res = await reportPOST(report('42', { outcome }))
            expect(res.status).toBe(200)
            expect(scheduleMock).toHaveBeenCalledTimes(1)
            expect(scheduleMock).toHaveBeenCalledWith({
                via: 'report',
                worked,
                couponId: '42',
            })
        },
    )

    it('a signed-in report schedules it too, and carries no user id', async () => {
        getSessionMock.mockResolvedValue({
            session: { id: 's1' },
            // A young account: not established, so no stamp-cap bookkeeping.
            user: { id: 'user-1', createdAt: new Date() },
        })
        const res = await reportPOST(report('42', { outcome: 'worked' }))
        expect(res.status).toBe(200)
        expect(scheduleMock).toHaveBeenCalledTimes(1)
        expect(JSON.stringify(scheduleMock.mock.calls[0])).not.toContain(
            'user-1',
        )
    })

    it('an unknown coupon (404) schedules nothing', async () => {
        const res = await reportPOST(report('999', { outcome: 'worked' }))
        expect(res.status).toBe(404)
        expect(scheduleMock).not.toHaveBeenCalled()
    })

    it('a deduped repeat from the same reporter schedules nothing the second time', async () => {
        await reportPOST(report('42', { outcome: 'worked' }))
        const second = await reportPOST(report('42', { outcome: 'worked' }))
        expect((await second.json()).deduped).toBe(true)
        expect(scheduleMock).toHaveBeenCalledTimes(1)
    })

    it('a write that throws schedules nothing', async () => {
        signalMocks.recordWorked.mockRejectedValueOnce(new Error('db down'))
        // withRoute turns a throw into a 500 (and Sentry); the verdict never landed.
        const res = await reportPOST(report('42', { outcome: 'worked' }))
        expect(res.status).toBe(500)
        expect(scheduleMock).not.toHaveBeenCalled()
    })

    it('a stacking refusal (written nowhere) schedules nothing', async () => {
        const res = await reportPOST(
            report('42', {
                outcome: 'failed',
                storeReason:
                    "This code can't be combined with your existing discounts",
            }),
        )
        expect(res.status).toBe(200)
        expect(scheduleMock).not.toHaveBeenCalled()
    })
})

describe('POST /api/coupons/increment schedules coupon_apply_result', () => {
    it('a counted use schedules it with no verdict', async () => {
        const res = await incrementPOST(increment('42'))
        expect(res.status).toBe(200)
        expect(scheduleMock).toHaveBeenCalledTimes(1)
        expect(scheduleMock).toHaveBeenCalledWith({
            via: 'increment',
            worked: null,
            couponId: '42',
        })
    })

    it('an unknown coupon (404), an invalid id (400) and a deduped repeat schedule nothing', async () => {
        expect((await incrementPOST(increment('999'))).status).toBe(404)
        expect((await incrementPOST(increment('abc'))).status).toBe(400)
        await incrementPOST(increment('43'))
        const again = await incrementPOST(increment('43'))
        expect((await again.json()).deduped).toBe(true)
        expect(scheduleMock).toHaveBeenCalledTimes(1)
    })

    it('a write that throws schedules nothing', async () => {
        signalMocks.recordUsage.mockRejectedValueOnce(new Error('db down'))
        const res = await incrementPOST(increment('42'))
        expect(res.status).toBe(500)
        expect(scheduleMock).not.toHaveBeenCalled()
    })
})
