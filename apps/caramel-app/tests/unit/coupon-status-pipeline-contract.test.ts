import {
    COUPON_STATUSES,
    PROVEN_COUPON_STATUSES,
    RESTRICTED_COUPON_STATUSES,
    STATUS_META,
    VISIBLE_COUPON_STATUSES,
    couponBadge,
    isVisibleStatus,
} from '@/lib/coupons'
import { describe, expect, it } from 'vitest'

// The producer's whole `coupons.status` vocabulary, copied VERBATIM from
// caramel-coupons `contracts/coupon-status.json` "storable_statuses" (the same
// tuple as verification/db/status_vocabulary.py COUPON_STATUSES, which the
// pipeline's DB CHECK constraint enforces). Read 2026-12-14 at caramel-coupons
// main 2cf8b9c.
//
// Why a pinned copy: the two repos share no package, and on 2026-12-14 the
// app knew 9 of these 15 statuses. Every row the pipeline wrote with one of
// the other 6 (running, unknown, failed, auth_required, session_required,
// minimum_order_not_met) silently vanished from every listing: ~32k codes,
// udemy.com showing 2 of 118. When the pipeline adds a status, its contract
// test fails first; update the contract there, then this list and
// STATUS_TABLE here, consciously, in the same change.
const PIPELINE_STORABLE_STATUSES = [
    'auth_required',
    'category_restricted',
    'expired',
    'failed',
    'invalid',
    'minimum_order_not_met',
    'pending',
    'product_restriction',
    'retry',
    'running',
    'seller_specific',
    'session_required',
    'unknown',
    'valid',
    'valid_with_warning',
] as const

// Dead verdicts: the only pipeline statuses a listing never shows.
const DEAD_STATUSES = ['invalid', 'expired']

// Statuses the pipeline writes when a verification run proved nothing either
// way (owner decision 2026-12-14: show them as "Unverified", like pending).
const INCONCLUSIVE_STATUSES = [
    'running',
    'unknown',
    'failed',
    'auth_required',
    'session_required',
    'minimum_order_not_met',
]

describe('the app knows every status the coupon pipeline can store', () => {
    it('COUPON_STATUSES is exactly the pipeline vocabulary, no status missing and none invented', () => {
        expect([...COUPON_STATUSES].sort()).toEqual([
            ...PIPELINE_STORABLE_STATUSES,
        ])
    })

    it('every pipeline status except invalid/expired is visible in listings', () => {
        const expectedVisible = PIPELINE_STORABLE_STATUSES.filter(
            s => !DEAD_STATUSES.includes(s),
        )
        expect([...VISIBLE_COUPON_STATUSES].sort()).toEqual(expectedVisible)
        for (const status of DEAD_STATUSES) {
            expect(isVisibleStatus(status)).toBe(false)
        }
    })

    it('only `valid` counts as verified, so the store-page noindex rule and sitemap cannot gain verified codes', () => {
        expect(PROVEN_COUPON_STATUSES).toEqual(['valid'])
    })
})

describe('inconclusive pipeline outcomes are shown as Unverified, exactly like pending', () => {
    it.each(INCONCLUSIVE_STATUSES)(
        '%s renders the grey Unverified badge, is visible and is not restricted',
        status => {
            expect(STATUS_META[status as keyof typeof STATUS_META]).toEqual(
                STATUS_META.pending,
            )
            expect(isVisibleStatus(status)).toBe(true)
            expect(RESTRICTED_COUPON_STATUSES).not.toContain(status)
            expect(PROVEN_COUPON_STATUSES).not.toContain(status)
            expect(couponBadge(status, null)).toEqual({
                label: 'Unverified',
                tier: 'grey',
                provenByRecentWork: false,
            })
        },
    )

    it.each(INCONCLUSIVE_STATUSES)(
        '%s follows the pending rule for a fresh shopper success (Verified by recent use)',
        status => {
            const now = Date.parse('2026-12-14T12:00:00Z')
            const workedAnHourAgo = new Date(now - 60 * 60 * 1000)
            expect(couponBadge(status, workedAnHourAgo, now)).toEqual(
                couponBadge('pending', workedAnHourAgo, now),
            )
        },
    )
})
