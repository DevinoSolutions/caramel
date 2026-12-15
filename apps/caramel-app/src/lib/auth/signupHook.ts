// src/lib/auth/signupHook.ts
//
// The better-auth signup hooks (wired in auth.ts through `signupAuthHooks` /
// `signupDatabaseHooks` at the bottom of this file):
//   - `databaseHooks.user.create.after`: classify HOW the account was created
//     and hand it to recordSignup (which also records the account's
//     `signup_started`, see signupCapture.ts);
//   - `hooks.before`: send the EXPLICIT `signup_started` for a flow the visitor
//     began on /signup, off the request path.
// tests/unit/signup-started-auth-router.test.ts drives both through a REAL
// better-auth instance (in-memory database) so the context shape assumed below
// is checked against the pinned version, not just read from its source.
//
// HOW THE HOOK GETS THE REQUEST (read in better-auth 1.6.23, re-checked on the
// pinned 1.7.18 by signup-started-auth-router.test.ts,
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
import {
    GA_SIGN_UP_COOKIE_NAME,
    GA_SIGN_UP_MAX_AGE_SECONDS,
} from '@/lib/analytics/gaSignUp'
import {
    parseSignupIntent,
    SIGNUP_INTENT_COOKIE_NAME,
} from '@/lib/analytics/signupIntent'
import {
    isSignupMethod,
    type SignupMethod,
    type SignupSurface,
} from '@/lib/analytics/signupVocabulary'
import type { RecordedSignupMethod } from '@/lib/auth/signupCapture'
import {
    recordSignup,
    recordSignupStarted,
    type SignupOutcome,
    type SignupStartKind,
} from '@/lib/auth/signupCapture'
import {
    signupIntentConsumed,
    signupStartUuid,
} from '@/lib/auth/signupStartLedger'
import * as Sentry from '@sentry/nextjs'
import { createAuthMiddleware } from 'better-auth/api'
import 'server-only'

/** The slice of better-auth's GenericEndpointContext this handler reads. */
export interface SignupHookContext {
    headers?: Headers | null
    path?: string
    params?: Record<string, unknown> | null
    body?: unknown
    /**
     * better-auth's per-request auth context. dispatchAuthEndpoint builds a
     * fresh one for every endpoint call and hands the SAME object to the
     * endpoint (where `user.create.after` reads it through
     * getCurrentAuthContext) and to `hooks.after`, so it identifies "this
     * request" across the two hooks (see accountCreatedOnRequest).
     */
    context?: object | null
}

/**
 * The web sign-up method of the account created on a request, keyed by that
 * request's auth context (SignupHookContext.context). Written by
 * handleUserCreated, read and removed by handleSignupFlowFinished on the same
 * request; a WeakMap, so a request that never reaches the after-hook leaks
 * nothing. Only a request that CREATED a user gets an entry: a sign-in to an
 * existing account, or an email sign-up for an address that already has an
 * account, never does.
 */
const accountCreatedOnRequest = new WeakMap<object, SignupMethod>()

/**
 * Remember that this request created a WEB account with `method`, so the
 * response tells the browser to send GA4 `sign_up` once (gaSignUp.ts). An
 * extension sign-up is left out: its browser session is not the website's GA
 * session. `unknown` methods are left out: GA gets email | google | apple only.
 */
