// src/lib/auth/signupCapture.ts
//
// What happens when an account is CREATED, regardless of how: persist where
// the visitor came from (`users.acquisition`) and tell PostHog
// (`signup_started` when nobody has yet, then `signup_completed`). Two callers,
// because there are two account-creation paths in this codebase:
//
//   1. better-auth's `databaseHooks.user.create.after` (auth.ts) — email
//      sign-up and the Google / Apple web flows;
//   2. `mintExtensionSession` (extensionOAuthSession.ts) — the extension's
//      own OAuth code exchange writes the User row with raw Prisma, which
//      bypasses better-auth's hooks entirely, so it calls this directly.
//
// `signup_started` is SERVER-side, so a content blocker cannot eat it, and it
// has two triggers that never both fire for one signup:
//
//   explicit — the visitor chose "Sign up" on /signup (email submit, or the
//              Google / Apple button there). Recorded at the START of the flow
//              by recordSignupStarted, called from better-auth's `hooks.before`
//              (signupHook.ts). `recordSignup` is told (`startRecorded`) and
//              adds nothing.
//   implicit — the account was created by a path whose start cannot be told
//              from a plain sign-in: Google / Apple on /login, the extension
//              and the native apps (one "Continue with Google" button signs in
//              OR creates). Recorded by `recordSignup` itself, right before
//              `signup_completed`, so every created account has exactly one
//              start. These always convert (started == completed): filter on
//              `start_kind` to tell the two populations apart.
//
// CONTRACT: this never throws and never blocks an account from being
// created. Every sub-step reports its own failure to Sentry (with the user id,
// which is not PII) and the function returns what actually happened, so the
// caller can see and test it. A signup that loses its analytics is a Sentry
// event; a signup that fails because analytics failed would be a worse bug.
//
// A PostHog step that outlives SIGNUP_ANALYTICS_TIMEOUT_MS is reported as
// `false` (the signup does not wait), but it keeps running and often lands
// (CARAMEL-1W). So a timed-out step is still observed, up to
// SIGNUP_ANALYTICS_OBSERVE_CAP_MS, and reports its real final fate to Sentry
// as ONE warning: "finished late", "finished late without success", the
// rejection, or "still pending after <cap> ms". Never a claim of loss alone.
import { Prisma } from '@/generated/prisma/client'
import {
    deriveFirstTouchSource,
    type FirstTouchRecord,
} from '@/lib/analytics/firstTouchRecord'
import {
    readFirstTouchFromHeaders,
    readPosthogDistinctId,
    type HeaderReader,
} from '@/lib/analytics/firstTouchServer'
import {
    buildFirstTouchProperties,
    buildUserPersonProperties,
    type IdentityUser,
} from '@/lib/analytics/identityProperties'
import {
    aliasServerDistinctId,
    captureServerEvent,
    getServerPosthogProjectToken,
} from '@/lib/analytics/posthogServer'
import type {
    SignupMethod,
    SignupSurface,
} from '@/lib/analytics/signupVocabulary'
import prisma from '@/lib/prisma'
import * as Sentry from '@sentry/nextjs'
import { randomUUID } from 'node:crypto'
import 'server-only'

/**
 * Longest an account creation will wait on PostHog. captureImmediate retries
 * on a flaky network; a signup must not sit behind that.
 */
export const SIGNUP_ANALYTICS_TIMEOUT_MS = 3000

/**
 * How long, counted from the step's start, a timed-out step is still observed
 * for its real outcome before it is reported as still pending.
 */
export const SIGNUP_ANALYTICS_OBSERVE_CAP_MS = 30_000

/** What the hook could determine about HOW the account was created. */
export type RecordedSignupMethod = SignupMethod | 'unknown'

/** The JSON stored in `users.acquisition`. */
// A type alias, not an interface: Prisma's Json input type needs an implicit
// index signature, which only aliases have.
export type UserAcquisition = Partial<FirstTouchRecord> & {
    /** utm_source / ref / ad-click platform / referrer host / 'direct' / 'unknown'. */
    source: string
    signup_surface: SignupSurface
    signup_method: RecordedSignupMethod
}

