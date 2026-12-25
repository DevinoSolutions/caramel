// src/lib/analytics/couponApplyResult.ts
//
// One server-side PostHog event per extension verdict that LANDED on
// POST /api/coupons/[id]/report or POST /api/coupons/increment: "somebody
// applied this coupon at this store, and it worked / was tried".
//
// Why: the apply outcome was written to Postgres (`coupon_signals`) and nowhere
// else, so "how many applies work, at which stores, for which kind of code" was
// a database question instead of a funnel. The extension already sends the
// verdict to these two routes without the diagnostics opt-in (the outcome is
// what the signal needs), so an anonymous server-side count adds no new
// collection. Same shape as couponBoxPickOutcome.ts.
//
// Read it in PostHog: event `coupon_apply_result`, break down by `worked`,
// `source` and `merchant_id`; `via = report` carries the verdict, `via =
// increment` only says a code was tried (the extension reports "used" and the
// verdict as two calls).
//
// No PII, by construction: NO coupon code, URL, store error text, amount, user
// id, IP or user agent. A constant distinct id with `$process_person_profile:
// false` (no person is minted). `merchant_id` is the catalog's store domain
// (the `site` column, the same value `coupon_submit_outcome` calls `store`),
// read from the catalog by coupon id AFTER the response, never from the request.
import { readCouponMerchant } from '@/lib/couponsRepo'
import * as Sentry from '@sentry/nextjs'
import { after } from 'next/server'
import { captureServerEvent } from './posthogServer'

export const COUPON_APPLY_RESULT_EVENT = 'coupon_apply_result'

/** Which route the verdict arrived on. */
export type CouponApplyVia = 'report' | 'increment'

export interface CouponApplyResultEvent {
    via: CouponApplyVia
    /** The extension's verdict; null on `increment`, which carries none. */
    worked: boolean | null
    /** Catalog coupon id: used only to look up the merchant, never sent. */
    couponId: string
}

// Every verdict shares one anonymous id: the event is a counter, not a
// per-person record. The shopper's identity never enters this module.
const DISTINCT_ID = 'server:coupon-apply-result'

/**
 * Capture one event. Resolves true when PostHog accepted it. Never throws: a
 * failure is logged with context (captureServerEvent already sent a PostHog
 * failure to Sentry) and resolves false so the caller can check.
 */
export async function recordCouponApplyResult(
    event: CouponApplyResultEvent,
): Promise<boolean> {
    try {
        // A failed lookup still counts the verdict: the merchant is a
        // dimension, not the fact. The failure is reported, not swallowed.
        let merchant: Awaited<ReturnType<typeof readCouponMerchant>> = null
        try {
            merchant = await readCouponMerchant(event.couponId)
        } catch (error) {
            console.error('[coupon-apply-result] merchant lookup failed', error)
            Sentry.captureException(error, {
                tags: { operation: 'coupon_apply_result_merchant' },
            })
        }
        const captured = await captureServerEvent({
            event: COUPON_APPLY_RESULT_EVENT,
            distinctId: DISTINCT_ID,
            properties: {
                via: event.via,
                ...(event.worked === null ? {} : { worked: event.worked }),
                ...(merchant
                    ? {
                          merchant_id: merchant.merchantId,
                          source: merchant.source,
                      }
                    : {}),
                $process_person_profile: false,
            },
        })
        if (!captured) {
            console.warn(
                '[coupon-apply-result] event not captured (PostHog capture disabled or failed)',
                { via: event.via },
            )
        }
        return captured
    } catch (error) {
        console.error('[coupon-apply-result] capture threw', error, {
            via: event.via,
        })
        Sentry.captureException(error, {
            tags: { operation: 'coupon_apply_result' },
            extra: { via: event.via },
        })
        return false
    }
}

/**
 * Schedule the capture after the response is sent (`after()`), so a slow or
 * failing PostHog or lookup can never delay or break a report. If `after()`
 * itself is unavailable (no request scope) the failure is logged and reported,
 * never thrown into the request path.
 */
export function scheduleCouponApplyResult(event: CouponApplyResultEvent): void {
    try {
        after(() => recordCouponApplyResult(event))
    } catch (error) {
        console.error(
            '[coupon-apply-result] could not schedule capture',
            error,
            {
                via: event.via,
            },
        )
        Sentry.captureException(error, {
            tags: { operation: 'coupon_apply_result_schedule' },
            extra: { via: event.via },
        })
    }
}
