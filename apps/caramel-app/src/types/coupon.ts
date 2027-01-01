// F-006 — the status vocabulary's single source of truth moved to
// lib/coupons.ts (imported by both this 'use client'-safe type module and
// server-only couponsDb.ts). Re-exported here so existing importers
// (`import type { CouponStatus } from '@/types/coupon'`) keep resolving.
import type { CouponStatus, REAL_TRY_RESULTS } from '@/lib/coupons'

export type { CouponStatus }

export interface Coupon {
    id: string
    code: string
    site: string
    title: string
    description: string
    rating: number
    // Not a closed union — the read boundary (couponsDb.ts's
    // CouponListRowSchema) uppercase-normalizes whatever string the
    // Python producer emits (and allows null) rather than rejecting
    // anything outside PERCENTAGE/CASH/SAVE; see that schema's comment.
    // Consumers that care about the discount shape (coupon-card.tsx)
    // narrow with `=== 'PERCENTAGE'` and treat everything else uniformly.
    discount_type: string | null
    discount_amount: number | null
    // Nullable — genuinely unrated/pending coupons have no expiry yet.
    expiry: string | null
    expired: boolean
    timesUsed: number
    status?: CouponStatus
    verificationMessage?: string | null
    // "New customers only" label (owner decision 2026-10-19): the code works
    // only for a brand-new account. Absent on older payloads = no label.
    newCustomersOnly?: boolean
    // The minimum spend this code was proven with (coupons.ts minimumSpendText).
    // Null/absent on every other coupon. The title already names it.
    minimumOrder?: number | null
    minimumOrderCurrency?: string | null
    // App-owned trust signal (W1): ISO timestamp of the last extension-reported
    // "worked" outcome, attached in app code by couponSignals.ts's
    // attachSignals() from the coupon_signals table — NOT a column on the
    // external catalog. Absent/null until the extension starts reporting (W2);
    // the card/popup render "worked Xh ago" only when it's present and recent.
    lastWorkedAt?: string | null
    // Failure side of the same overlay (attachSignals): when the last failed
    // apply was reported and how many have been, in total. The card shows its
    // "Reported not working" hint from coupons.ts's isRecentlyFailing() over
    // these + lastWorkedAt — shopper/extension reports, not verification.
    lastFailedAt?: string | null
    failCount?: number
    // The failure QUORUM (distinct reporters, weighted; couponSignals.ts
    // recordFailed) that isRecentlyFailing / keepsFailing actually read. failCount
    // above is the raw report count and decides nothing.
    failWeight?: number
    // coupons.ts keepsFailing(), computed server-side by attachSignals so the
    // website and the extension popup collapse the same codes. false/absent when
    // there is no signal. Presentation only: never a status or a deletion.
    keepsFailing?: boolean
    // The last time WE really tried this code in the shop (couponsRepo.ts
    // listStoreCoupons `lastRealTries`, T-29179): only the server-rendered store
    // page and its Markdown twin attach it. Absent everywhere else, and on a
    // code that was never really tried.
    lastRealTry?: {
        at: string
        result: (typeof REAL_TRY_RESULTS)[number]
    }
    // coupons.ts isRecentlyFailing() / isRecentlyRefused(), computed by
    // attachSignals: the groups the store's list order puts this code in, so
    // the extension keeps the app's order when it ranks by value (T-13810).
    recentlyFailing?: boolean
    recentlyRefused?: boolean
}

export interface CouponFilters {
    search: string
    site: string
    type: 'all' | 'PERCENTAGE' | 'CASH' | 'SAVE'
}