export interface SignupOutcome {
    /**
     * THIS call wrote `users.acquisition`. false = it was already set (write-once:
     * the first record wins, not an error) or the update failed (in Sentry).
     */
    acquisitionSaved: boolean
    /** PostHog accepted `signup_completed`. */
    eventCaptured: boolean
    /**
     * PostHog accepted the IMPLICIT `signup_started` this call recorded. Absent
     * when the start was already recorded at the start of the flow (explicit),
     * so there was nothing to send here.
     */
    startCaptured?: boolean
    /** Pre-signup visits were linked to the account (false = nothing to link or it failed). */
    aliased: boolean
}

/**
 * The acquisition JSON for one signup. `source: 'unknown'` means NO first-touch
 * cookie reached the server (cookie blocked/cleared, or an extension signup
 * that never visited the site); `'direct'` means a cookie arrived but carried
 * no campaign, click id or external referrer.
 */
export function buildAcquisition(args: {
    firstTouch: FirstTouchRecord | null
    method: RecordedSignupMethod
    surface: SignupSurface
}): UserAcquisition {
    const { firstTouch, method, surface } = args
    if (!firstTouch) {
        return {
            source: 'unknown',
            signup_surface: surface,
            signup_method: method,
        }
    }
    return {
        ...firstTouch,
        source: deriveFirstTouchSource(firstTouch) ?? 'direct',
        signup_surface: surface,
        signup_method: method,
    }
}

type Timed<T> = { timedOut: false; value: T } | { timedOut: true }

/** Resolve with the promise's value, or `timedOut` after `ms`. Never rejects on its own. */
async function withTimeout<T>(
    promise: Promise<T>,
    ms: number,
): Promise<Timed<T>> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<{ timedOut: true }>(resolve => {
        timer = setTimeout(() => resolve({ timedOut: true }), ms)
    })
    try {
        return await Promise.race([
            promise.then(value => ({ timedOut: false as const, value })),
            timeout,
        ])
    } finally {
        clearTimeout(timer)
    }
}

/**
 * Report the real final outcome of a step that already timed out: exactly one
 * Sentry warning, sent once its fate is known or the observe cap is reached.
 * Rejects only if Sentry itself throws.
 */
async function reportLateOutcome(
    step: string,
    userId: string,
    pending: Promise<boolean>,
    startedAt: number,
): Promise<void> {
    const tags = { operation: 'signup_capture', step }
    const extra = () => ({
        userId,
        timeoutMs: SIGNUP_ANALYTICS_TIMEOUT_MS,
        elapsedMs: Date.now() - startedAt,
    })
    try {
        const late = await withTimeout(
            pending,
            SIGNUP_ANALYTICS_OBSERVE_CAP_MS - SIGNUP_ANALYTICS_TIMEOUT_MS,
        )
        if (late.timedOut) {
            Sentry.captureMessage(
                `signup analytics step "${step}" still pending after ${SIGNUP_ANALYTICS_OBSERVE_CAP_MS} ms`,
                { level: 'warning', tags, extra: extra() },
            )
        } else if (late.value) {
            Sentry.captureMessage(
                `signup analytics step "${step}" finished late`,
                { level: 'warning', tags, extra: extra() },
            )
        } else {
            Sentry.captureMessage(
                `signup analytics step "${step}" finished late without success`,
                { level: 'warning', tags, extra: extra() },
            )
        }
    } catch (error) {
        Sentry.captureException(error, {
            level: 'warning',
            tags,
            extra: extra(),
        })
    }
}

/**
 * Run one analytics step under the shared timeout. On a timeout the caller gets
 * `false` at once, while the step keeps being observed for its real outcome
 * (see reportLateOutcome).
 */
async function boundedStep(
    step: string,
    userId: string,
    run: () => Promise<boolean>,
): Promise<boolean> {
    const startedAt = Date.now()
    const pending = run()
    const result = await withTimeout(pending, SIGNUP_ANALYTICS_TIMEOUT_MS)
    if (result.timedOut) {
        // Deliberately not awaited (signup must not wait). The observer ends in
        // a Sentry event; the catch is only for Sentry itself throwing.
        reportLateOutcome(step, userId, pending, startedAt).catch(error => {
            console.error(
                `[signup] reporting the late outcome of "${step}" failed`,
                error,
            )
        })
        return false
    }
    return result.value
}

