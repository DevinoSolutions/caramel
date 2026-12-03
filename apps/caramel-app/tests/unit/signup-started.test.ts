import {
    FIRST_TOUCH_COOKIE_NAME,
    serializeFirstTouchCookieValue,
    type FirstTouchRecord,
} from '@/lib/analytics/firstTouchRecord'
import { SIGNUP_INTENT_COOKIE_NAME } from '@/lib/analytics/signupIntent'
import { recordSignup, recordSignupStarted } from '@/lib/auth/signupCapture'
import {
    explicitSignupStart,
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

        expect(outcome).toMatchObject({
            eventCaptured: true,
            startCaptured: true,
        })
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
        })

        const outcome = await recordSignup({
            user: USER,
            headers: headersWith({ phDistinctId: 'a' }),
            method: 'google',
            surface: 'web',
            start: { uuid, kind: 'explicit', intentId: INTENT_A },
        })

        const starts = events('signup_started')
        expect(starts).toHaveLength(2) // the failed attempt and the retry
        expect(starts[1]).toMatchObject({
            uuid,
            distinctId: 'a', // same id as the first send: PostHog collapses a double
        })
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
        expect(outcome).toMatchObject({
            startCaptured: false,
            eventCaptured: true,
        })
    })

    it('a start that never settles cannot delay signup_completed past the shared timeout', async () => {
        vi.useFakeTimers()
        posthogServerMock.captureServerEvent.mockImplementation(
            ({ event }: { event: string }) =>
                event === 'signup_started'
                    ? new Promise<boolean>(() => {})
                    : Promise.resolve(true),
        )
        const pending = recordSignup({
            user: USER,
            headers: null,
            method: 'google',
            surface: 'web',
        })
        await vi.advanceTimersByTimeAsync(3001)
        await expect(pending).resolves.toMatchObject({
            eventCaptured: true,
            startCaptured: false,
        })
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
