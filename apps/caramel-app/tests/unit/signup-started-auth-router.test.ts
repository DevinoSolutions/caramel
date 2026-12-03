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

function makeAuth() {
    return betterAuth({
        baseURL: 'http://localhost:3000',
        secret: 'router-test-secret-router-test-secret-1234',
        database: memoryAdapter({
            user: [],
            session: [],
            account: [],
            verification: [],
        }),
        emailAndPassword: { enabled: true, requireEmailVerification: false },
        hooks: signupAuthHooks,
        databaseHooks: signupDatabaseHooks,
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

    it('a slow PostHog does not hold the sign-up response (the before hook does not await it)', async () => {
        posthogServerMock.captureServerEvent.mockImplementation(
            ({ event }: { event: string }) =>
                event === 'signup_started'
                    ? new Promise<boolean>(() => {})
                    : Promise.resolve(true),
        )
        const auth = makeAuth()
        const started = Date.now()
        const response = await signUp(auth, 'slow@example.com')
        expect(response.status).toBe(200)
        // The after-hook is bounded at 3 s by its own step; the request is not
        // held by the never-settling start in the BEFORE hook.
        expect(Date.now() - started).toBeLessThan(2500 + 3500)
        expect(eventsNamed('signup_completed')).toHaveLength(1)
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