/** How a `signup_started` came to be recorded (see the header). */
export type SignupStartKind = 'explicit' | 'implicit'

/**
 * The properties `signup_started` and `signup_completed` share, built once so
 * the two ends of the funnel cannot drift: method, signup_surface, source,
 * install_id (extension only) and the visitor's `first_*` first-touch
 * properties. `app_id`, `app_version`, `environment` and `platform` are
 * stamped by captureServerEvent on both.
 */
export function buildSignupEventProperties(args: {
    method: RecordedSignupMethod
    surface: SignupSurface
    firstTouch: FirstTouchRecord | null
    installId?: string | null
}): Record<string, unknown> {
    const { method, surface, firstTouch, installId } = args
    return {
        method,
        signup_surface: surface,
        source: buildAcquisition({ firstTouch, method, surface }).source,
        ...(installId ? { install_id: installId } : {}),
        ...buildFirstTouchProperties(firstTouch),
    }
}

/**
 * Record `signup_started`. Never throws; resolves `true` when PostHog accepted
 * it (false = capture disabled, failed (already in Sentry) or timed out).
 *
 * `explicit` (called from better-auth's `hooks.before`, no account yet): the
 * event goes under the browser's own PostHog id from the persistence cookie,
 * so the visit and the later account join the same person once
 * `signup_completed` aliases them. A visitor whose browser never loaded
 * PostHog has no id to join: the event is still sent (it is a funnel COUNT),
 * under a throwaway id with `$process_person_profile: false` so it does not
 * mint a person per click.
 *
 * `implicit` (called by recordSignup, the account exists): captured under the
 * account's own id, exactly like `signup_completed`.
 */
export async function recordSignupStarted(args: {
    headers: HeaderReader | null
    method: RecordedSignupMethod
    surface: SignupSurface
    kind: SignupStartKind
    /** Required for `implicit`: the new account's id. */
    userId?: string
    firstTouch?: FirstTouchRecord | null
    installId?: string | null
}): Promise<boolean> {
    const { headers, method, surface, kind, userId, installId } = args
    try {
        // `null` is a caller's resolved "no record": do not read the cookie again.
        const firstTouch =
            args.firstTouch !== undefined
                ? args.firstTouch
                : readFirstTouchFromHeaders(headers)
        const properties = {
            ...buildSignupEventProperties({
                method,
                surface,
                firstTouch,
                installId,
            }),
            start_kind: kind,
        }
        if (userId) {
            return await captureServerEvent({
                event: 'signup_started',
                distinctId: userId,
                properties,
            })
        }
        const token = getServerPosthogProjectToken()
        const browserDistinctId = token
            ? readPosthogDistinctId(headers, token)
            : null
        return await boundedStep('capture_started', 'pre-signup', () =>
            captureServerEvent({
                event: 'signup_started',
                distinctId: browserDistinctId ?? `signup-start:${randomUUID()}`,
                properties: browserDistinctId
                    ? properties
                    : { ...properties, $process_person_profile: false },
            }),
        )
    } catch (error) {
        console.error('[signup] recordSignupStarted failed', error)
        Sentry.captureException(error, {
            tags: {
                operation: 'signup_capture',
                step: 'record_signup_started',
            },
        })
        return false
    }
}

