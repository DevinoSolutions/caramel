import type { REAL_TRY_RESULTS } from '@/lib/coupons'
import type { Coupon } from '@/types/coupon'

type LastRealTry = {
    at: Date
    result: (typeof REAL_TRY_RESULTS)[number]
}

/** Puts each code's last real try (couponsRepo.ts listStoreCoupons) on its row,
 *  for the store page and its Markdown twin (Coupon.lastRealTry, T-29179). Rows
 *  without one stay as they are. "Works" goes only on a code that is valid now,
 *  and on none while the store has open checks; "refused" always does. */
export function withLastRealTries<T extends { id: string; status: string }>(
    coupons: T[],
    lastRealTries: ReadonlyMap<string, LastRealTry>,
    openChecks: number,
): (T & Pick<Coupon, 'lastRealTry'>)[] {
    return coupons.map(coupon => {
        const lastTry = lastRealTries.get(coupon.id)
        const shown =
            lastTry?.result === 'refused' ||
            (coupon.status === 'valid' && openChecks === 0)
        return lastTry && shown
            ? {
                  ...coupon,
                  lastRealTry: {
                      at: lastTry.at.toISOString(),
                      result: lastTry.result,
                  },
              }
            : coupon
    })
}