function markAccountCreatedOnRequest(
    context: SignupHookContext | null,
    method: RecordedSignupMethod,
): void {
    const requestContext = context?.context
    if (!requestContext || typeof requestContext !== 'object') return
    if (!isSignupMethod(method)) return
    if (classifySignupSurface(context) !== 'web') return
    accountCreatedOnRequest.set(requestContext, method)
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

/** What the START of a better-auth request says about a sign-up the visitor chose. */
export interface ExplicitSignupStart {
    method: RecordedSignupMethod
    uuid: string
    /** Social only: the sign-up page's per-click id (consumed by the account it creates). */
    intentId?: string
}

function bodyEmail(context: SignupHookContext | null): string | null {
    const body = context?.body
    return typeof body === 'object' &&
        body !== null &&
        'email' in body &&
        typeof body.email === 'string' &&
        body.email.includes('@')
        ? body.email
        : null
}

/**
 * The sign-up the visitor explicitly chose, as seen at the START of a
 * better-auth flow, or null when this request is not such a start:
 *   - `/sign-up/email` is only ever called by the sign-up form, so every call
 *     is a start (identified by the address, which the account-creation hook
 *     of the same request also knows);
 *   - `/sign-in/social` is shared with /login, so it counts only when the
 *     sign-up page's intent cookie names this provider AND that intent was not
 *     already consumed by an account (signupIntent.ts, signupStartLedger.ts).
 */
export function explicitSignupStart(
    context: SignupHookContext | null,
): ExplicitSignupStart | null {
    const method = classifySignupMethod(context)
    if (method === 'unknown') return null
    if (context?.path === '/sign-up/email') {
        const email = bodyEmail(context)
        return email ? { method, uuid: signupStartUuid({ email }) } : null
    }
    if (context?.path === '/sign-in/social') {
        const intent = parseSignupIntent(context.headers?.get('cookie'))
        if (intent?.method !== method || signupIntentConsumed(intent.id)) {
            return null
        }
        return {
            method,
            uuid: signupStartUuid({ intentId: intent.id }),
            intentId: intent.id,
        }
    }
    return null
}

/**
 * Which `signup_started` belongs to the account being created on this request.
 * The identity is derived from the request, never from "was one already sent?":
 *   - `/sign-up/email`: the address (same uuid as the before-hook's start);
 *   - the OAuth callback with an unconsumed sign-up-page intent for this
 *     provider: that intent's start;
 *   - anything else: an implicit start identified by the new account.
 */
export function signupStartForCreatedUser(
    context: SignupHookContext | null,
    method: RecordedSignupMethod,
    user: { id: string; email?: string | null },
): { uuid: string; kind: SignupStartKind; intentId?: string } {
    if (context?.path === '/sign-up/email' && user.email) {
        return {
            uuid: signupStartUuid({ email: user.email }),
            kind: 'explicit',
        }
    }
    const intent = parseSignupIntent(context?.headers?.get('cookie'))
    if (
        method !== 'unknown' &&
        method !== 'email' &&
        intent?.method === method &&
        !signupIntentConsumed(intent.id)
    ) {
        return {
            uuid: signupStartUuid({ intentId: intent.id }),
            kind: 'explicit',
            intentId: intent.id,
        }
    }
    return { uuid: signupStartUuid({ userId: user.id }), kind: 'implicit' }
}

/**
 * better-auth `hooks.before` handler (wired in auth.ts): send the EXPLICIT
 * `signup_started` for a flow the visitor began on the sign-up page. Runs on
 * the server, at the start of the request, so a content blocker that eats the
 * browser's analytics cannot lose it.
 *
 * It does NOT make the request wait for PostHog: the capture is started and
 * observed (its failure goes to Sentry from recordSignupStarted), never
 * awaited, so a slow or down PostHog costs the sign-in nothing. If that send
 * fails, account creation sends the same start (same uuid): see
 * signupCapture.ts. Never throws and never returns a response.
 */
export function handleSignupFlowStarting(
    context: SignupHookContext | null,
): void {
    try {
        const start = explicitSignupStart(context)
        if (!start) return
        void recordSignupStarted({
            headers: context?.headers ?? null,
            method: start.method,
            surface: classifySignupSurface(context),
            kind: 'explicit',
            uuid: start.uuid,
            // The moment of the click / request, strictly before any
            // `signup_completed` the same flow later produces.
            timestamp: new Date(),
        }).catch(error => {
            // recordSignupStarted never rejects; this only guards that promise.
            console.error('[signup] before-hook signup_started failed', error)
            Sentry.captureException(error, {
                tags: { operation: 'signup_capture', step: 'before_hook' },
            })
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
    user: { id: string; email?: string | null },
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
        markAccountCreatedOnRequest(context, method)
        return await recordSignup({
            user,
            headers: context?.headers ?? null,
            method,
            surface: classifySignupSurface(context),
            start: signupStartForCreatedUser(context, method, user),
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

/** The slice of better-auth's after-hook context handleSignupFlowFinished uses. */
export interface SignupFinishedContext extends SignupHookContext {
    setCookie?: (
        name: string,
        value: string,
        options?: {
            path?: string
            maxAge?: number
            sameSite?: 'lax' | 'Lax'
            secure?: boolean
            httpOnly?: boolean
        },
    ) => void
    context?: { baseURL?: string } | null
}

/**
 * better-auth `hooks.after` handler, on the response of every auth request:
 *
 * 1. once an account has CONSUMED the sign-up intent in this request
 *    (recordSignup does that before the response), expire the
 *    `cm_signup_intent` cookie on that very response. The cookie then cannot
 *    be replayed by the browser, so a process restart (which empties the
 *    in-memory ledger) cannot make a spent intent valid again and hand a later
 *    account the first one's start. A request that did not create an account
 *    with this intent (Apple's cross-site POST that only redirects to the GET
 *    callback, a sign-in, a failed callback) leaves the cookie alone.
 * 2. when this request CREATED a web account (handleUserCreated marked it),
 *    set the one-shot `cm_ga_signup=<method>` cookie: the next page with GA
 *    sends GA4 `sign_up` once and clears it (gaSignUp.ts). Not httpOnly: the
 *    browser reads it. It carries the method only.
 *
 * Never throws.
 */
export function handleSignupFlowFinished(
    context: SignupFinishedContext | null,
): void {
    const secure = context?.context?.baseURL?.startsWith('https:') ?? false
    try {
        const intent = parseSignupIntent(context?.headers?.get('cookie'))
        if (intent && signupIntentConsumed(intent.id)) {
            context?.setCookie?.(SIGNUP_INTENT_COOKIE_NAME, '', {
                path: '/',
                maxAge: 0,
                sameSite: 'lax',
                secure,
            })
        }
    } catch (error) {
        console.error('[signup] expiring the intent cookie failed', error)
        Sentry.captureException(error, {
            tags: { operation: 'signup_capture', step: 'after_hook' },
        })
    }
    try {
        const requestContext = context?.context
        const createdMethod = requestContext
            ? accountCreatedOnRequest.get(requestContext)
            : undefined
        if (requestContext && createdMethod) {
            accountCreatedOnRequest.delete(requestContext)
            context?.setCookie?.(GA_SIGN_UP_COOKIE_NAME, createdMethod, {
                path: '/',
                maxAge: GA_SIGN_UP_MAX_AGE_SECONDS,
                sameSite: 'lax',
                secure,
                httpOnly: false,
            })
        }
    } catch (error) {
        console.error('[signup] setting the GA sign-up cookie failed', error)
        Sentry.captureException(error, {
            tags: { operation: 'signup_capture', step: 'ga_sign_up_cookie' },
        })
    }
}

/**
 * The better-auth wiring, defined once here so auth.ts and the router-level
 * test (tests/unit/signup-started-auth-router.test.ts) use the very same
 * objects: `hooks.before` sends the explicit start, `databaseHooks.user.create
 * .after` records the signup (and the start that was not yet sent).
 */
export const signupAuthHooks = {
    before: createAuthMiddleware(async ctx => {
        handleSignupFlowStarting(ctx)
    }),
    after: createAuthMiddleware(async ctx => {
        handleSignupFlowFinished(ctx)
    }),
}

export const signupDatabaseHooks = {
    user: {
        create: {
            after: async (
                user: { id: string; email?: string | null },
                context: SignupHookContext | null,
            ) => {
                await handleUserCreated(user, context)
            },
        },
    },
}