export async function recordSignup(args: {
    /**
     * The new account. Beyond the id, the extension surface reads email / name /
     * createdAt to identify the person (see `$set` below).
     */
    user: IdentityUser
    /** The request's headers when there is a request (null for the extension mint). */
    headers: HeaderReader | null
    method: RecordedSignupMethod
    surface: SignupSurface
    /**
     * A first-touch record the caller already has, used INSTEAD of the request's
     * `cm_ft` cookie. The extension mint has no cookie (its fetch carries none),
     * so the extension hands over the record it read on its own /welcome page.
     * Absent = read the cookie from `headers`.
     */
    firstTouch?: FirstTouchRecord | null
    /** The extension install id (joins to `extension_installed`'s event uuid). */
    installId?: string | null
    /**
     * `signup_started` was already recorded at the START of this flow (the
     * visitor chose "Sign up" on /signup, signupHook.ts). Absent/false = this
     * call records the implicit one, so no created account is ever without a
     * start and none has two.
     */
    startRecorded?: boolean
}): Promise<SignupOutcome> {
    const { user, headers, method, surface, installId, startRecorded } = args
    const outcome: SignupOutcome = {
        acquisitionSaved: false,
        eventCaptured: false,
        aliased: false,
    }

    try {
        // Invalid cookie => null + a Sentry warning inside the reader.
        const firstTouch = args.firstTouch ?? readFirstTouchFromHeaders(headers)
        const acquisition = buildAcquisition({ firstTouch, method, surface })
        const firstTouchProperties = buildFirstTouchProperties(firstTouch)
        const eventProperties = buildSignupEventProperties({
            method,
            surface,
            firstTouch,
            installId,
        })
        // The browser identifies a WEB signup itself (email, name) as soon as
        // the session exists. An extension signup never loads the site's
        // analytics, so without this its person stays anonymous (74 of 82 had
        // no email). The same builder the browser uses, so the properties and
        // their names are identical; web is left alone so the two sides never
        // race to set the same person.
        const identity =
            surface === 'extension' ? buildUserPersonProperties(user) : null

        try {
            // WRITE-ONCE: only a row whose acquisition is still database NULL
            // is touched (Prisma.DbNull = SQL NULL, not a JSON null), so a
            // second call can never overwrite the first record. count 0 means
            // it was already set: reported as such, not as an error.
            const { count } = await prisma.user.updateMany({
                where: { id: user.id, acquisition: { equals: Prisma.DbNull } },
                data: { acquisition },
            })
            outcome.acquisitionSaved = count === 1
            if (count === 0) {
                Sentry.addBreadcrumb({
                    category: 'analytics',
                    level: 'info',
                    message:
                        'users.acquisition already set; kept the first record',
                    data: { userId: user.id },
                })
            }
        } catch (error) {
            console.error('[signup] saving users.acquisition failed', error)
            Sentry.captureException(error, {
                tags: { operation: 'signup_capture', step: 'save_acquisition' },
                extra: { userId: user.id },
            })
        }

        // ONE bounded step for the pair: the implicit start goes first (so the
        // funnel order holds on the timestamps), and a slow PostHog costs the
        // signup at most SIGNUP_ANALYTICS_TIMEOUT_MS in total, not twice.
        outcome.eventCaptured = await boundedStep(
            'capture',
            user.id,
            async () => {
                if (!startRecorded) {
                    outcome.startCaptured = await recordSignupStarted({
                        headers,
                        method,
                        surface,
                        kind: 'implicit',
                        userId: user.id,
                        firstTouch,
                        installId,
                    })
                }
                return captureServerEvent({
                    event: 'signup_completed',
                    distinctId: user.id,
                    properties: {
                        ...eventProperties,
                        ...(identity ? { $set: identity } : {}),
                        // Person-level, write-once: the acquisition story the
                        // browser also sets at identify, so a user whose browser
                        // analytics never arrived still has it.
                        $set_once: {
                            ...firstTouchProperties,
                            acquisition_source: acquisition.source,
                            signup_surface: surface,
                            signup_method: method,
                            ...(installId ? { install_id: installId } : {}),
                        },
                    },
                })
            },
        )
        if (!outcome.eventCaptured) {
            // false = disabled dataset OR a failure (already in Sentry). The
            // breadcrumb makes the disabled case visible next to any later error.
            Sentry.addBreadcrumb({
                category: 'analytics',
                level: 'warning',
                message: 'signup_completed was not captured',
                data: { userId: user.id },
            })
        }

        const token = getServerPosthogProjectToken()
        const anonymousDistinctId = token
            ? readPosthogDistinctId(headers, token)
            : null
        if (anonymousDistinctId && anonymousDistinctId !== user.id) {
            outcome.aliased = await boundedStep('alias', user.id, () =>
                aliasServerDistinctId({
                    anonymousDistinctId,
                    userId: user.id,
                }),
            )
        }
    } catch (error) {
        // Belt for the synchronous parts above (cookie parsing, property
        // building): they are not expected to throw, but "never fails signup"
        // is the contract, so an unexpected throw is reported, not propagated.
        console.error('[signup] recordSignup failed', error)
        Sentry.captureException(error, {
            tags: { operation: 'signup_capture', step: 'record_signup' },
            extra: { userId: user.id },
        })
    }

    return outcome
}
