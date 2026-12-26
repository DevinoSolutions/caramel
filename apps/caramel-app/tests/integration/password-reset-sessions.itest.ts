import { POST as extensionLogin } from '@/app/api/extension/login/route'
import { GET as extensionMe } from '@/app/api/extension/me/route'
import { POST as extensionSession } from '@/app/api/extension/session/route'
import { auth } from '@/lib/auth/auth'
import prisma from '@/lib/prisma'
import { NextRequest } from 'next/server'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// T-27403: a password reset signs the account out everywhere, on the REAL
// better-auth instance (src/lib/auth/auth.ts) and a live Postgres. Two sessions
// of one person, a browser cookie and an extension bearer, are both working
// before the reset and both dead after it, at once: the browser presents every
// cookie it was given, and cannot get a new extension session either.
//
// Two things must NOT end with it: another person's session, and a connected AI
// assistant, whose refresh token is unbound from website sessions on purpose
// (src/lib/auth/oauthRefreshGuard.ts).
const UNIQUE = `t27403-${Date.now()}`
const EMAIL = `reset-sessions-itest-${UNIQUE}@example.com`
const OTHER_EMAIL = `reset-sessions-itest-other-${UNIQUE}@example.com`
const OLD_PASSWORD = 'Old@password12345'
const NEW_PASSWORD = 'New@password12345'
const ORIGIN = 'http://localhost:28000'
const userIds: string[] = []

async function createPerson(email: string): Promise<string> {
    const context = await auth.$context
    const user = await prisma.user.create({
        data: { name: 'Reset Sessions Itest', email, emailVerified: true },
    })
    userIds.push(user.id)
    await prisma.account.create({
        data: {
            userId: user.id,
            providerId: 'credential',
            accountId: user.id,
            password: await context.password.hash(OLD_PASSWORD),
        },
    })
    return user.id
}

/** A browser: signs in on the website and keeps EVERY cookie it is given. */
async function signInOnTheWebsite(email: string, password: string) {
    const { headers } = await auth.api.signInEmail({
        body: { email, password },
        returnHeaders: true,
    })
    const cookie = headers
        .getSetCookie()
        .map(value => value.split(';')[0])
        .join('; ')
    if (!cookie.includes('session_token='))
        throw new Error('a website sign-in sets its session cookie')
    return {
        session: () =>
            auth.api.getSession({ headers: new Headers({ cookie }) }),
        /** What a signed-in page asks for when the extension has no session. */
        newExtensionSession: async () =>
            (
                await extensionSession(
                    new NextRequest(`${ORIGIN}/api/extension/session`, {
                        method: 'POST',
                        headers: {
                            cookie,
                            origin: ORIGIN,
                            host: new URL(ORIGIN).host,
                        },
                    }),
                )
            ).status,
    }
}

/** Another device: signs in through the extension's own route, keeps the bearer. */
async function signInInTheExtension(email: string, password: string) {
    const res = await extensionLogin(
        new NextRequest(`${ORIGIN}/api/extension/login`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email, password }),
        }),
    )
    expect(res.status).toBe(200)
    const { token } = (await res.json()) as { token: string }
    return async () =>
        (
            await extensionMe(
                new NextRequest(`${ORIGIN}/api/extension/me`, {
                    headers: { authorization: `Bearer ${token}` },
                }),
            )
        ).status
}

/** What the emailed link carries: the one-time key better-auth looks up. */
async function resetPassword(userId: string, newPassword: string) {
    const token = randomUUID()
    await prisma.verification.create({
        data: {
            identifier: `reset-password:${token}`,
            value: userId,
            expiresAt: new Date(Date.now() + 60_000),
        },
    })
    await auth.api.resetPassword({ body: { token, newPassword } })
}

let userId: string

beforeAll(async () => {
    userId = await createPerson(EMAIL)
    await createPerson(OTHER_EMAIL)
})

afterAll(async () => {
    const where = { userId: { in: userIds } }
    await prisma.oauthRefreshToken.deleteMany({ where })
    await prisma.verification.deleteMany({
        where: { value: { in: userIds } },
    })
    await prisma.session.deleteMany({ where })
    await prisma.account.deleteMany({ where })
    await prisma.user.deleteMany({ where: { id: { in: userIds } } })
})

describe('a password reset ends every session of that account (T-27403)', () => {
    it('signs out the website and the extension, and only the new password signs in again', async () => {
        const website = await signInOnTheWebsite(EMAIL, OLD_PASSWORD)
        const extension = await signInInTheExtension(EMAIL, OLD_PASSWORD)
        const somebodyElse = await signInInTheExtension(
            OTHER_EMAIL,
            OLD_PASSWORD,
        )
        const assistant = await prisma.oauthRefreshToken.create({
            data: {
                token: `itest-${UNIQUE}`,
                clientId: 'itest-client',
                userId,
                expiresAt: new Date(Date.now() + 86_400_000),
            },
        })
        expect((await website.session())?.user.id).toBe(userId)
        expect(await website.newExtensionSession()).toBe(200)
        expect(await extension()).toBe(200)

        await resetPassword(userId, NEW_PASSWORD)

        expect(await website.session()).toBeNull()
        expect(await website.newExtensionSession()).toBe(401)
        expect(await extension()).toBe(401)
        expect(await prisma.session.count({ where: { userId } })).toBe(0)

        expect(await somebodyElse()).toBe(200)
        expect(
            (
                await prisma.oauthRefreshToken.findUnique({
                    where: { id: assistant.id },
                })
            )?.revoked,
        ).toBeNull()

        await expect(signInOnTheWebsite(EMAIL, OLD_PASSWORD)).rejects.toThrow()
        const again = await signInInTheExtension(EMAIL, NEW_PASSWORD)
        expect(await again()).toBe(200)
    })
})
