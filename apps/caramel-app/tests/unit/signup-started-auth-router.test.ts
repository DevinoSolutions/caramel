import { GA_SIGN_UP_COOKIE_NAME } from '@/lib/analytics/gaSignUp'
import { SIGNUP_INTENT_COOKIE_NAME } from '@/lib/analytics/signupIntent'
import { signupAuthHooks, signupDatabaseHooks } from '@/lib/auth/signupHook'
import { resetSignupStartLedger } from '@/lib/auth/signupStartLedger'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The signup hooks wired into a REAL better-auth instance (in-memory database)
// and driven through its HTTP router with real Requests: this is the test that
// proves `ctx.path`, `ctx.body` and `ctx.headers` are what the hooks assume in
// the pinned better-auth, which the hand-built contexts in
// signup-started.test.ts cannot. Only the I/O edges are TEST DOUBLES (…Mock):
// Prisma (the acquisition write), the posthog-node wrapper and Sentry.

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

vi.mock('@sentry/nextjs', () => ({
    captureException: vi.fn(),
    captureMessage: vi.fn(),
    addBreadcrumb: vi.fn(),
}))

const TOKEN = 'phc_router_test'
const INTENT = '3f2b8c1e-5a47-4d6b-9e10-7c2d4a8b9f01'

function makeAuth(options: { requireEmailVerification?: boolean } = {}) {
    return betterAuth({
        baseURL: 'http://localhost:3000',
        secret: 'router-test-secret-router-test-secret-1234',
        database: memoryAdapter({
            user: [],
            session: [],
            account: [],
            verification: [],
        }),
        emailAndPassword: {
            enabled: true,
            requireEmailVerification: options.requireEmailVerification ?? false,
        },
        hooks: signupAuthHooks,
        databaseHooks: signupDatabaseHooks,
        // Google with a stubbed id-token check and profile: the account is
        // created through the real router with no network, so the creation
        // hook and the after-hook run for a social sign-up.
        socialProviders: {
            google: {
                clientId: 'test-client',
                clientSecret: 'test-secret',
                verifyIdToken: async () => true,
                getUserInfo: async () => ({
                    user: {
                        email: 'social@example.com',
                        name: 'Social Shopper',
                        emailVerified: true,
                    },
                    data: { sub: 'google-sub-1' } as never,
                }),
            },
        },
        // Rate limiting is not what this test is about.
        rateLimit: { enabled: false },
    })
}

function signUp(
    auth: ReturnType<typeof makeAuth>,
    email: string,
    headers: Record<string, string> = {},
) {
    return auth.handler(
        new Request('http://localhost:3000/api/auth/sign-up/email', {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                origin: 'http://localhost:3000',
                ...headers,
            },
            body: JSON.stringify({
                email,
                password: 'Correct-horse-battery-9',
                name: 'Shopper',
            }),
        }),
    )
}

