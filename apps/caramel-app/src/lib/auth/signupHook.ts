// src/lib/auth/signupHook.ts
//
// The better-auth `databaseHooks.user.create.after` handler (wired in
// auth.ts): classify HOW the account was created and hand it to recordSignup.
//
// HOW THE HOOK GETS THE REQUEST (verified in better-auth 1.6.23,
// dist/db/with-hooks.mjs): `createWithHooks` calls
// `getCurrentAuthContext()` and passes it as the hook's second argument, a
// GenericEndpointContext (`EndpointContext & { context }`). While an auth
// endpoint is handling an HTTP request that context carries `headers` (the
// request's headers, including `cookie`), `path` (the matched route pattern,
// e.g. `/sign-up/email`, `/callback/:id`) and `params`. It is `null` when a
// user is created outside any endpoint (a direct adapter call, a script) —
// there is then no request to read a cookie from, and the signup is recorded
// as `source: 'unknown'`. The after-hook runs AFTER the transaction commits
// (queueAfterTransactionHook), so the User row exists when we update it.
//
// OAuth specifics: the `cm_ft` cookie is SameSite=Lax. Apple's callback is a
// cross-site POST, but better-auth answers that POST with a redirect to the
// GET form of the same callback (routes/callback.mjs), and a top-level GET
// navigation does carry Lax cookies, so the user is created on a request that
// has the cookie.
import { parseSignupIntent } from '@/lib/analytics/signupIntent'
import {
    isSignupMethod,
    type SignupSurface,
} from '@/lib/analytics/signupVocabulary'
import type { RecordedSignupMethod } from '@/lib/auth/signupCapture'
import {
    recordSignup,
    recordSignupStarted,
    type SignupOutcome,
} from '@/lib/auth/signupCapture'
import * as Sentry from '@sentry/nextjs'
import 'server-only'

/** The slice of better-auth's GenericEndpointContext this handler reads. */
export interface SignupHookContext {
    headers?: Headers | null
    path?: string
    params?: Record<string, unknown> | null
    body?: unknown
}

// Origins whose requests come from inside the browser extension.
const EXTENSION_ORIGIN =
    /^(chrome-extension|moz-extension|safari-web-extension|extension):\/\//

/**
 * How was this account created? From the endpoint better-auth was running:
 * `/sign-up/email`; `/callback/:id` (the OAuth redirect return, provider in
 * `params.id`); `/sign-in/social` (the native id-token flow, provider in the
 * body). Anything else is `unknown` and reported, so a new better-auth route
 * that creates users shows up instead of being miscounted.
 */
export function classifySignupMethod(
    context: SignupHookContext | null,
): RecordedSignupMethod {
    const path = context?.path
    if (path === '/sign-up/email') return 'email'
    if (path === '/callback/:id') {
        const provider = context?.params?.id
        if (isSignupMethod(provider)) return provider
    }
    if (path === '/sign-in/social') {
        const body = context?.body
        const provider =
            typeof body === 'object' && body !== null && 'provider' in body
                ? body.provider
                : undefined
        if (isSignupMethod(provider)) return provider
    }
    return 'unknown'
}

/** `extension` when the request's Origin is a browser-extension origin, else `web`. */
export function classifySignupSurface(
    context: SignupHookContext | null,
): SignupSurface {
    const origin = context?.headers?.get('origin')
    return origin && EXTENSION_ORIGIN.test(origin) ? 'extension' : 'web'
}

/**
 * The method of a sign-up the visitor explicitly chose on the sign-up page, as
 * seen at the START of a better-auth flow, or null when this request is not
 * such a start:
 *   - `/sign-up/email` is only ever called by the sign-up form, so every call
 *     is a start;
 *   - `/sign-in/social` is shared with /login, so it counts only when the
 *     sign-up page marked the visit first (signupIntent.ts).
 */
export function explicitSignupStartMethod(
    context: SignupHookContext | null,
): RecordedSignupMethod | null {
    const method = classifySignupMethod(context)
    if (method === 'unknown') return null
    if (context?.path === '/sign-up/email') return method
    if (context?.path === '/sign-in/social') {
        const intent = parseSignupIntent(context.headers?.get('cookie'))
        return intent === method ? method : null
    }
    return null
}

/**
 * Was `signup_started` already recorded by the START of the flow that created
 * this account (see explicitSignupStartMethod)? Email: always (the before hook
 * ran on this very request). OAuth: when the sign-up page's cookie names this
 * provider; the callback request carries it (SameSite=Lax survives the
 * top-level redirect back from the provider, like `cm_ft`).
 */
export function signupStartAlreadyRecorded(
    context: SignupHookContext | null,
    method: RecordedSignupMethod,
): boolean {
    if (context?.path === '/sign-up/email') return true
    if (method === 'unknown') return false
    return parseSignupIntent(context?.headers?.get('cookie')) === method
}

/**
 * better-auth `hooks.before` handler (wired in auth.ts): record the EXPLICIT
 * `signup_started` for a flow the visitor began on the sign-up page. Runs on
 * the server, at the start of the request, so a content blocker that eats the
 * browser's analytics cannot lose it. Never throws and never returns a
 * response: a failure here must not block the sign-up it is measuring.
 */
export async function handleSignupFlowStarting(
    context: SignupHookContext | null,
): Promise<void> {
    try {
        const method = explicitSignupStartMethod(context)
        if (!method) return
        await recordSignupStarted({
            headers: context?.headers ?? null,
            method,
            surface: classifySignupSurface(context),
            kind: 'explicit',
        })
    } catch (error) {
        console.error('[signup] before-hook signup_started failed', error)
        Sentry.captureException(error, {
            tags: { operation: 'signup_capture', step: 'before_hook' },
            extra: { path: context?.path ?? null },
        })
    }
}

export async function handleUserCreated(
    user: { id: string },
    context: SignupHookContext | null,
): Promise<SignupOutcome | null> {
    try {
        const method = classifySignupMethod(context)
        if (method === 'unknown') {
            Sentry.captureMessage(
                'user created through an unclassified better-auth path',
                {
                    level: 'warning',
                    tags: { operation: 'signup_capture', step: 'classify' },
                    extra: { userId: user.id, path: context?.path ?? null },
                },
            )
        }
        return await recordSignup({
            user,
            headers: context?.headers ?? null,
            method,
            surface: classifySignupSurface(context),
            startRecorded: signupStartAlreadyRecorded(context, method),
        })
    } catch (error) {
        // recordSignup never throws; this guards the classification above.
        // Either way better-auth must not see an exception: it would fail
        // the signup response for a user whose row is already committed.
        console.error('[signup] user.create.after handler failed', error)
        Sentry.captureException(error, {
            tags: { operation: 'signup_capture', step: 'hook' },
            extra: { userId: user.id },
        })
        return null
    }
}
