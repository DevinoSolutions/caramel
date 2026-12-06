// src/lib/analytics/gaSignUp.ts
//
// The GA4 `sign_up` conversion, sent ONCE per new account from the browser.
//
// Whether a request created an account is only known on the server (better-auth's
// `user.create.after`, signupHook.ts), and the social flows end in a redirect, so
// the server hands the fact to the browser in a one-shot cookie:
//
//   1. the response of the request that CREATED the account (email sign-up,
//      Google / Apple callback) sets `cm_ga_signup=<method>` (signupHook.ts
//      handleSignupFlowFinished). A sign-in to an existing account creates no
//      user, so it never gets the cookie;
//   2. the next page the browser loads with GA configured runs
//      `flushPendingGaSignUp` (GaSignUpEvent.tsx): it EXPIRES the cookie first,
//      then sends `gtag('event', 'sign_up', { method })`. A refresh, a second
//      tab or a later login finds no cookie and sends nothing.
//
// The event carries the method only (email | google | apple): no id, no
// address, no name. Not httpOnly on purpose: the browser must read and clear it.
// Isomorphic (cookie string in, cookie string out), like signupIntent.ts.
import { readCookieValues } from './cookieHeader'
import { isSignupMethod, type SignupMethod } from './signupVocabulary'

export const GA_SIGN_UP_COOKIE_NAME = 'cm_ga_signup'

/**
 * Long enough for an email sign-up whose first GA page load is the click on the
 * verification link in another tab; short enough that a browser that never
 * loads GA (blocked script) does not carry it around.
 */
export const GA_SIGN_UP_MAX_AGE_SECONDS = 24 * 60 * 60

/** The pending sign-up's method in a `Cookie` header / `document.cookie`, or null. */
export function parseGaSignUpCookie(
    cookieString: string | null | undefined,
): SignupMethod | null {
    for (const value of readCookieValues(
        cookieString,
        GA_SIGN_UP_COOKIE_NAME,
    )) {
        if (isSignupMethod(value)) return value
    }
    return null
}

/**
 * - `sent`: a pending sign-up was found and sent to GA (cookie cleared);
 * - `none`: nothing pending (or only a malformed value, now cleared);
 * - `waiting`: a sign-up is pending but `window.gtag` does not exist yet
 *   (the GA init script runs after hydration): the cookie is left for a retry.
 */
export type GaSignUpFlushResult = 'sent' | 'none' | 'waiting'

/**
 * Browser only: send the pending GA4 `sign_up`, at most once. The cookie is
 * expired BEFORE the event is sent, so nothing can send it twice. A no-op
 * outside the browser and while GA is not loaded.
 */
export function flushPendingGaSignUp(): GaSignUpFlushResult {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
        return 'none'
    }
    const cookies = document.cookie
    if (readCookieValues(cookies, GA_SIGN_UP_COOKIE_NAME).length === 0) {
        return 'none'
    }
    // @types/gtag.js declares window.gtag as always present; at runtime it
    // only exists once providers.tsx's GA init script has run.
    if (typeof window.gtag !== 'function') return 'waiting'

    const method = parseGaSignUpCookie(cookies)
    const secure = window.location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${GA_SIGN_UP_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax${secure}`
    if (!method) return 'none'
    window.gtag('event', 'sign_up', { method })
    return 'sent'
}
