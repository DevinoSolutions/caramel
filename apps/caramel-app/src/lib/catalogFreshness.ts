// src/lib/catalogFreshness.ts
//
// How old the newest supplier row of the catalog is, and the alarm for a
// supplier that delivers nothing. GET /api/health/db reports the same reading,
// but it needs a secret and only the deploy check calls it, and staleness alone
// keeps its answer at 200. So the alarm rides the app's own wall-clock timer:
// four looks a day, one Sentry issue while it lasts.
import { env } from '@/lib/env'
import prisma from '@/lib/prisma'
import {
    startWallClockTimer,
    type TimerStartDecision,
    type WallClockSchedule,
} from '@/lib/wallClockSchedule'
import * as Sentry from '@sentry/nextjs'
import 'server-only'

export interface CatalogFreshness {
    count: number
    freshestUpdatedAt: string | null
    ageMinutes: number | null
    /**
     * Older than CATALOG_MAX_AGE_HOURS (env.ts, 48 h by default). Never an
     * error by itself: the seeded catalog in CI and on a laptop ages past it.
     */
    stale: boolean
}

export async function readCatalogFreshness(): Promise<CatalogFreshness> {
    const { _count, _max } = await prisma.coupon.aggregate({
        // Supplier rows only: shopper submissions stamp updated_at = NOW(), so counting them would make a stalled supplier feed look fresh.
        // Not the expired ones: a push that only expires codes stamps them too,
        // and is no new data.
        where: { submissionSource: null, expired: false },
        _count: true,
        _max: { updatedAt: true },
    })
    const freshest = _max.updatedAt
    const ageMs = freshest ? Date.now() - freshest.getTime() : null
    return {
        count: _count,
        freshestUpdatedAt: freshest ? freshest.toISOString() : null,
        ageMinutes: ageMs === null ? null : Math.round(ageMs / 60000),
        stale:
            ageMs === null ||
            ageMs > env.CATALOG_MAX_AGE_HOURS * 60 * 60 * 1000,
    }
}

/** One look. A catalog that cannot be read is an error of its own, not "fresh". */
export async function alarmWhenCatalogIsStale(): Promise<void> {
    try {
        const freshness = await readCatalogFreshness()
        console.log(
            `[catalogFreshness] count=${freshness.count} ageMinutes=${freshness.ageMinutes} stale=${freshness.stale}`,
        )
        if (!freshness.stale) return
        Sentry.captureMessage('Coupon catalog: no new data from the supplier', {
            level: 'error',
            tags: { operation: 'catalog_stale_alarm' },
            extra: {
                ...freshness,
                limitHours: env.CATALOG_MAX_AGE_HOURS,
            },
        })
    } catch (error) {
        console.error('[catalogFreshness] could not read the catalog:', error)
        Sentry.captureException(error, {
            tags: { operation: 'catalog_stale_alarm' },
        })
    }
}

/** :23 past 02, 08, 14 and 20 UTC, away from the two retention sweeps. */
export const CATALOG_FRESHNESS_SCHEDULE: WallClockSchedule = {
    periodMinutes: 6 * 60,
    offsetMinutes: 2 * 60 + 23,
}

let started = false

export function startCatalogFreshnessAlarm(): TimerStartDecision {
    if (process.env.NODE_ENV !== 'production') {
        return { enabled: false, reason: 'non-production' }
    }
    if (started) return { enabled: true, reason: 'already started' }
    started = true
    const { nextSlotAt } = startWallClockTimer({
        name: 'catalogFreshness',
        schedule: CATALOG_FRESHNESS_SCHEDULE,
        onSlot: alarmWhenCatalogIsStale,
    })
    return {
        enabled: true,
        reason: `production default, next look ${nextSlotAt}`,
    }
}
