import { recordEmailVerified } from '@/lib/analytics/emailVerified'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The hook wired into a REAL better-auth instance (in-memory database) and
// driven through its HTTP router. Only the I/O edges are TEST DOUBLES (…Mock):
// the posthog-node wrapper, Sentry and next/server's `after`.
const { captureServerEventMock, afterMock, captureExceptionMock } = vi.hoisted(
    () => ({
        captureServerEventMock: vi.fn(),
        afterMock: vi.fn(),
        captureExceptionMock: vi.fn(),
    }),
)
vi.mock('@/lib/analytics/posthogServer', () => ({
    captureServerEvent: captureServerEventMock,
}))
vi.mock('next/server', () => ({ after: afterMock }))
vi.mock('@sentry/nextjs', () => ({ captureException: captureExceptionMock }))

const ORIGIN = 'http://localhost:3000'

async function signUpAndTakeLink() {
    let link = ''
    const auth = betterAuth({
        baseURL: ORIGIN,
        secret: 'router-test-secret-router-test-secret-1234',
        database: memoryAdapter({
            user: [],
            session: [],
            account: [],
            verification: [],
        }),
        emailAndPassword: { enabled: true, requireEmailVerification: true },
        emailVerification: {
            sendOnSignUp: true,
            autoSignInAfterVerification: true,
            sendVerificationEmail: async ({ url }) => {
                link = url
            },
            afterEmailVerification: recordEmailVerified,
        },
        rateLimit: { enabled: false },
    })
    const response = await auth.handler(
        new Request(`${ORIGIN}/api/auth/sign-up/email`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: ORIGIN },
            body: JSON.stringify({
                email: 'shopper@example.com',
                password: 'Correct-horse-battery-9',
                name: 'Shopper',
            }),
        }),
    )
    expect(response.status).toBe(200)
    expect(link).toContain('/verify-email?token=')
    return { auth, open: () => auth.handler(new Request(link)) }
}

beforeEach(() => {
    captureServerEventMock.mockReset().mockResolvedValue(true)
    captureExceptionMock.mockReset()
    afterMock.mockReset().mockImplementation((work: () => unknown) => work())
})

describe('email_verified', () => {
    it('is not sent by the sign-up, and is sent once when the link is opened, also when it is opened twice', async () => {
        const { open } = await signUpAndTakeLink()
        expect(captureServerEventMock).not.toHaveBeenCalled()

        expect((await open()).status).toBeLessThan(400)
        await open()

        expect(captureServerEventMock).toHaveBeenCalledTimes(1)
        const event = captureServerEventMock.mock.calls[0]![0]
        expect(event).toMatchObject({
            event: 'email_verified',
            properties: { minutes_since_signup: 0 },
        })
        expect(event.uuid).toMatch(/^[0-9a-f-]{36}$/)
        expect(JSON.stringify(event)).not.toContain('shopper@example.com')
    })

    it('never fails the confirmation when the event cannot be scheduled', async () => {
        const { open } = await signUpAndTakeLink()
        afterMock.mockImplementation(() => {
            throw new Error('outside a request')
        })

        expect((await open()).status).toBeLessThan(400)
        expect(captureExceptionMock).toHaveBeenCalledTimes(1)
    })

    it('gives the same account the same event id', async () => {
        const user = { id: 'user-1', createdAt: new Date(Date.now() - 300_000) }
        await recordEmailVerified(user)
        await recordEmailVerified(user)

        const [first, second] = captureServerEventMock.mock.calls.map(c => c[0])
        expect(first.uuid).toBe(second.uuid)
        expect(first.properties).toEqual({ minutes_since_signup: 5 })
    })

    it('is wired into the live auth configuration', () => {
        const source = readFileSync(
            path.join(import.meta.dirname, '../../src/lib/auth/auth.ts'),
            'utf8',
        )
        expect(source).toContain('afterEmailVerification: recordEmailVerified')
    })
})
