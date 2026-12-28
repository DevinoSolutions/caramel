import { failedSignInPath } from '@/components/auth/SocialSignIn'
import { safeReturnPath } from '@/lib/auth/safeReturnPath'
import { oauthAuthorizeContinuation } from '@/lib/mcp/authorizeContinuation'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { describe, expect, it, vi } from 'vitest'

// Somebody came to sign in from a coupon page, or to connect ChatGPT or Claude,
// pressed Google and then Cancel. Better Auth itself is run here, so the address
// it really sends them back to is the one that is read.

vi.mock('@/lib/auth/client', () => ({ signIn: { social: vi.fn() } }))

const SITE = 'https://caramel.test'

async function cancelAtGoogle(callbackURL: string): Promise<URL> {
    const auth = betterAuth({
        baseURL: SITE,
        secret: 'a-made-up-secret-that-is-long-enough-for-a-test',
        database: memoryAdapter({
            user: [],
            session: [],
            account: [],
            verification: [],
        }),
        socialProviders: {
            google: { clientId: 'made-up', clientSecret: 'made-up' },
        },
        onAPIError: { errorURL: '/login' },
    })
    const started = await auth.handler(
        new Request(`${SITE}/api/auth/sign-in/social`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: SITE },
            body: JSON.stringify({
                provider: 'google',
                callbackURL,
                errorCallbackURL: failedSignInPath(callbackURL),
            }),
        }),
    )
    expect(started.status).toBe(200)
    const { url } = (await started.json()) as { url: string }
    const state = new URL(url).searchParams.get('state') ?? ''
    const cookie = started.headers
        .getSetCookie()
        .map(c => c.split(';')[0])
        .join('; ')
    const back = await auth.handler(
        new Request(
            `${SITE}/api/auth/callback/google?error=access_denied&state=${encodeURIComponent(state)}`,
            { headers: { cookie } },
        ),
    )
    return new URL(back.headers.get('location') ?? '', SITE)
}

/** What login/page.tsx makes of the address: where the next try leads. */
function nextTryLeadsTo(landing: URL): string {
    const params = Object.fromEntries(landing.searchParams)
    return oauthAuthorizeContinuation(params) ?? safeReturnPath(params.next)
}

describe('a cancelled Google sign-in', () => {
    it('comes back to the sign-in page, which says so and still knows the coupon page', async () => {
        const landing = await cancelAtGoogle('/coupons/nike.com?sort=new')
        expect(landing.pathname).toBe('/login')
        expect(landing.searchParams.get('error')).toBe('access_denied')
        expect(nextTryLeadsTo(landing)).toBe('/coupons/nike.com?sort=new')
    })

    it('keeps the request of an AI app that was being connected, unchanged', async () => {
        const authorize = oauthAuthorizeContinuation({
            response_type: 'code',
            client_id: 'client-abc',
            redirect_uri: 'https://assistant.test/callback?a=1&b=2',
            scope: 'openid caramel:read caramel:write',
            state: "s1~(odd)'*!",
            prompt: 'consent',
            exp: '1',
            sig: 'x+/=',
        })
        if (!authorize) throw new Error('not an authorize request')
        const landing = await cancelAtGoogle(authorize)
        const again = new URL(nextTryLeadsTo(landing), SITE)
        const first = new URL(authorize, SITE)
        expect(again.pathname).toBe(first.pathname)
        expect([...again.searchParams]).toEqual([...first.searchParams])
        expect(again.searchParams.has('error')).toBe(false)
    })

    it('stays a plain sign-in page for somebody who came from nowhere in particular', async () => {
        const landing = await cancelAtGoogle('/')
        expect(landing.pathname).toBe('/login')
        expect(landing.searchParams.has('next')).toBe(false)
        expect(nextTryLeadsTo(landing)).toBe('/')
    })
})
