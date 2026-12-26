import {
    alarmWhenCatalogIsStale,
    CATALOG_FRESHNESS_SCHEDULE,
    startCatalogFreshnessAlarm,
} from '@/lib/catalogFreshness'
import { isValidWallClockPeriodMinutes } from '@/lib/wallClockSchedule'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// When the supplier of the codes goes quiet, every page keeps working and every
// check stays green. The health route needs a secret and only the deploy check
// calls it, so the app looks by itself, four times a day.

const { aggregateMock, captureMessageMock, captureExceptionMock } = vi.hoisted(
    () => ({
        aggregateMock: vi.fn(),
        captureMessageMock: vi.fn(),
        captureExceptionMock: vi.fn(),
    }),
)
vi.mock('@/lib/prisma', () => ({
    default: { coupon: { aggregate: aggregateMock } },
}))
vi.mock('@/lib/env', () => ({ env: { CATALOG_MAX_AGE_HOURS: 48 } }))
vi.mock('@sentry/nextjs', () => ({
    captureMessage: captureMessageMock,
    captureException: captureExceptionMock,
}))

const HOUR = 60 * 60 * 1000
const newestRowIs = (ageMs: number) =>
    aggregateMock.mockResolvedValue({
        _count: 30,
        _max: { updatedAt: new Date(Date.now() - ageMs) },
    })

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
})

describe('the alarm when the supplier stops delivering', () => {
    it('rings when the newest supplier code is older than the limit', async () => {
        newestRowIs(49 * HOUR)
        await alarmWhenCatalogIsStale()
        expect(captureMessageMock).toHaveBeenCalledTimes(1)
        expect(captureMessageMock.mock.calls[0]![0]).toBe(
            'Coupon catalog: no new data from the supplier',
        )
    })

    it('stays quiet while codes arrive', async () => {
        newestRowIs(47 * HOUR)
        await alarmWhenCatalogIsStale()
        expect(captureMessageMock).not.toHaveBeenCalled()
    })

    it('rings for an empty catalog too', async () => {
        aggregateMock.mockResolvedValue({
            _count: 0,
            _max: { updatedAt: null },
        })
        await alarmWhenCatalogIsStale()
        expect(captureMessageMock).toHaveBeenCalledTimes(1)
    })

    it('reports a catalog it cannot read and does not throw into the timer', async () => {
        aggregateMock.mockRejectedValue(new Error('db down'))
        await expect(alarmWhenCatalogIsStale()).resolves.toBeUndefined()
        expect(captureExceptionMock).toHaveBeenCalledTimes(1)
    })

    it('looks by itself in production, at 08:23 UTC for one, and nowhere else', async () => {
        expect(
            isValidWallClockPeriodMinutes(
                CATALOG_FRESHNESS_SCHEDULE.periodMinutes,
            ),
        ).toBe(true)
        expect(startCatalogFreshnessAlarm().enabled).toBe(false)

        vi.useFakeTimers()
        vi.setSystemTime(new Date('2026-12-26T07:00:00Z'))
        vi.stubEnv('NODE_ENV', 'production')
        newestRowIs(49 * HOUR)
        expect(startCatalogFreshnessAlarm().enabled).toBe(true)

        await vi.advanceTimersByTimeAsync(82 * 60 * 1000)
        expect(aggregateMock).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(2 * 60 * 1000)
        expect(captureMessageMock).toHaveBeenCalledTimes(1)
        await vi.advanceTimersByTimeAsync(6 * HOUR)
        expect(captureMessageMock).toHaveBeenCalledTimes(2)
    })
})
