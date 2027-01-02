'use client'
// src/lib/analytics/growthEvents.ts
//
// The growth-surface events the fleet spec measures weekly (install-prompt
// acceptance, store CTR, cross-app CTR). One typed entry point so the event
// names and their property vocabulary cannot drift between the prompt host,
// the /apps page and the "More from Devino" links.
//
// Browser-only (posthog-js, via posthogBrowser.ts, which queues a capture
// fired while the SDK loads). Best-effort like identity.ts: a capture failure
// is reported (console + Sentry) and swallowed — analytics must never break a
// render, and must never fail silently either.
import * as Sentry from '@sentry/nextjs'
import { captureFirstTouch } from './firstTouch'
import { buildFirstTouchProperties } from './identityProperties'
import { capturePosthog } from './posthogBrowser'

export type GrowthEventName =
    | 'prompt_shown'
    | 'prompt_dismissed'
    | 'prompt_accepted'
    | 'apps_page_view'
    | 'store_badge_click'
    | 'install_cta_click'
    | 'crossapp_click'
    | 'welcome_shops_shown'
    | 'welcome_shop_opened'

/** Which page an in-content install CTA sat on (`install_cta_click`). */
export type InstallCtaPlacement =
    | 'supported_stores'
    | 'compare_extensions'
    | 'honey_extension'
    | 'firefox_guide'
    | 'syrup_archived'
    | 'pricing_card'
    | 'code_refused_guide'
    | 'coupon_api_guide'
    | 'coupon_mcp_guide'
    | 'coupon_savings_guide'
    | 'coupon_submit_guide'
    | 'store_request_guide'
    | 'coupon_badge_guide'
    | 'home_features'
    | 'coupons_section'
    | 'coupons_inline'
    | 'profile_checklist'
    | 'profile_favorites'

export type GrowthEventProperties = {
    prompt_id?: string
    surface?: string
    platform?: string
    browser?: string
    store?: string
    target_app?: string
    placement?: InstallCtaPlacement
    /** `welcome_shop_opened`: the shop's domain and its place in the row (1 = first). */
    shop?: string
    position?: number
    /** `welcome_shops_shown`: how many shops the block showed. */
    shop_count?: number
    /** `install_cta_click`: the page the CTA sat on (filled by trackGrowthEvent). */
    path?: string
}

// The conversion-path events. Each carries the visitor's first-touch source
// (`first_utm_source`, `first_gclid`, ...) on the event itself, not only on the
// person profile: the profile is written once at identify, but "which campaign
// produced the install click" is a question about the event. (`signup_started`
// used to be one of these; it is server-side now, see signupCapture.ts.)
const FIRST_TOUCH_EVENTS: ReadonlySet<GrowthEventName> =
    new Set<GrowthEventName>(['install_cta_click', 'store_badge_click'])

export function trackGrowthEvent(
    name: GrowthEventName,
    properties: GrowthEventProperties,
): void {
    // Every install CTA reports the page it sat on, so the call sites stay
    // `{ store, placement }` and the vocabulary cannot drift per component.
    // `path` goes last: a caller cannot override it.
    const withPath: GrowthEventProperties =
        name === 'install_cta_click' && typeof window !== 'undefined'
            ? { ...properties, path: window.location.pathname }
            : properties
    // Caller properties win over the first-touch ones (they never collide
    // today: first-touch keys are all `first_*`).
    const enriched = FIRST_TOUCH_EVENTS.has(name)
        ? { ...buildFirstTouchProperties(captureFirstTouch()), ...withPath }
        : withPath
    capturePosthog(name, enriched, error => {
        console.error(`[analytics] growth event "${name}" failed`, error)
        Sentry.captureException(error, {
            tags: { analytics_operation: 'growth_event', event: name },
        })
    })
}