function eventsNamed(name: string) {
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
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('real better-auth router: email sign-up', () => {
    it('creates the account and records ONE signup_started (explicit, under the browser id) and ONE signup_completed', async () => {
        const auth = makeAuth()
        const response = await signUp(auth, 'shopper@example.com', {
            cookie: `ph_${TOKEN}_posthog=${encodeURIComponent(JSON.stringify({ distinct_id: 'anon-9' }))}`,
        })

        expect(response.status).toBe(200)
        const started = eventsNamed('signup_started')
        const completed = eventsNamed('signup_completed')
        expect(started).toHaveLength(1)
        expect(completed).toHaveLength(1)
        expect(started[0]).toMatchObject({
            distinctId: 'anon-9',
            properties: {
                method: 'email',
                signup_surface: 'web',
                start_kind: 'explicit',
            },
        })
        expect(completed[0].properties).toMatchObject({
            method: 'email',
            signup_surface: 'web',
        })
    })

    it('a retried sign-up with the same address (the first was rejected as a duplicate) is the SAME start, not a second one', async () => {
        const auth = makeAuth()
        await signUp(auth, 'shopper@example.com')
        const duplicate = await signUp(auth, 'shopper@example.com')

        expect(duplicate.status).not.toBe(200)
        const uuids = new Set(eventsNamed('signup_started').map(e => e.uuid))
        expect(uuids.size).toBe(1)
    })

    it('a body with no address never records a start', async () => {
        const auth = makeAuth()
        const response = await auth.handler(
            new Request('http://localhost:3000/api/auth/sign-up/email', {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    origin: 'http://localhost:3000',
                },
                body: JSON.stringify({ password: 'x' }),
            }),
        )
        expect(response.status).not.toBe(200)
        expect(eventsNamed('signup_started')).toHaveLength(0)
    })

    it('R5: a PostHog that never answers the START does not hold the sign-up response (compared with a fast PostHog on the same machine)', async () => {
        const auth = makeAuth()
        const fastStarted = Date.now()
        const fast = await signUp(auth, 'fast@example.com')
        const fastMs = Date.now() - fastStarted
        expect(fast.status).toBe(200)

        posthogServerMock.captureServerEvent.mockImplementation(
            ({ event }: { event: string }) =>
                event === 'signup_started'
                    ? new Promise<boolean>(() => {})
                    : Promise.resolve(true),
        )
        const slowStarted = Date.now()
        const slow = await signUp(auth, 'slow@example.com')
        const slowMs = Date.now() - slowStarted
        expect(slow.status).toBe(200)
        expect(eventsNamed('signup_completed')).toHaveLength(2)
        // Not the 3 s a bounded wait on the start would add: hundreds of ms at most.
        expect(slowMs).toBeLessThan(fastMs + 500)
    }, 15_000)
})

describe('real better-auth router: social sign-in start (no network: the provider is not configured)', () => {
    function socialClick(
        auth: ReturnType<typeof makeAuth>,
        cookie: string | null,
    ) {
        return auth.handler(
            new Request('http://localhost:3000/api/auth/sign-in/social', {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    origin: 'http://localhost:3000',
                    ...(cookie ? { cookie } : {}),
                },
                body: JSON.stringify({
                    provider: 'google',
                    callbackURL: '/',
                }),
            }),
        )
    }

    it('with the sign-up page intent cookie, the before hook sees path, body and cookie and records the explicit start', async () => {
        await socialClick(
            makeAuth(),
            `${SIGNUP_INTENT_COOKIE_NAME}=google.${INTENT}; ph_${TOKEN}_posthog=${encodeURIComponent(JSON.stringify({ distinct_id: 'anon-9' }))}`,
        )
        const started = eventsNamed('signup_started')
        expect(started).toHaveLength(1)
        expect(started[0]).toMatchObject({
            distinctId: 'anon-9',
            properties: { method: 'google', start_kind: 'explicit' },
        })
    })

    it('without the intent cookie (the /login page) nothing is recorded at the click', async () => {
        await socialClick(makeAuth(), null)
        expect(eventsNamed('signup_started')).toHaveLength(0)
    })
})

describe('real better-auth router: social account creation and the intent cookie', () => {
    function idTokenSignIn(
        auth: ReturnType<typeof makeAuth>,
        cookie: string | null,
    ) {
        return auth.handler(
            new Request('http://localhost:3000/api/auth/sign-in/social', {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    origin: 'http://localhost:3000',
                    ...(cookie ? { cookie } : {}),
                },
                body: JSON.stringify({
                    provider: 'google',
                    idToken: { token: 'a.b.c' },
                }),
            }),
        )
    }

    it('R2: the response that CREATES the account expires cm_signup_intent, and the account has exactly one explicit start', async () => {
        const response = await idTokenSignIn(
            makeAuth(),
            `${SIGNUP_INTENT_COOKIE_NAME}=google.${INTENT}; ph_${TOKEN}_posthog=${encodeURIComponent(JSON.stringify({ distinct_id: 'anon-9' }))}`,
        )
        expect(response.status).toBe(200)
        const setCookies = response.headers.getSetCookie()
        const cleared = setCookies.find(c =>
            c.startsWith(`${SIGNUP_INTENT_COOKIE_NAME}=;`),
        )
        expect(cleared).toBeDefined()
        expect(cleared).toMatch(/Max-Age=0/i)
        expect(cleared).toMatch(/Path=\//)
        const started = eventsNamed('signup_started')
        expect(started).toHaveLength(1)
        expect(started[0].properties.start_kind).toBe('explicit')
        expect(eventsNamed('signup_completed')).toHaveLength(1)
    })

    it('without the intent cookie the response clears nothing and the new account gets one implicit start', async () => {
        const response = await idTokenSignIn(makeAuth(), null)
        expect(response.status).toBe(200)
        expect(
            response.headers
                .getSetCookie()
                .some(c => c.startsWith(`${SIGNUP_INTENT_COOKIE_NAME}=`)),
        ).toBe(false)
        const started = eventsNamed('signup_started')
        expect(started).toHaveLength(1)
        expect(started[0].properties.start_kind).toBe('implicit')
    })
})

