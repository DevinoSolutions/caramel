// src/lib/analytics/signupIntent.ts
//
// The one-cookie hand-off that lets the SERVER record `signup_started` for the
// social buttons on the SIGN-UP page.
//
// Why a cookie. Google / Apple are the same better-auth endpoint
// (`POST /api/auth/sign-in/social`) whether the visitor is on /signup or on
// /login, and the account (if any) is created many seconds later on a
// different request (the provider's `/callback/:id`). Nothing in the endpoint
// says "this click is a sign-up". The sign-up page therefore writes this cookie
// just before it starts the redirect; the server reads it at both ends:
//
//   1. at the start of the flow (`hooks.before`, signupHook.ts) it records an
//      EXPLICIT `signup_started` (the visitor chose "Sign up"), and
//   2. when the account is created (`user.create.after`) it sees the same
//      cookie, knows the start was already counted, and does not add an
//      IMPLICIT one (signupCapture.ts `recordSignup`).
//
// A sign-in click on /login or the extension carries no cookie, so a first-time
// user there gets exactly one IMPLICIT `signup_started` at creation instead.
//
// Isomorphic on purpose (cookie string in, cookie string out): the browser
// writer and the server reader share one name, one lifetime and one parser.
import { readCookieValues } from './cookieHeader'
import { isSignupMethod, type SignupMethod } from './signupVocabulary'

export const SIGNUP_INTENT_COOKIE_NAME = 'cm_signup_intent'

/** Long enough for a provider round trip (2FA, account chooser), short enough not to outlive the attempt. */
export const SIGNUP_INTENT_MAX_AGE_SECONDS = 30 * 60

/** The `Set-Cookie` value (sans `Secure`) for "this visitor chose to sign up with `method`". */
export function serializeSignupIntentCookie(method: SignupMethod): string {
    return `${SIGNUP_INTENT_COOKIE_NAME}=${method}; Path=/; Max-Age=${SIGNUP_INTENT_MAX_AGE_SECONDS}; SameSite=Lax`
}

/**
 * The method the visitor chose on the sign-up page, from a `Cookie` header /
 * `document.cookie` string; null when absent or not a known method.
 */
export function parseSignupIntent(
    cookieString: string | null | undefined,
): SignupMethod | null {
    for (const value of readCookieValues(
        cookieString,
        SIGNUP_INTENT_COOKIE_NAME,
    )) {
        if (isSignupMethod(value)) return value
    }
    return null
}

/**
 * Browser only: record that the visitor just chose to sign up with `method`.
 * A cookie write that fails (storage disabled) only costs the explicit start:
 * the server then records an implicit one at creation, so nothing is lost.
 */
export function markSignupIntent(method: SignupMethod): void {
    if (typeof document === 'undefined') return
    const secure = window.location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${serializeSignupIntentCookie(method)}${secure}`
}
