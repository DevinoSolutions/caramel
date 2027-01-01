// lib/relativeTime.ts
//
// Tiny, pure relative-time formatter for the app-owned "Just worked" /
// "Worked Xh ago" trust signal (W1). Deliberately dependency-free (coupons.ts
// is pure too) so it's safe to import into a 'use client' card. The extension
// popup carries a twin (popup-core.js's own formatWorkedAgo) — the two live
// across the app/extension package boundary and can't share a module, so they
// are kept in step by hand; the shared time constants (clock-skew tolerance)
// reach the popup through coupon-constants.generated.js.
import { isRecentlyFailing, workedAgeMs } from '@/lib/coupons'
import type { Coupon } from '@/types/coupon'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
/** Older than this, the signal is not shown at all: stale trust is no trust. */
const WORKED_AGO_CEILING_MS = 7 * DAY_MS

/**
 * The trust line for a lastWorkedAt timestamp:
 *   under 1 hour  → "Just worked"   (never "worked 0h ago")
 *   under 1 day   → "Worked 3h ago" (whole hours)
 *   up to 7 days  → "Worked 2d ago" (whole days)
 * Returns null (render nothing) when the value is absent, unparseable, further
 * in the future than coupons.ts's clock-skew tolerance, or older than 7 days.
 */
export function formatWorkedAgo(
    lastWorkedAt: string | Date | null | undefined,
    now: number = Date.now(),
): string | null {
    const age = workedAgeMs(lastWorkedAt, now)
    if (age === null || age > WORKED_AGO_CEILING_MS) return null
    if (age < HOUR_MS) return 'Just worked'
    if (age < DAY_MS) return `Worked ${Math.floor(age / HOUR_MS)}h ago`
    return `Worked ${Math.floor(age / DAY_MS)}d ago`
}

// UTC + a fixed locale: the landing strip renders on the server and again in
// the browser, so the date must not depend on either machine's zone/locale.
const WORKED_ON_DATE = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
})

/**
 * The landing "Codes that just worked" line, which (unlike a store-page card)
 * lists the newest worked codes however old: formatWorkedAgo() while that has
 * a label, then the date ("Worked Sep 12"). Null only for an absent,
 * unparseable or future timestamp.
 */
export function formatWorkedLabel(
    lastWorkedAt: string | Date | null | undefined,
    now: number = Date.now(),
): string | null {
    const ago = formatWorkedAgo(lastWorkedAt, now)
    if (ago) return ago
    if (workedAgeMs(lastWorkedAt, now) === null || !lastWorkedAt) return null
    return `Worked ${WORKED_ON_DATE.format(new Date(lastWorkedAt))}`
}

/**
 * The "not working" hint for a lastFailedAt timestamp (the caller has already
 * established the code is recently failing, coupons.ts isRecentlyFailing):
 *   under 1 hour → "Reported not working just now"
 *   under 1 day  → "Reported not working 3h ago" (whole hours)
 *   otherwise    → "Reported not working 2d ago" (whole days)
 * Worded as a report, never a verdict: it is shopper/extension feedback, not a
 * check we ran. Null when the value is absent, unparseable or in the future.
 */
export function formatFailedAgo(
    lastFailedAt: string | Date | null | undefined,
    now: number = Date.now(),
): string | null {
    const age = workedAgeMs(lastFailedAt, now)
    if (age === null) return null
    if (age < HOUR_MS) return 'Reported not working just now'
    if (age < DAY_MS)
        return `Reported not working ${Math.floor(age / HOUR_MS)}h ago`
    return `Reported not working ${Math.floor(age / DAY_MS)}d ago`
}

/** Older than this, our own try says nothing about the code any more. */
const REAL_TRY_CEILING_MS = 90 * DAY_MS

/**
 * Our own last real try of a code in the shop (T-29179), or null when there is
 * nothing to say: never tried, tried over 90 days ago, or superseded. A shopper
 * report newer than the try that says the opposite wins, as a later failure
 * already wins over an earlier success on the card.
 */
export function currentRealTry(
    coupon: Pick<
        Coupon,
        'lastRealTry' | 'lastWorkedAt' | 'lastFailedAt' | 'failWeight'
    >,
    now: number = Date.now(),
): Coupon['lastRealTry'] | null {
    const lastTry = coupon.lastRealTry
    const tryAge = workedAgeMs(lastTry?.at, now)
    if (!lastTry || tryAge === null || tryAge > REAL_TRY_CEILING_MS) return null
    const opposite =
        lastTry.result === 'refused'
            ? workedAgeMs(coupon.lastWorkedAt, now)
            : isRecentlyFailing(coupon, now)
              ? workedAgeMs(coupon.lastFailedAt, now)
              : null
    return opposite !== null && opposite < tryAge ? null : lastTry
}

/**
 * The line for a currentRealTry():
 *   "Tried in the shop 3h ago: it worked"
 *   "Tried in the shop 2d ago: refused"
 *   "Tried in the shop on Dec 12: refused" (older than 7 days)
 */
export function formatRealTry(
    lastTry: NonNullable<Coupon['lastRealTry']>,
    now: number = Date.now(),
): string | null {
    const age = workedAgeMs(lastTry.at, now)
    if (age === null) return null
    const when =
        age < HOUR_MS
            ? 'just now'
            : age < DAY_MS
              ? `${Math.floor(age / HOUR_MS)}h ago`
              : age <= WORKED_AGO_CEILING_MS
                ? `${Math.floor(age / DAY_MS)}d ago`
                : `on ${WORKED_ON_DATE.format(new Date(lastTry.at))}`
    const outcome = lastTry.result === 'works' ? 'it worked' : 'refused'
    return `Tried in the shop ${when}: ${outcome}`
}

/**
 * The code a store page opens with (T-30031): the first listed one whose last real
 * try in the shop worked. Null when there is none: the page then opens as before,
 * because only a code with a date behind it may stand above the others.
 */
export function provenLead(
    coupons: readonly Coupon[],
    now: number = Date.now(),
): Coupon | null {
    return (
        coupons.find(
            coupon =>
                !coupon.keepsFailing &&
                currentRealTry(coupon, now)?.result === 'works',
        ) ?? null
    )
}
