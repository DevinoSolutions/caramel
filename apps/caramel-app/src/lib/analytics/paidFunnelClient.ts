'use client'
// src/lib/analytics/paidFunnelClient.ts
//
// The browser half of the paid funnel: paywall_viewed, upgrade_cta_clicked and
// checkout_started, with the shared property shape (paidFunnelEvents.ts). The
// three events that confirm money moved (checkout_completed,
// subscription_started, subscription_payment_failed) are NOT accepted here by
// type: they are server-only (paidFunnelServer.ts).
//
// Same contract as growthEvents.ts: posthog-js through posthogBrowser.ts
// (queued while the SDK loads, `environment` / `app_id` / `platform` come from
// the registered super properties), a capture failure is reported (console +
// Sentry) and never thrown into a render. Unlike a growth event it returns
// whether it was SENT: invalid properties are refused and reported rather than
// shipped, and the caller can see that.
//
// ⚠️ No caller exists on purpose: Caramel has no paywall, upgrade CTA or
// checkout (see the header of paidFunnelEvents.ts). Do not call this from a
// surface that is not a real paid one.
import * as Sentry from '@sentry/nextjs'
import {
    buildPaidFunnelProperties,
    CLIENT_PAID_FUNNEL_EVENT_NAMES,
    type ClientPaidFunnelEventName,
    type PaidFunnelPropertiesInput,
} from './paidFunnelEvents'
import { capturePosthog } from './posthogBrowser'

/**
 * Send one browser-side paid-funnel event. `true` = handed to PostHog (queued
 * if the SDK is still loading); `false` = refused (invalid properties, already
 * reported to Sentry).
 */
export function trackPaidFunnelEvent(
    event: ClientPaidFunnelEventName,
    properties: PaidFunnelPropertiesInput,
): boolean {
    // The type already refuses the server-only names; this is the runtime half
    // (a cast, plain JS or a dynamic name): a browser can neither prove nor
    // retry a payment, so those three are never sent from here.
    if (
        !(CLIENT_PAID_FUNNEL_EVENT_NAMES as readonly string[]).includes(event)
    ) {
        const error = new Error(
            `paid funnel event "${event}" is server-only; the browser may send ${CLIENT_PAID_FUNNEL_EVENT_NAMES.join(', ')}`,
        )
        console.error('[analytics] paid funnel event refused', error)
        Sentry.captureException(error, {
            tags: { analytics_operation: 'paid_funnel_event', event },
        })
        return false
    }
    let validated
    try {
        validated = buildPaidFunnelProperties(event, properties)
    } catch (error) {
        console.error(`[analytics] paid funnel event "${event}" refused`, error)
        Sentry.captureException(error, {
            tags: { analytics_operation: 'paid_funnel_event', event },
        })
        return false
    }
    capturePosthog(event, validated, error => {
        console.error(`[analytics] paid funnel event "${event}" failed`, error)
        Sentry.captureException(error, {
            tags: { analytics_operation: 'paid_funnel_event', event },
        })
    })
    return true
}
