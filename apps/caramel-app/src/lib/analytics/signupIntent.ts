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
// just before it starts the redirect. Its value is `<method>.<intent id>`:
// the intent id is a fresh UUID per click and IS the identity of that
// sign-up start (signupStartLedger.ts turns it into the `signup_started`
// event uuid). So the cookie never decides "was a start already sent?" (it
// cannot know); it only names WHICH start this is, and PostHog's uuid dedupe
// plus the server's ledger make sending it from both ends harmless:
//
//   1. at the start of the flow (`hooks.before`, signupHook.ts) the server
//      sends the start (explicit);
//   2. when the account is created (`user.create.after`) the server sends it
//      again under the SAME uuid unless the ledger shows step 1 succeeded, so
//      a start that timed out or failed in step 1 is still counted, and one
//      that succeeded is not counted twice;
//   3. the intent is CONSUMED by that creation (signupStartLedger.ts, per
//      process) and the creating response EXPIRES the cookie in the browser
//      (signupHook.ts handleSignupFlowFinished), so a lingering cookie cannot
//      name the start of a later, different account, even across a restart.
//
// A sign-in click on /login or the extension carries no cookie, so a first-time
// user there gets exactly one IMPLICIT start at creation instead.
//
// Isomorphic on purpose (cookie string in, cookie string out): the browser
// writer and the server reader share one name, one lifetime and one parser.
import { readCookieValues } from './cookieHeader'
import { isSignupMethod, type SignupMethod } from './signupVocabulary'

export const SIGNUP_INTENT_COOKIE_NAME = 'cm_signup_intent'

/**
 * Longer than any provider round trip (2FA, account chooser, a phone call
 * mid-flow). A stale cookie is harmless: the server consumes an intent at the
 * account it started, and the id is unique per click.
 */
export const SIGNUP_INTENT_MAX_AGE_SECONDS = 2 * 60 * 60

const INTENT_ID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** What the sign-up page recorded: the method chosen and this click's unique id. */
export interface SignupIntent {
    method: SignupMethod
    id: string
}

/** The `Set-Cookie` value (sans `Secure`) for "this visitor chose to sign up with `intent.method`". */
export function serializeSignupIntentCookie(intent: SignupIntent): string {
    return `${SIGNUP_INTENT_COOKIE_NAME}=${intent.method}.${intent.id}; Path=/; Max-Age=${SIGNUP_INTENT_MAX_AGE_SECONDS}; SameSite=Lax`
}

/**
 * The intent in a `Cookie` header / `document.cookie` string; null when absent
 * or malformed (unknown method, id not a UUID).
 */
export function parseSignupIntent(
    cookieString: string | null | undefined,
): SignupIntent | null {
    for (const value of readCookieValues(
        cookieString,
        SIGNUP_INTENT_COOKIE_NAME,
    )) {
        const dot = value.indexOf('.')
        if (dot < 0) continue
        const method = value.slice(0, dot)
        const id = value.slice(dot + 1)
        if (isSignupMethod(method) && INTENT_ID_PATTERN.test(id)) {
            return { method, id: id.toLowerCase() }
        }
    }
    return null
}

/**
 * Browser only: record that the visitor just chose to sign up with `method`,
 * under a fresh intent id. A cookie write that fails (storage disabled) only
 * costs the explicit start: the server then records an implicit one at
 * creation, so nothing is lost.
 */
export function markSignupIntent(method: SignupMethod): void {
    if (typeof document === 'undefined') return
    const secure = window.location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${serializeSignupIntentCookie({ method, id: crypto.randomUUID() })}${secure}`
}
