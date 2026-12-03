import { deterministicUuidV5 } from '@/lib/analytics/eventUuid'
import {
    FIRST_TOUCH_COOKIE_NAME,
    serializeFirstTouchCookieValue,
    type FirstTouchRecord,
} from '@/lib/analytics/firstTouchRecord'
import { SIGNUP_INTENT_COOKIE_NAME } from '@/lib/analytics/signupIntent'
import { recordSignup, recordSignupStarted } from '@/lib/auth/signupCapture'
import {
    explicitSignupStart,
    handleSignupFlowFinished,
    handleSignupFlowStarting,
    handleUserCreated,
    signupStartForCreatedUser,
} from '@/lib/auth/signupHook'
import {
    resetSignupStartLedger,
    signupStartUuid,
} from '@/lib/auth/signupStartLedger'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// `signup_started` is recorded SERVER-side, once per created account, under a
// deterministic uuid (signupStartLedger.ts):
//   explicit  at the start of a flow the visitor began on /signup
//             (better-auth hooks.before -> handleSignupFlowStarting), and
//   implicit  by recordSignup when the account was created by a path whose
//             start cannot be told from a sign-in (/login social, extension,
//             native apps).
// Collaborators are TEST DOUBLES (…Mock): Prisma, the posthog-node wrapper and
// Sentry. Nothing here talks to a database or to PostHog.

const { prismaMock } = vi.hoisted(() => ({
    prismaMock: { user: { updateMany: vi.fn() } },
}))
vi.mock('@/lib/prisma', () => ({ default: prismaMock }))

const { posthogServerMock } = vi.hoisted(() => ({
    posthogServerMock: {
        captureServerEvent: vi.fn(),
        aliasServerDistinctId: vi.fn(),
        getServerPosthogProjectToken: vi.fn(),
    },
}))
vi.mock('@/lib/analytics/posthogServer', () => posthogServerMock)

const { authSecretMock } = vi.hoisted(() => ({
    authSecretMock: vi.fn(),
}))
vi.mock('@/lib/authSecret', () => ({ authSecret: authSecretMock }))

const { sentryMock } = vi.hoisted(() => ({
    sentryMock: {
        captureException: vi.fn(),
        captureMessage: vi.fn(),
        addBreadcrumb: vi.fn(),
    },
}))
vi.mock('@sentry/nextjs', () => sentryMock)

const TOKEN = 'phc_test_token'
const USER = { id: 'user_1', email: 'shopper@example.com' }
const INTENT_A = '3f2b8c1e-5a47-4d6b-9e10-7c2d4a8b9f01'
const INTENT_B = '9d1c7a52-0b3e-4f68-8a41-52c6e0d7b3aa'
const intentCookie = (method: string, id: string) => `${method}.${id}`
const firstTouch: FirstTouchRecord = {
    utm_source: 'reddit',
    gclid: 'g1',
    landing_path: '/',
    captured_at: '2026-10-01T12:00:00.000Z',
}

function headersWith(
    parts: {
        firstTouch?: FirstTouchRecord
        phDistinctId?: string
        intent?: string
    } = {},
    extra: Record<string, string> = {},
): Headers {
    const cookies: string[] = []
    if (parts.firstTouch) {
        cookies.push(
            `${FIRST_TOUCH_COOKIE_NAME}=${serializeFirstTouchCookieValue(parts.firstTouch)}`,
        )
    }
    if (parts.phDistinctId) {
        cookies.push(
            `ph_${TOKEN}_posthog=${encodeURIComponent(JSON.stringify({ distinct_id: parts.phDistinctId }))}`,
        )
    }
    if (parts.intent) {
        cookies.push(`${SIGNUP_INTENT_COOKIE_NAME}=${parts.intent}`)
    }
    const headers = new Headers(extra)
    if (cookies.length) headers.set('cookie', cookies.join('; '))
    return headers
}

function events(name: string) {
    return posthogServerMock.captureServerEvent.mock.calls
        .map(call => call[0])
        .filter(call => call.event === name)
}

