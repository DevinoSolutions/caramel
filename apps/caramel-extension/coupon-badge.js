// The popup's proof badge for a coupon, and the one question a run asks of it.
// A leaf (it imports only the generated constants), so the popup and the content
// bundle share ONE meaning of "proven" without the content bundle taking the
// popup's logic module in. Twin of the app's src/lib/coupons.ts (workedAgeMs,
// couponBadge), kept in step by hand; the timings and labels come from
// coupon-constants.generated.js.
import { CaramelCoupons } from './coupon-constants.generated.js'

/** ms since lastWorkedAt (clamped to 0 within the clock-skew tolerance), or
 *  null when absent, unparseable, or too far in the future. */
export const workedAgeMs = (iso, now) => {
    if (!iso) return null
    const then = Date.parse(iso)
    if (Number.isNaN(then)) return null
    const age = now - then
    if (age < -CaramelCoupons.WORKED_AT_CLOCK_SKEW_TOLERANCE_MS) return null
    return Math.max(0, age)
}

/**
 * The badge {label, tier} to show for a coupon: its catalog status's
 * STATUS_META entry, upgraded to the Verified badge when the status is
 * unverified (grey tier) or absent AND a shopper's apply succeeded within
 * WORKED_VERIFIED_WINDOW_MS. Amber (restricted) and red (dead) are never
 * upgraded — see the app's coupons.ts for why. undefined = no badge.
 */
export const couponBadgeMeta = (status, lastWorkedAt, now = Date.now()) => {
    const meta = Object.hasOwn(CaramelCoupons.STATUS_META, status ?? '')
        ? CaramelCoupons.STATUS_META[status]
        : undefined
    const age = workedAgeMs(lastWorkedAt, now)
    const recentlyWorked =
        age !== null && age <= CaramelCoupons.WORKED_VERIFIED_WINDOW_MS
    if (recentlyWorked && (!meta || meta.tier === 'grey')) {
        return CaramelCoupons.STATUS_META.valid
    }
    return meta
}

/* True when every code on the list wears a badge that is not proof (Unverified,
 * Not valid, Expired). Verified and restricted codes are proof. So is a badge
 * this build cannot read: nothing true can be said about that code, so a run
 * does not claim anything. An empty list is not "none proven". */
// Called from coupon-runner.js.
export const caramelNoneProven = list =>
    list.length > 0 &&
    list.every(c =>
        ['grey', 'red'].includes(
            couponBadgeMeta(c?.status, c?.lastWorkedAt)?.tier,
        ),
    )
