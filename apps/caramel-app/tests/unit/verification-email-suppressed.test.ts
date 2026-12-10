import { sendVerificationEmail } from '@/lib/auth/verificationEmail'
import * as Sentry from '@sentry/nextjs'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// CARAMEL-52: the "Resend" button on /verify (POST /api/auth/send-verification-email)
// for an unverified account whose address is on Sendly's suppression list
// answered an empty HTTP 500. The hook is wired into a REAL better-auth instance
// (in-memory database) and driven through its router, with the REAL email.ts and
// sendly-sdk; only the network and Sentry are TEST DOUBLES:
//   - `fetch` is replaced by fakeSendlyApiForUnitTests (stands in for
//     api.sendly.now; nothing leaves the process);
//   - `@/lib/env` is a plain object;
//   - `@sentry/nextjs` is a mock (SentryMock).

const { envMock } = vi.hoisted(() => ({
    envMock: {
        SENDLY_API_KEY: 'sk_test_fake_key_for_unit_tests',
        SENDLY_BASE_URL: undefined,
        SENDLY_FROM_EMAIL: 'no_reply@grabcaramel.com',
        SENDLY_FROM_NAME: 'Caramel',
    },
}))
vi.mock('@/lib/env', () => ({ env: envMock }))

vi.mock('@sentry/nextjs', () => ({
    captureException: vi.fn(),
    flush: vi.fn(async () => true),
}))
const SentryMock = vi.mocked(Sentry)

const UNVERIFIED = 'bounced@example.org'

function makeAuth() {
    const now = new Date()
    return betterAuth({
        baseURL: 'http://localhost:3000',
        secret: 'verification-test-secret-verification-test-1234',
        database: memoryAdapter({
            user: [
                {
                    id: 'user_unverified',
                    email: UNVERIFIED,
                    name: 'Shopper',
                    emailVerified: false,
                    image: null,
                    createdAt: now,
                    updatedAt: now,
                },
            ],
            session: [],
            account: [],
            verification: [],
        }),
        emailAndPassword: { enabled: true, requireEmailVerification: true },
        emailVerification: { sendVerificationEmail },
        rateLimit: { enabled: false },
    })
}

function resend(auth: ReturnType<typeof makeAuth>, email: string) {
    return auth.handler(
        new Request('http://localhost:3000/api/auth/send-verification-email', {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                origin: 'http://localhost:3000',
            },
            body: JSON.stringify({ email }),
        }),
    )
}

let sendlyRequests: { url: string; to: string }[]

/** MOCK: installs a fake api.sendly.now as the global fetch. */
function fakeSendlyApiForUnitTests(respond: () => Response) {
    sendlyRequests = []
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
            const body = JSON.parse(String(init?.body ?? '{}')) as {
                to: string
            }
            sendlyRequests.push({ url: String(input), to: body.to })
            return respond()
        }),
    )
}

/** Sendly's v1 refusal for a suppressed recipient (see email-sendly-transport.test.ts). */
const suppressedProblem = () =>
    Response.json(
        {
            type: 'https://sendly.now/problems/validation_error',
            title: 'Validation error',
            status: 400,
            code: 'validation_error',
            detail: 'Send to contact ct_1 blocked: recipient is suppressed (HARD_BOUNCE).',
            request_id: 'req_suppressed_1',
        },
        {
            status: 400,
            headers: { 'content-type': 'application/problem+json' },
        },
    )

beforeEach(() => {
    SentryMock.captureException.mockClear()
    SentryMock.flush.mockClear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('POST /send-verification-email, real better-auth router', () => {
    it('a suppressed recipient answers 200 like an unknown address, and is reported to Sentry as a warning', async () => {
        fakeSendlyApiForUnitTests(suppressedProblem)

        const response = await resend(makeAuth(), UNVERIFIED)

        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({ status: true })
        // The send was really attempted, for this address.
        expect(sendlyRequests).toEqual([
            {
                url: expect.stringMatching(/\/api\/v1\/emails$/),
                to: UNVERIFIED,
            },
        ])
        expect(SentryMock.captureException).toHaveBeenCalledTimes(1)
        const [error, context] = SentryMock.captureException.mock.calls[0]!
        expect((error as Error).message).toMatch(/recipient is suppressed/)
        expect(context).toMatchObject({
            level: 'warning',
            tags: {
                surface: 'auth-verification-email',
                reason: 'recipient_suppressed',
            },
            extra: { userId: 'user_unverified' },
        })
        // Not waited on: the answer must not be slower than a no-account one.
        expect(SentryMock.flush).not.toHaveBeenCalled()
    })

    it('the same response an address with no account gets', async () => {
        fakeSendlyApiForUnitTests(suppressedProblem)

        const response = await resend(makeAuth(), 'nobody@example.org')

        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({ status: true })
        expect(sendlyRequests).toEqual([])
    })

    it('a broken mailer is still a 500, reported to Sentry as an error', async () => {
        fakeSendlyApiForUnitTests(() =>
            Response.json(
                {
                    success: false,
                    error: { message: 'down', code: 'internal_error' },
                },
                { status: 503 },
            ),
        )

        const response = await resend(makeAuth(), UNVERIFIED)

        expect(response.status).toBe(500)
        expect(SentryMock.captureException).toHaveBeenCalledTimes(1)
        expect(SentryMock.captureException.mock.calls[0]![1]).toMatchObject({
            level: 'error',
            tags: { surface: 'auth-verification-email' },
        })
        expect(SentryMock.flush).toHaveBeenCalled()
    })
})
