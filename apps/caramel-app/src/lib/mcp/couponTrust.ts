// src/lib/mcp/couponTrust.ts
//
// What an assistant may say about a code. The catalog's raw `status` is the
// pipeline's own word: `failed` means OUR check broke, not that the code did,
// and the site shows it as "Unverified". An assistant reads the raw word and
// tells the shopper the code failed. So every coupon a tool returns carries the
// badge the coupon card shows (coupons.ts couponBadge) plus one sentence saying
// what it means, INSTEAD of the raw status.
import {
    couponBadge,
    isRecentlyFailing,
    minimumSpendText,
    type FailureSignal,
    type ProvenMinimumSpend,
} from '@/lib/coupons'

type CouponTrust = { label: string; meaning: string }

type TrustInput = FailureSignal & ProvenMinimumSpend & { status: string }

const NOT_PROVEN: CouponTrust = {
    label: 'Unverified',
    meaning:
        'Not proven either way: no check has settled whether the store takes it. It may work, and it has not been shown to fail.',
}

export function couponTrust(
    coupon: TrustInput,
    now: number = Date.now(),
): CouponTrust {
    // Like the card: a standing failure report beats an older proof.
    if (isRecentlyFailing(coupon, now)) {
        return {
            label: 'Reported not working',
            meaning:
                'Shoppers recently reported that it did not work. Try the other codes first.',
        }
    }
    const minimumSpend = minimumSpendText(coupon)
    const badge = couponBadge(
        coupon.status,
        coupon.lastWorkedAt,
        now,
        minimumSpend,
    )
    if (!badge || badge.tier === 'grey') return NOT_PROVEN
    const label = badge.label.replace(/^✓\s*/, '')
    if (badge.tier === 'amber') {
        return {
            label,
            meaning:
                'The store limits what it applies to, so it may not work for every cart.',
        }
    }
    if (badge.provenByRecentWork) {
        return {
            label,
            meaning: 'A shopper used it successfully in the last 24 hours.',
        }
    }
    return {
        label,
        meaning: minimumSpend
            ? `Caramel checked that the store takes it from a spend of ${minimumSpend}.`
            : 'Caramel checked that the store takes it.',
    }
}

/** A coupon as the tools return it: `trust` in place of the raw `status`. */
export function withTrust<T extends TrustInput>(
    coupon: T,
): Omit<T, 'status'> & { trust: CouponTrust } {
    const { status: _status, ...rest } = coupon
    return { ...rest, trust: couponTrust(coupon) }
}