beforeEach(() => {
    authSecretMock.mockReset().mockReturnValue('test-auth-secret-0123456789')
    resetSignupStartLedger()
    prismaMock.user.updateMany.mockReset().mockResolvedValue({ count: 1 })
    posthogServerMock.captureServerEvent.mockReset().mockResolvedValue(true)
    posthogServerMock.aliasServerDistinctId.mockReset().mockResolvedValue(true)
    posthogServerMock.getServerPosthogProjectToken
        .mockReset()
        .mockReturnValue(TOKEN)
    for (const fn of Object.values(sentryMock)) fn.mockReset()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('recordSignupStarted (the event itself)', () => {
    it('explicit: under the browser PostHog id, with the signup_completed property shape plus start_kind, and the start uuid', async () => {
        const uuid = signupStartUuid({ intentId: INTENT_A })
        const captured = await recordSignupStarted({
            headers: headersWith({ firstTouch, phDistinctId: 'anon-9' }),
            method: 'google',
            surface: 'web',
            kind: 'explicit',
            uuid,
        })

        expect(captured).toBe(true)
        expect(events('signup_started')).toEqual([
            {
                event: 'signup_started',
                distinctId: 'anon-9',
                uuid,
                properties: {
                    method: 'google',
                    signup_surface: 'web',
                    source: 'reddit',
                    start_kind: 'explicit',
                    first_utm_source: 'reddit',
                    first_gclid: 'g1',
                    first_landing_path: '/',
                },
            },
        ])
    })

    it('explicit with no PostHog cookie is still sent, under a throwaway id derived from the uuid (so both sends share it) that mints no person', async () => {
        const uuid = signupStartUuid({ email: 'a@b.co' })
        await recordSignupStarted({
            headers: headersWith({ firstTouch }),
            method: 'email',
            surface: 'web',
            kind: 'explicit',
            uuid,
        })
        const [event] = events('signup_started')
        expect(event.distinctId).toBe(`signup-start:${uuid}`)
        expect(event.properties).toMatchObject({
            method: 'email',
            $process_person_profile: false,
        })
    })

    it('implicit: under the account id with the explicit first touch and install id', async () => {
        await recordSignupStarted({
            headers: null,
            method: 'google',
            surface: 'extension',
            kind: 'implicit',
            uuid: signupStartUuid({ userId: 'user_1' }),
            userId: 'user_1',
            firstTouch,
            installId: '3f2b8c1e-5a47-4d6b-9e10-7c2d4a8b9f01',
        })
        const [event] = events('signup_started')
        expect(event.distinctId).toBe('user_1')
        expect(event.properties).toMatchObject({
            signup_surface: 'extension',
            source: 'reddit',
            start_kind: 'implicit',
            install_id: '3f2b8c1e-5a47-4d6b-9e10-7c2d4a8b9f01',
        })
        expect(event.properties).not.toHaveProperty('$process_person_profile')
    })

    it('asking twice for the same start sends it once (the ledger), and a start that FAILED is sent again', async () => {
        const args = {
            headers: headersWith({ phDistinctId: 'a' }),
            method: 'google',
            surface: 'web',
            kind: 'explicit',
            uuid: signupStartUuid({ intentId: INTENT_A }),
        } as const
        await expect(recordSignupStarted(args)).resolves.toBe(true)
        await expect(recordSignupStarted(args)).resolves.toBe(true)
        expect(events('signup_started')).toHaveLength(1)

        resetSignupStartLedger()
        posthogServerMock.captureServerEvent
            .mockReset()
            .mockResolvedValue(false)
        await expect(recordSignupStarted(args)).resolves.toBe(false)
        posthogServerMock.captureServerEvent.mockResolvedValue(true)
        await expect(recordSignupStarted(args)).resolves.toBe(true)
        expect(events('signup_started')).toHaveLength(2)
    })

    it('a start still in flight is waited for, not sent a second time', async () => {
        let resolve!: (v: boolean) => void
        posthogServerMock.captureServerEvent.mockReturnValueOnce(
            new Promise<boolean>(r => (resolve = r)),
        )
        const args = {
            headers: headersWith({ phDistinctId: 'a' }),
            method: 'email',
            surface: 'web',
            kind: 'explicit',
            uuid: signupStartUuid({ email: 'a@b.co' }),
        } as const
        const first = recordSignupStarted(args)
        const second = recordSignupStarted(args)
        resolve(true)
        await expect(Promise.all([first, second])).resolves.toEqual([
            true,
            true,
        ])
        expect(events('signup_started')).toHaveLength(1)
    })

    it('never throws: an unexpected failure is reported and returns false', async () => {
        const boom = new Error('unexpected')
        posthogServerMock.captureServerEvent.mockImplementation(() => {
            throw boom
        })
        await expect(
            recordSignupStarted({
                headers: null,
                method: 'email',
                surface: 'web',
                kind: 'implicit',
                uuid: signupStartUuid({ userId: 'user_1' }),
                userId: 'user_1',
            }),
        ).resolves.toBe(false)
        expect(sentryMock.captureException).toHaveBeenCalledWith(
            boom,
            expect.objectContaining({
                tags: expect.objectContaining({
                    step: 'record_signup_started',
                }),
            }),
        )
    })
})

describe('signupStartUuid', () => {
    it('is stable per identity, different across identities, and never contains the address', () => {
        expect(signupStartUuid({ email: ' A@B.co ' })).toBe(
            signupStartUuid({ email: 'a@b.co' }),
        )
        expect(signupStartUuid({ intentId: INTENT_A })).not.toBe(
            signupStartUuid({ intentId: INTENT_B }),
        )
        expect(signupStartUuid({ userId: 'x' })).not.toBe(
            signupStartUuid({ email: 'x' }),
        )
        expect(signupStartUuid({ email: 'a@b.co' })).not.toContain('a@b')
        expect(signupStartUuid({ userId: 'user_1' })).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        )
    })

    describe('R1: the email start id is a KEYED hash, not reversible from analytics', () => {
        // What the pre-fix code produced: SHA-1 v5 of `email:<address>` under a
        // namespace that is public in this repository.
        const LEGACY_NAMESPACE = '2c9a4e71b5d84f1c8a36d0e7f19b5a42'
        const legacy = (email: string) =>
            deterministicUuidV5(LEGACY_NAMESPACE, `email:${email}`)

        it('the same address gives the same id (so both sends and retries collapse)', () => {
            expect(signupStartUuid({ email: 'Shopper@Example.com ' })).toBe(
                signupStartUuid({ email: 'shopper@example.com' }),
            )
        })

        it('the id changes with the key (a different secret cannot be tested against)', () => {
            const a = signupStartUuid({ email: 'shopper@example.com' })
            authSecretMock.mockReturnValue('a-completely-different-secret-9876')
            expect(signupStartUuid({ email: 'shopper@example.com' })).not.toBe(
                a,
            )
        })

        it('is never the raw v5-of-email value', () => {
            for (const email of ['shopper@example.com', 'a@b.co']) {
                expect(signupStartUuid({ email })).not.toBe(legacy(email))
            }
        })

        it('with NO auth secret at runtime it falls back to a random per-process key: still unkeyed-hash-free and stable within the process', () => {
            authSecretMock.mockImplementation(() => {
                throw new Error('No auth secret')
            })
            const id = signupStartUuid({ email: 'shopper@example.com' })
            expect(id).not.toBe(legacy('shopper@example.com'))
            expect(id).toBe(signupStartUuid({ email: 'shopper@example.com' }))
            authSecretMock.mockReturnValue('test-auth-secret-0123456789')
            expect(id).not.toBe(
                signupStartUuid({ email: 'shopper@example.com' }),
            )
        })

        it('nothing sent to PostHog for an email start contains the raw v5-of-email value', async () => {
            const request = {
                path: '/sign-up/email',
                body: { email: 'shopper@example.com' },
                headers: headersWith({}), // no PostHog cookie: throwaway id too
            }
            handleSignupFlowStarting(request)
            await handleUserCreated(USER, request)
            const sent = JSON.stringify(
                posthogServerMock.captureServerEvent.mock.calls,
            )
            expect(sent).not.toContain(legacy('shopper@example.com'))
            expect(sent).not.toContain('shopper@example.com')
            expect(sent).toContain('signup-start:')
        })
    })
})

describe('recordSignup: the account always gets its start', () => {
    it('no start info (extension mint, native apps): one implicit start under the account id, same method/surface/source as signup_completed', async () => {
        const outcome = await recordSignup({
            user: USER,
            headers: null,
            method: 'google',
            surface: 'extension',
            firstTouch,
        })

        expect(outcome).toMatchObject({ eventCaptured: true })
        await expect(outcome.startSettled).resolves.toBe(true)
        const [started] = events('signup_started')
        const [completed] = events('signup_completed')
        expect(events('signup_started')).toHaveLength(1)
        expect(started.distinctId).toBe(completed.distinctId)
        for (const key of ['method', 'signup_surface', 'source']) {
            expect(started.properties[key]).toBe(completed.properties[key])
        }
        expect(started.properties.start_kind).toBe('implicit')
        expect(started.uuid).toBe(signupStartUuid({ userId: 'user_1' }))
    })

    it('a start that already reached PostHog from this process is not sent again', async () => {
        const uuid = signupStartUuid({ intentId: INTENT_A })
        await recordSignupStarted({
            headers: headersWith({ phDistinctId: 'a' }),
            method: 'google',
            surface: 'web',
            kind: 'explicit',
            uuid,
        })
        const outcome = await recordSignup({
            user: USER,
            headers: headersWith({ phDistinctId: 'a' }),
            method: 'google',
            surface: 'web',
            start: { uuid, kind: 'explicit', intentId: INTENT_A },
        })
        await outcome.startSettled
        expect(events('signup_started')).toHaveLength(1)
        expect(outcome.startCaptured).toBe(true)
    })

    it('EXPLICIT SEND FAILED (PostHog down / timeout at the start of the flow): creation sends the same start, so the account does not end with zero', async () => {
        const uuid = signupStartUuid({ intentId: INTENT_A })
        posthogServerMock.captureServerEvent.mockResolvedValueOnce(false)
        await recordSignupStarted({
            headers: headersWith({ phDistinctId: 'a' }),
            method: 'google',
            surface: 'web',
            kind: 'explicit',
            uuid,
            timestamp: new Date('2026-12-03T05:00:00.000Z'),
        })

        const outcome = await recordSignup({
            user: USER,
            headers: headersWith({ phDistinctId: 'a' }),
            method: 'google',
            surface: 'web',
            start: { uuid, kind: 'explicit', intentId: INTENT_A },
        })

        await outcome.startSettled
        const starts = events('signup_started')
        expect(starts).toHaveLength(2) // the failed attempt and the retry
        expect(starts[1]).toMatchObject({
            uuid,
            distinctId: 'a', // same id as the first send: PostHog collapses a double
        })
        // The retry keeps the original attempt's time, not a later one.
        expect(starts[1].timestamp).toEqual(starts[0].timestamp)
        expect(outcome.startCaptured).toBe(true)
    })

    it('a failed start is visible in the outcome and does not stop signup_completed', async () => {
        posthogServerMock.captureServerEvent.mockImplementation(
            async ({ event }: { event: string }) => event !== 'signup_started',
        )
        const outcome = await recordSignup({
            user: USER,
            headers: null,
            method: 'apple',
            surface: 'extension',
        })
        expect(outcome).toMatchObject({ eventCaptured: true })
        await expect(outcome.startSettled).resolves.toBe(false)
        expect(outcome.startCaptured).toBe(false)
    })

    it('a start that never settles costs the sign-up NOTHING: recordSignup returns with signup_completed done, no timer needed', async () => {
        posthogServerMock.captureServerEvent.mockImplementation(
            ({ event }: { event: string }) =>
                event === 'signup_started'
                    ? new Promise<boolean>(() => {})
                    : Promise.resolve(true),
        )
        // No fake timers: if recordSignup waited on the start (even bounded at
        // 3 s) this would not resolve inside the test's own timeout.
        const outcome = await recordSignup({
            user: USER,
            headers: null,
            method: 'google',
            surface: 'web',
        })
        expect(outcome).toMatchObject({ eventCaptured: true })
        expect(outcome.startCaptured).toBeUndefined()
    })

    it('R4: an explicit send still hung at creation is not waited for; if it later FAILS the same start is sent again (same uuid, same id, original time)', async () => {
        const uuid = signupStartUuid({ intentId: INTENT_A })
        let failFirst!: (v: boolean) => void
        posthogServerMock.captureServerEvent.mockReturnValueOnce(
            new Promise<boolean>(r => (failFirst = r)),
        )
        recordSignupStarted({
            headers: headersWith({ phDistinctId: 'a' }),
            method: 'google',
            surface: 'web',
            kind: 'explicit',
            uuid,
            timestamp: new Date('2026-12-03T05:00:00.000Z'),
        })

        const outcome = await recordSignup({
            user: USER,
            headers: headersWith({ phDistinctId: 'a' }),
            method: 'google',
            surface: 'web',
            start: { uuid, kind: 'explicit', intentId: INTENT_A },
        })
        // signup_completed is done; the start is still waiting on the hung send.
        expect(outcome.eventCaptured).toBe(true)
        expect(outcome.startCaptured).toBeUndefined()
        expect(events('signup_started')).toHaveLength(1)

        failFirst(false) // PostHog finally answers: failure
        await expect(outcome.startSettled).resolves.toBe(true)
        const starts = events('signup_started')
        expect(starts).toHaveLength(2)
        expect(starts[1]).toMatchObject({ uuid, distinctId: 'a' })
        expect(starts[1].timestamp).toEqual(
            new Date('2026-12-03T05:00:00.000Z'),
        )
    })

    it('R4: an explicit send that NEVER answers is retried once, after the observe cap, under the same uuid', async () => {
        vi.useFakeTimers()
        const uuid = signupStartUuid({ intentId: INTENT_A })
        posthogServerMock.captureServerEvent.mockReturnValueOnce(
            new Promise<boolean>(() => {}),
        )
        void recordSignupStarted({
            headers: headersWith({ phDistinctId: 'a' }),
            method: 'google',
            surface: 'web',
            kind: 'explicit',
            uuid,
        })
        const outcome = await recordSignup({
            user: USER,
            headers: headersWith({ phDistinctId: 'a' }),
            method: 'google',
            surface: 'web',
            start: { uuid, kind: 'explicit', intentId: INTENT_A },
        })
        await vi.advanceTimersByTimeAsync(30_001)
        await expect(outcome.startSettled).resolves.toBe(true)
        expect(events('signup_started')).toHaveLength(2)
        expect(events('signup_started')[1].uuid).toBe(uuid)
    })
})

describe('R6: signup_started is strictly earlier than signup_completed', () => {
    it('implicit start: an explicit timestamp before the completion', async () => {
        const outcome = await recordSignup({
            user: USER,
            headers: null,
            method: 'google',
            surface: 'extension',
        })
        await outcome.startSettled
        const [started] = events('signup_started')
        const [completed] = events('signup_completed')
        expect(started.timestamp).toBeInstanceOf(Date)
        expect(completed.timestamp).toBeInstanceOf(Date)
        expect(started.timestamp.getTime()).toBeLessThan(
            completed.timestamp.getTime(),
        )
    })

    it('explicit start from the before-hook: the request time, before the account was created', async () => {
        const request = {
            path: '/sign-up/email',
            body: { email: 'shopper@example.com' },
            headers: headersWith({ phDistinctId: 'anon-9' }),
        }
        handleSignupFlowStarting(request)
        await new Promise(resolve => setTimeout(resolve, 5))
        const outcome = await handleUserCreated(USER, request)
        await outcome?.startSettled
        const [started] = events('signup_started')
        const [completed] = events('signup_completed')
        expect(events('signup_started')).toHaveLength(1)
        expect(started.timestamp.getTime()).toBeLessThan(
            completed.timestamp.getTime(),
        )
    })
})

describe('which requests are an explicit start', () => {
    it('email sign-up: identified by the address', () => {
        expect(
            explicitSignupStart({
                path: '/sign-up/email',
                body: { email: ' Shopper@Example.com ' },
            }),
        ).toEqual({
            method: 'email',
            uuid: signupStartUuid({ email: 'shopper@example.com' }),
        })
    })

    it('email sign-up without a usable body address is not a start (nothing to identify it by)', () => {
        expect(explicitSignupStart({ path: '/sign-up/email' })).toBeNull()
        expect(
            explicitSignupStart({
                path: '/sign-up/email',
                body: { email: 'not-an-address' },
            }),
        ).toBeNull()
        expect(
            explicitSignupStart({
                path: '/sign-up/email',
                body: { email: '' },
            }),
        ).toBeNull()
    })

    it.each(['google', 'apple'] as const)(
        '%s on /signup: identified by the intent id of that click',
        provider => {
            expect(
                explicitSignupStart({
                    path: '/sign-in/social',
                    body: { provider },
                    headers: headersWith({
                        intent: intentCookie(provider, INTENT_A),
                    }),
                }),
            ).toEqual({
                method: provider,
                uuid: signupStartUuid({ intentId: INTENT_A }),
                intentId: INTENT_A,
            })
        },
    )

    it.each([
        [
            'Google on /login (no intent cookie)',
            {
                path: '/sign-in/social',
                body: { provider: 'google' },
                headers: headersWith({}),
            },
        ],
        [
            'a stale intent for the OTHER provider',
            {
                path: '/sign-in/social',
                body: { provider: 'apple' },
                headers: headersWith({
                    intent: intentCookie('google', INTENT_A),
                }),
            },
        ],
        [
            'an old method-only cookie or junk value',
            {
                path: '/sign-in/social',
                body: { provider: 'google' },
                headers: headersWith({ intent: 'google' }),
            },
        ],
        [
            'the OAuth callback (the account is created here, the start was earlier)',
            {
                path: '/callback/:id',
                params: { id: 'google' },
                headers: headersWith({
                    intent: intentCookie('google', INTENT_A),
                }),
            },
        ],
        ['an unrelated endpoint', { path: '/get-session' }],
        ['no context', null],
    ])('%s -> not a start', (_label, context) => {
        expect(explicitSignupStart(context)).toBeNull()
    })
})

describe('which start belongs to the created account', () => {
    const callback = (provider: string, intent?: string) => ({
        path: '/callback/:id',
        params: { id: provider },
        headers: headersWith({ intent }),
    })

    it('email: the address start, explicit (the before hook of the same request sent it)', () => {
        expect(
            signupStartForCreatedUser(
                { path: '/sign-up/email' },
                'email',
                USER,
            ),
        ).toEqual({
            uuid: signupStartUuid({ email: 'shopper@example.com' }),
            kind: 'explicit',
        })
    })

    it("OAuth with this provider's sign-up intent: that intent's start, to be consumed", () => {
        expect(
            signupStartForCreatedUser(
                callback('google', intentCookie('google', INTENT_A)),
                'google',
                USER,
            ),
        ).toEqual({
            uuid: signupStartUuid({ intentId: INTENT_A }),
            kind: 'explicit',
            intentId: INTENT_A,
        })
    })

    it.each([
        ['no cookie (login page, native app)', callback('google')],
        [
            'an intent for the other provider',
            callback('apple', intentCookie('google', INTENT_A)),
        ],
    ])('%s: an implicit start identified by the account', (_label, context) => {
        const method = context.params.id as 'google' | 'apple'
        expect(signupStartForCreatedUser(context, method, USER)).toEqual({
            uuid: signupStartUuid({ userId: 'user_1' }),
            kind: 'implicit',
        })
    })

    it('null context: implicit', () => {
        expect(signupStartForCreatedUser(null, 'unknown', USER).kind).toBe(
            'implicit',
        )
    })
})

describe('handleSignupFlowStarting (better-auth hooks.before)', () => {
    it('sends the explicit start for the email sign-up request without waiting for PostHog', () => {
        let resolve!: (v: boolean) => void
        posthogServerMock.captureServerEvent.mockReturnValue(
            new Promise<boolean>(r => (resolve = r)),
        )
        // Returns undefined synchronously even though PostHog has not answered.
        expect(
            handleSignupFlowStarting({
                path: '/sign-up/email',
                body: { email: 'a@b.co' },
                headers: headersWith({ firstTouch, phDistinctId: 'anon-9' }),
            }),
        ).toBeUndefined()
        expect(events('signup_started')).toHaveLength(1)
        expect(events('signup_started')[0]).toMatchObject({
            distinctId: 'anon-9',
            properties: {
                method: 'email',
                signup_surface: 'web',
                start_kind: 'explicit',
            },
        })
        resolve(true)
    })

    it('Google started from /signup carries the extension surface when the Origin says so', () => {
        handleSignupFlowStarting({
            path: '/sign-in/social',
            body: { provider: 'google' },
            headers: headersWith(
                { intent: intentCookie('google', INTENT_A), phDistinctId: 'a' },
                { origin: 'chrome-extension://abc' },
            ),
        })
        expect(events('signup_started')[0]!.properties).toMatchObject({
            method: 'google',
            signup_surface: 'extension',
        })
    })

    it('does nothing for a sign-in click on /login, the OAuth callback, or any other endpoint', () => {
        handleSignupFlowStarting({
            path: '/sign-in/social',
            body: { provider: 'google' },
            headers: headersWith({}),
        })
        handleSignupFlowStarting({
            path: '/callback/:id',
            params: { id: 'google' },
            headers: headersWith({ intent: intentCookie('google', INTENT_A) }),
        })
        handleSignupFlowStarting({ path: '/sign-in/email' })
        handleSignupFlowStarting(null)
        expect(posthogServerMock.captureServerEvent).not.toHaveBeenCalled()
    })

    it('never throws into better-auth, even when PostHog rejects or the context is malformed', async () => {
        posthogServerMock.captureServerEvent.mockRejectedValue(
            new Error('posthog down'),
        )
        expect(() =>
            handleSignupFlowStarting({
                path: '/sign-up/email',
                body: { email: 'a@b.co' },
                headers: headersWith({}),
            }),
        ).not.toThrow()
        expect(() =>
            handleSignupFlowStarting({
                path: '/sign-up/email',
                body: { email: 'a@b.co' },
                headers: {} as Headers,
            }),
        ).not.toThrow()
        await new Promise(resolve => setTimeout(resolve, 0))
    })
})

describe('exactly one start per created account, through both hooks', () => {
    async function run(
        start: Parameters<typeof handleSignupFlowStarting>[0],
        created: Parameters<typeof handleUserCreated>[1],
        user: Parameters<typeof handleUserCreated>[0] = USER,
    ) {
        handleSignupFlowStarting(start)
        await handleUserCreated(user, created)
    }
    const startUuids = () =>
        new Set(events('signup_started').map(event => event.uuid))

    it('web email sign-up: one start, sent at the start of the request; creation does not add another', async () => {
        const request = {
            path: '/sign-up/email',
            body: { email: 'shopper@example.com' },
            headers: headersWith({ phDistinctId: 'anon-9' }),
        }
        await run(request, request)
        expect(events('signup_started')).toHaveLength(1)
        expect(events('signup_started')[0].properties.start_kind).toBe(
            'explicit',
        )
    })

    it('web Google from /signup: one start at the click; the callback adds none', async () => {
        const headers = headersWith({
            intent: intentCookie('google', INTENT_A),
            phDistinctId: 'a',
        })
        await run(
            { path: '/sign-in/social', body: { provider: 'google' }, headers },
            { path: '/callback/:id', params: { id: 'google' }, headers },
        )
        expect(events('signup_started')).toHaveLength(1)
        expect(events('signup_started')[0].properties.start_kind).toBe(
            'explicit',
        )
    })

    it('web Google from /login (first-time user): nothing at the click, one implicit start at creation', async () => {
        const headers = headersWith({ phDistinctId: 'a' })
        await run(
            { path: '/sign-in/social', body: { provider: 'google' }, headers },
            { path: '/callback/:id', params: { id: 'google' }, headers },
        )
        expect(events('signup_started')).toHaveLength(1)
        expect(events('signup_started')[0]).toMatchObject({
            distinctId: 'user_1',
            properties: { method: 'google', start_kind: 'implicit' },
        })
    })

    it("B1a: abandon Google on /signup, then Google on /login for a NEW account: still ONE start for the account (the abandoned click is the account's start)", async () => {
        const lingering = headersWith({
            intent: intentCookie('google', INTENT_A),
            phDistinctId: 'a',
        })
        handleSignupFlowStarting({
            path: '/sign-in/social',
            body: { provider: 'google' },
            headers: lingering,
        })
        // later, the SAME browser (the cookie lingers) signs in on /login
        await run(
            {
                path: '/sign-in/social',
                body: { provider: 'google' },
                headers: lingering,
            },
            {
                path: '/callback/:id',
                params: { id: 'google' },
                headers: lingering,
            },
        )
        expect(startUuids().size).toBe(1)
        expect(events('signup_started')).toHaveLength(1)
    })

    it("B1b: the intent is CONSUMED by the account it created: a returning user's sign-in adds none, and a later DIFFERENT account in the same browser gets its own start", async () => {
        const headers = headersWith({
            intent: intentCookie('google', INTENT_A),
            phDistinctId: 'a',
        })
        await run(
            { path: '/sign-in/social', body: { provider: 'google' }, headers },
            { path: '/callback/:id', params: { id: 'google' }, headers },
        )
        expect(events('signup_started')).toHaveLength(1)

        // the user logs out and signs in with Google again, cookie still there
        handleSignupFlowStarting({
            path: '/sign-in/social',
            body: { provider: 'google' },
            headers,
        })
        expect(events('signup_started')).toHaveLength(1)

        // a DIFFERENT account is created later in the same browser
        await handleUserCreated(
            { id: 'user_2', email: 'other@example.com' },
            { path: '/callback/:id', params: { id: 'google' }, headers },
        )
        const starts = events('signup_started')
        expect(starts).toHaveLength(2)
        expect(starts[1]).toMatchObject({
            distinctId: 'user_2',
            uuid: signupStartUuid({ userId: 'user_2' }),
            properties: { start_kind: 'implicit' },
        })
        expect(startUuids().size).toBe(2)
    })

    it('B2: the explicit send fails, then PostHog recovers: the account still ends with exactly one accepted start (the retry at creation, same uuid)', async () => {
        posthogServerMock.captureServerEvent.mockResolvedValueOnce(false)
        const headers = headersWith({
            intent: intentCookie('apple', INTENT_B),
            phDistinctId: 'a',
        })
        handleSignupFlowStarting({
            path: '/sign-in/social',
            body: { provider: 'apple' },
            headers,
        })
        await new Promise(resolve => setTimeout(resolve, 0))
        await handleUserCreated(USER, {
            path: '/callback/:id',
            params: { id: 'apple' },
            headers,
        })
        const startCalls = posthogServerMock.captureServerEvent.mock.calls
            .map((call, i) => ({
                event: call[0],
                result: posthogServerMock.captureServerEvent.mock.results[i]!
                    .value as Promise<boolean>,
            }))
            .filter(x => x.event.event === 'signup_started')
        expect(startUuids().size).toBe(1) // one start identity
        expect(await Promise.all(startCalls.map(x => x.result))).toEqual([
            false,
            true,
        ])
    })

    it('B3: the intent cookie expired during a long provider round trip: the account gets one implicit start (the earlier explicit one is its own abandoned attempt)', async () => {
        handleSignupFlowStarting({
            path: '/sign-in/social',
            body: { provider: 'google' },
            headers: headersWith({
                intent: intentCookie('google', INTENT_A),
                phDistinctId: 'a',
            }),
        })
        // the callback arrives with NO intent cookie (expired)
        await handleUserCreated(USER, {
            path: '/callback/:id',
            params: { id: 'google' },
            headers: headersWith({ phDistinctId: 'a' }),
        })
        expect(
            events('signup_started').map(e => e.properties.start_kind),
        ).toEqual(['explicit', 'implicit'])
    })

    it('web Apple from /signup: one explicit start', async () => {
        const headers = headersWith({
            intent: intentCookie('apple', INTENT_B),
            phDistinctId: 'a',
        })
        await run(
            { path: '/sign-in/social', body: { provider: 'apple' }, headers },
            { path: '/callback/:id', params: { id: 'apple' }, headers },
        )
        expect(events('signup_started')).toHaveLength(1)
    })
})

describe('R2: the creating response expires the intent cookie', () => {
    function finishedContext(headers: Headers) {
        const setCookie = vi.fn()
        return {
            setCookie,
            context: {
                path: '/callback/:id',
                headers,
                setCookie,
            },
        }
    }
    const callback = (headers: Headers) => ({
        path: '/callback/:id',
        params: { id: 'google' },
        headers,
    })

    it('an account that consumed the intent: Set-Cookie with Max-Age=0 on that response', async () => {
        const headers = headersWith({
            intent: intentCookie('google', INTENT_A),
            phDistinctId: 'a',
        })
        await handleUserCreated(USER, callback(headers))
        const { setCookie, context } = finishedContext(headers)
        handleSignupFlowFinished(context)
        expect(setCookie).toHaveBeenCalledWith(
            SIGNUP_INTENT_COOKIE_NAME,
            '',
            expect.objectContaining({ path: '/', maxAge: 0 }),
        )
    })

    it('a request that did not consume it (Apple POST that only redirects, a plain sign-in, no cookie) leaves the cookie alone', () => {
        const withCookie = finishedContext(
            headersWith({ intent: intentCookie('google', INTENT_A) }),
        )
        handleSignupFlowFinished(withCookie.context)
        const without = finishedContext(headersWith({}))
        handleSignupFlowFinished(without.context)
        expect(withCookie.setCookie).not.toHaveBeenCalled()
        expect(without.setCookie).not.toHaveBeenCalled()
    })

    it('never throws, even without a setCookie or with a throwing one', async () => {
        const headers = headersWith({
            intent: intentCookie('google', INTENT_A),
        })
        await handleUserCreated(USER, callback(headers))
        expect(() =>
            handleSignupFlowFinished({ path: '/x', headers }),
        ).not.toThrow()
        expect(() =>
            handleSignupFlowFinished({
                path: '/x',
                headers,
                setCookie: () => {
                    throw new Error('boom')
                },
            }),
        ).not.toThrow()
        expect(() => handleSignupFlowFinished(null)).not.toThrow()
    })

    it('R7: a RESTART between two accounts in one browser: the first response expired the cookie, so the browser sends none and the second account gets its OWN start (not the first one)', async () => {
        const first = headersWith({
            intent: intentCookie('google', INTENT_A),
            phDistinctId: 'a',
        })
        const created = await handleUserCreated(USER, callback(first))
        await created?.startSettled
        const { setCookie, context } = finishedContext(first)
        handleSignupFlowFinished(context)
        expect(setCookie).toHaveBeenCalledOnce() // the browser drops the cookie

        resetSignupStartLedger() // deploy: the process restarts, memory is gone

        // Second account, same browser, after the restart: no intent cookie.
        const second = await handleUserCreated(
            { id: 'user_2', email: 'other@example.com' },
            callback(headersWith({ phDistinctId: 'a' })),
        )
        await second?.startSettled
        const starts = events('signup_started')
        expect(starts.map(s => s.uuid)).toEqual([
            signupStartUuid({ intentId: INTENT_A }),
            signupStartUuid({ userId: 'user_2' }),
        ])
        expect(starts[1].properties.start_kind).toBe('implicit')
    })
})
