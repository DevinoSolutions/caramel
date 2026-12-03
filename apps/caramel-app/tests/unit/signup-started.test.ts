import {
    FIRST_TOUCH_COOKIE_NAME,
    serializeFirstTouchCookieValue,
    type FirstTouchRecord,
} from '@/lib/analytics/firstTouchRecord'
import { SIGNUP_INTENT_COOKIE_NAME } from '@/lib/analytics/signupIntent'
import { recordSignup, recordSignupStarted } from '@/lib/auth/signupCapture'
import {
    explicitSignupStartMethod,
    handleSignupFlowStarting,
    handleUserCreated,
    signupStartAlreadyRecorded,
} from '@/lib/auth/signupHook'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// `signup_started` is recorded SERVER-side, once per created account:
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
const USER = { id: 'user_1' }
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
    vi.restoreAllMocks()
})

describe('recordSignupStarted (the event itself)', () => {
    it('explicit: goes under the browser PostHog id, with the same property shape as signup_completed plus start_kind', async () => {
        const captured = await recordSignupStarted({
            headers: headersWith({ firstTouch, phDistinctId: 'anon-9' }),
            method: 'google',
            surface: 'web',
            kind: 'explicit',
        })

        expect(captured).toBe(true)
        expect(events('signup_started')).toEqual([
            {
                event: 'signup_started',
                distinctId: 'anon-9',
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

    it('explicit with no PostHog cookie (blocked / never loaded) is still sent, under a throwaway id that mints no person', async () => {
        await recordSignupStarted({
            headers: headersWith({ firstTouch }),
            method: 'email',
            surface: 'web',
            kind: 'explicit',
        })

        const [event] = events('signup_started')
        expect(event.distinctId).toMatch(/^signup-start:[0-9a-f-]{36}$/)
        expect(event.properties).toMatchObject({
            method: 'email',
            $process_person_profile: false,
        })
    })

    it('explicit with capture disabled (no token) does not look for a cookie and reports false', async () => {
        posthogServerMock.getServerPosthogProjectToken.mockReturnValue(null)
        posthogServerMock.captureServerEvent.mockResolvedValue(false)
        await expect(
            recordSignupStarted({
                headers: headersWith({ phDistinctId: 'anon-9' }),
                method: 'apple',
                surface: 'web',
                kind: 'explicit',
            }),
        ).resolves.toBe(false)
        expect(events('signup_started')[0]!.distinctId).toMatch(
            /^signup-start:/,
        )
    })

    it('implicit: goes under the account id, like signup_completed, with the explicit first touch and install id', async () => {
        await recordSignupStarted({
            headers: null,
            method: 'google',
            surface: 'extension',
            kind: 'implicit',
            userId: 'user_1',
            firstTouch,
            installId: '3f2b8c1e-5a47-4d6b-9e10-7c2d4a8b9f01',
        })

        const [event] = events('signup_started')
        expect(event.distinctId).toBe('user_1')
        expect(event.properties).toMatchObject({
            method: 'google',
            signup_surface: 'extension',
            source: 'reddit',
            start_kind: 'implicit',
            install_id: '3f2b8c1e-5a47-4d6b-9e10-7c2d4a8b9f01',
            first_utm_source: 'reddit',
        })
        expect(event.properties).not.toHaveProperty('$process_person_profile')
    })

    it('a caller that resolved "no first touch" (null) is not second-guessed by a cookie re-read', async () => {
        await recordSignupStarted({
            headers: headersWith({ firstTouch }),
            method: 'google',
            surface: 'extension',
            kind: 'implicit',
            userId: 'user_1',
            firstTouch: null,
        })
        expect(events('signup_started')[0]!.properties.source).toBe('unknown')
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

describe('recordSignup: exactly one signup_started per created account', () => {
    it('no start recorded yet (login-page social, extension, native app): one implicit start, BEFORE signup_completed, same method/surface/source', async () => {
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
        expect(
            posthogServerMock.captureServerEvent.mock.calls.map(
                call => call[0].event,
            ),
        ).toEqual(['signup_started', 'signup_completed'])
        const [started] = events('signup_started')
        const [completed] = events('signup_completed')
        expect(started.distinctId).toBe(completed.distinctId)
        for (const key of ['method', 'signup_surface', 'source']) {
            expect(started.properties[key]).toBe(completed.properties[key])
        }
        expect(started.properties.start_kind).toBe('implicit')
    })

    it('start already recorded at the start of the flow: NO second start, and the outcome does not claim one', async () => {
        const outcome = await recordSignup({
            user: USER,
            headers: null,
            method: 'google',
            surface: 'web',
            startRecorded: true,
        })

        expect(events('signup_started')).toHaveLength(0)
        expect(events('signup_completed')).toHaveLength(1)
        expect(outcome).not.toHaveProperty('startCaptured')
    })

    it('a failed implicit start is visible in the outcome and does not stop signup_completed', async () => {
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
})

describe('which requests count as an explicit start', () => {
    it.each([
        ['email sign-up', { path: '/sign-up/email' }, 'email'],
        [
            'Google on /signup (intent cookie names google)',
            {
                path: '/sign-in/social',
                body: { provider: 'google' },
                headers: headersWith({ intent: 'google' }),
            },
            'google',
        ],
        [
            'Apple on /signup (intent cookie names apple)',
            {
                path: '/sign-in/social',
                body: { provider: 'apple' },
                headers: headersWith({ intent: 'apple' }),
            },
            'apple',
        ],
    ] as const)('%s -> %s', (_label, context, expected) => {
        expect(explicitSignupStartMethod(context)).toBe(expected)
    })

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
                headers: headersWith({ intent: 'google' }),
            },
        ],
        [
            'an intent cookie with a junk value',
            {
                path: '/sign-in/social',
                body: { provider: 'google' },
                headers: headersWith({ intent: 'github' }),
            },
        ],
        [
            'the OAuth callback (the account is created here, the start was earlier)',
            {
                path: '/callback/:id',
                params: { id: 'google' },
                headers: headersWith({ intent: 'google' }),
            },
        ],
        ['an unrelated endpoint', { path: '/get-session' }],
        ['no context', null],
    ])('%s -> not a start', (_label, context) => {
        expect(explicitSignupStartMethod(context)).toBeNull()
    })

    it('signupStartAlreadyRecorded: email always; OAuth only when the intent cookie names the provider', () => {
        expect(
            signupStartAlreadyRecorded({ path: '/sign-up/email' }, 'email'),
        ).toBe(true)
        expect(
            signupStartAlreadyRecorded(
                {
                    path: '/callback/:id',
                    params: { id: 'google' },
                    headers: headersWith({ intent: 'google' }),
                },
                'google',
            ),
        ).toBe(true)
        expect(
            signupStartAlreadyRecorded(
                {
                    path: '/callback/:id',
                    params: { id: 'google' },
                    headers: headersWith({}),
                },
                'google',
            ),
        ).toBe(false)
        expect(
            signupStartAlreadyRecorded(
                {
                    path: '/callback/:id',
                    params: { id: 'apple' },
                    headers: headersWith({ intent: 'google' }),
                },
                'apple',
            ),
        ).toBe(false)
        expect(signupStartAlreadyRecorded(null, 'unknown')).toBe(false)
    })
})

describe('handleSignupFlowStarting (better-auth hooks.before)', () => {
    it('records the explicit start for the email sign-up request', async () => {
        await handleSignupFlowStarting({
            path: '/sign-up/email',
            headers: headersWith({ firstTouch, phDistinctId: 'anon-9' }),
        })
        expect(events('signup_started')).toHaveLength(1)
        expect(events('signup_started')[0]).toMatchObject({
            distinctId: 'anon-9',
            properties: {
                method: 'email',
                signup_surface: 'web',
                start_kind: 'explicit',
            },
        })
    })

    it('records it for Google started from /signup, with the extension surface when the Origin says so', async () => {
        await handleSignupFlowStarting({
            path: '/sign-in/social',
            body: { provider: 'google' },
            headers: headersWith(
                { intent: 'google', phDistinctId: 'anon-9' },
                { origin: 'chrome-extension://abc' },
            ),
        })
        expect(events('signup_started')[0]!.properties).toMatchObject({
            method: 'google',
            signup_surface: 'extension',
        })
    })

    it('does nothing for a sign-in click on /login, the OAuth callback, or any other endpoint', async () => {
        await handleSignupFlowStarting({
            path: '/sign-in/social',
            body: { provider: 'google' },
            headers: headersWith({}),
        })
        await handleSignupFlowStarting({
            path: '/callback/:id',
            params: { id: 'google' },
            headers: headersWith({ intent: 'google' }),
        })
        await handleSignupFlowStarting({ path: '/sign-in/email' })
        await handleSignupFlowStarting(null)
        expect(posthogServerMock.captureServerEvent).not.toHaveBeenCalled()
    })

    it('never throws into better-auth (it would fail the very sign-up it measures)', async () => {
        posthogServerMock.captureServerEvent.mockRejectedValue(
            new Error('posthog down'),
        )
        await expect(
            handleSignupFlowStarting({
                path: '/sign-up/email',
                headers: headersWith({}),
            }),
        ).resolves.toBeUndefined()
    })
})

async function run(
    start: Parameters<typeof handleSignupFlowStarting>[0],
    created: Parameters<typeof handleUserCreated>[1],
) {
    await handleSignupFlowStarting(start)
    await handleUserCreated(USER, created)
    return posthogServerMock.captureServerEvent.mock.calls
        .map(call => call[0])
        .filter(call => call.event === 'signup_started')
}

describe('end to end through both hooks: one start per path', () => {
    it('web email sign-up: one explicit start (the hook on /sign-up/email), none at creation', async () => {
        const request = {
            path: '/sign-up/email',
            headers: headersWith({ phDistinctId: 'anon-9' }),
        }
        const started = await run(request, request)
        expect(started).toHaveLength(1)
        expect(started[0].properties.start_kind).toBe('explicit')
    })

    it('web Google from /signup: one explicit start at the click, none at the callback', async () => {
        const headers = headersWith({ intent: 'google', phDistinctId: 'a' })
        const started = await run(
            { path: '/sign-in/social', body: { provider: 'google' }, headers },
            { path: '/callback/:id', params: { id: 'google' }, headers },
        )
        expect(started).toHaveLength(1)
        expect(started[0].properties.start_kind).toBe('explicit')
    })

    it('web Google from /login (first-time user): nothing at the click, one implicit start at creation', async () => {
        const headers = headersWith({ phDistinctId: 'a' })
        const started = await run(
            { path: '/sign-in/social', body: { provider: 'google' }, headers },
            { path: '/callback/:id', params: { id: 'google' }, headers },
        )
        expect(started).toHaveLength(1)
        expect(started[0]).toMatchObject({
            distinctId: 'user_1',
            properties: { method: 'google', start_kind: 'implicit' },
        })
    })

    it('web Apple from /signup: one explicit start', async () => {
        const headers = headersWith({ intent: 'apple', phDistinctId: 'a' })
        const started = await run(
            { path: '/sign-in/social', body: { provider: 'apple' }, headers },
            { path: '/callback/:id', params: { id: 'apple' }, headers },
        )
        expect(started).toHaveLength(1)
        expect(started[0].properties.start_kind).toBe('explicit')
    })
})
