// @vitest-environment jsdom
import Login from '@/app/(auth)/login/page'
import SignupPageClient from '@/app/(auth)/signup/SignupPageClient'
import { verifiedReturnUrl } from '@/lib/auth/safeReturnPath'
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Somebody who came to sign up from a page (/signup?next=/coupons/nike.com)
// ended on the home page: neither the Google and Apple buttons nor the
// verification mail knew where they came from.

const { signUpEmail, social, getSession } = vi.hoisted(() => ({
    signUpEmail: vi.fn(async () => ({ error: { message: 'stop here' } })),
    social: vi.fn(async () => ({ error: null })),
    getSession: vi.fn(),
}))
vi.mock('@/lib/auth/client', () => ({
    signUp: { email: signUpEmail },
    signIn: { social },
    authClient: {},
}))
vi.mock('@/lib/auth/auth', () => ({ auth: { api: { getSession } } }))
vi.mock('@/lib/usePageIsReady', () => ({ usePageIsReady: () => true }))
vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('next/navigation', () => ({
    redirect: (url: string) => {
        throw new Error(`REDIRECT ${url}`)
    },
    useRouter: () => ({ push: vi.fn() }),
}))

const FROM = '/coupons/nike.com'
const BACK = '/login?verified=true&next=%2Fcoupons%2Fnike.com'

beforeEach(() => vi.clearAllMocks())
afterEach(cleanup)

describe('back to the page somebody signed up from', () => {
    it('the verification mail carries the page', async () => {
        render(<SignupPageClient returnPath={FROM} />)
        const type = (label: RegExp, value: string) =>
            fireEvent.change(screen.getByLabelText(label), {
                target: { value },
            })
        type(/nickname/i, 'robin')
        type(/^email/i, 'robin@example.com')
        type(/^password/i, 'Str0ng!pass')
        type(/confirm|again|re-type/i, 'Str0ng!pass')
        fireEvent.submit(screen.getByLabelText(/nickname/i).closest('form')!)

        await waitFor(() => expect(signUpEmail).toHaveBeenCalledTimes(1))
        expect(signUpEmail).toHaveBeenCalledWith(
            expect.objectContaining({ callbackURL: BACK }),
        )
    })

    it('the Google button carries the page', async () => {
        render(<SignupPageClient returnPath={FROM} />)
        fireEvent.click(screen.getByRole('button', { name: /Google/ }))
        await waitFor(() =>
            expect(social).toHaveBeenCalledWith({
                provider: 'google',
                callbackURL: FROM,
                errorCallbackURL: `/login?next=${encodeURIComponent(FROM)}`,
            }),
        )
    })

    it('the mail link goes on to the page once it has signed the visitor in', async () => {
        getSession.mockResolvedValue({ user: { id: 'u1' } })
        const visit = (params: Record<string, string>) =>
            Login({ searchParams: Promise.resolve(params) })

        await expect(visit({ verified: 'true', next: FROM })).rejects.toThrow(
            `REDIRECT ${FROM}`,
        )
        await expect(
            visit({ verified: 'true', next: 'https://evil.example/' }),
        ).rejects.toThrow('REDIRECT /profile?verified=true')
        await expect(visit({ verified: 'true' })).rejects.toThrow(
            'REDIRECT /profile?verified=true',
        )
    })

    it('an expired link stays on the sign-in page, which says so', async () => {
        getSession.mockResolvedValue({ user: { id: 'u1' } })
        await expect(
            Login({
                searchParams: Promise.resolve({
                    verified: 'true',
                    error: 'TOKEN_EXPIRED',
                    next: FROM,
                }),
            }),
        ).resolves.toBeTruthy()
        expect(getSession).not.toHaveBeenCalled()
    })

    it('without a page to go back to, the link is the plain one', () => {
        expect(verifiedReturnUrl('/')).toBe('/login?verified=true')
    })
})