describe('real better-auth router: the GA4 sign_up cookie (once per NEW web account)', () => {
    function gaSignUpCookies(response: Response) {
        return response.headers
            .getSetCookie()
            .filter(c => c.startsWith(`${GA_SIGN_UP_COOKIE_NAME}=`))
    }

    function idTokenSignIn(
        auth: ReturnType<typeof makeAuth>,
        origin = 'http://localhost:3000',
    ) {
        return auth.handler(
            new Request('http://localhost:3000/api/auth/sign-in/social', {
                method: 'POST',
                headers: { 'content-type': 'application/json', origin },
                body: JSON.stringify({
                    provider: 'google',
                    idToken: { token: 'a.b.c' },
                }),
            }),
        )
    }

    it('the email sign-up that creates the account sets cm_ga_signup=email, readable by the browser, carrying the method only', async () => {
        const response = await signUp(makeAuth(), 'shopper@example.com')
        expect(response.status).toBe(200)
        const cookies = gaSignUpCookies(response)
        expect(cookies).toHaveLength(1)
        expect(cookies[0]).toMatch(
            new RegExp(`^${GA_SIGN_UP_COOKIE_NAME}=email;`),
        )
        expect(cookies[0]).toMatch(/Path=\//)
        expect(cookies[0]).toMatch(/Max-Age=86400/)
        expect(cookies[0]).not.toMatch(/HttpOnly/i)
        expect(cookies[0]).not.toContain('shopper')
    })

    it('a second sign-up with an address that already has an account gets no cookie (verification on: better-auth answers it like a success)', async () => {
        const auth = makeAuth({ requireEmailVerification: true })
        const first = await signUp(auth, 'shopper@example.com')
        expect(gaSignUpCookies(first)).toHaveLength(1)
        const again = await signUp(auth, 'shopper@example.com')
        expect(gaSignUpCookies(again)).toHaveLength(0)
    })

    it('the social sign-in that creates the account sets cm_ga_signup=google; a later sign-in to the same account sets nothing', async () => {
        const auth = makeAuth()
        const created = await idTokenSignIn(auth)
        expect(created.status).toBe(200)
        const cookies = gaSignUpCookies(created)
        expect(cookies).toHaveLength(1)
        expect(cookies[0]).toMatch(
            new RegExp(`^${GA_SIGN_UP_COOKIE_NAME}=google;`),
        )

        const signedInAgain = await idTokenSignIn(auth)
        expect(signedInAgain.status).toBe(200)
        expect(gaSignUpCookies(signedInAgain)).toHaveLength(0)
    })

    it('an account created from the browser extension gets no GA cookie (not a website GA session)', async () => {
        const response = await idTokenSignIn(
            makeAuth(),
            'chrome-extension://abcdefghijklmnop',
        )
        expect(gaSignUpCookies(response)).toHaveLength(0)
    })

    it('a sign-in with email and password to an existing account sets nothing', async () => {
        const auth = makeAuth()
        await signUp(auth, 'shopper@example.com')
        const signIn = await auth.handler(
            new Request('http://localhost:3000/api/auth/sign-in/email', {
                method: 'POST',
                headers: {
                    'content-type': 'application/json',
                    origin: 'http://localhost:3000',
                },
                body: JSON.stringify({
                    email: 'shopper@example.com',
                    password: 'Correct-horse-battery-9',
                }),
            }),
        )
        expect(signIn.status).toBe(200)
        expect(gaSignUpCookies(signIn)).toHaveLength(0)
    })
})
