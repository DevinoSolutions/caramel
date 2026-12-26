// @vitest-environment jsdom
import SignupPageClient from '@/app/(auth)/signup/SignupPageClient'
import VerifyPageClient from '@/app/(auth)/verify/VerifyPageClient'
import ProfilePageClient from '@/app/profile/ProfilePageClient'
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// 2026-12-26, a sign-up walked through as a new customer: "Verify your email"
// did not say which address, did not mention spam and wanted the address typed
// again; the link in the mail then ended on the home page without a word.

const { signUpEmail, sendVerificationEmail } = vi.hoisted(() => ({
    signUpEmail: vi.fn(async () => ({ error: null })),
    sendVerificationEmail: vi.fn(async () => ({ error: null })),
}))
vi.mock('@/lib/auth/client', () => ({
    signUp: { email: signUpEmail },
    signIn: { social: vi.fn() },
    authClient: { sendVerificationEmail },
    useSession: () => ({ data: { user: { id: 'u1' } }, isPending: false }),
}))
vi.mock('@/lib/usePageIsReady', () => ({ usePageIsReady: () => true }))
vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: vi.fn() }))
vi.mock('sonner', () => ({
    toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}))
vi.mock('next/navigation', () => ({
    useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))
vi.mock('@/lib/profile/useProfileOverview', () => ({
    useProfileOverview: () => ({
        overview: null,
        status: 'loading',
        retry: vi.fn(),
        patchOverview: vi.fn(),
    }),
}))

class NoopIntersectionObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
        return []
    }
}

const ADDRESS = 'robin@example.com'
const KEY = 'caramel_verification_address'

beforeEach(() => {
    vi.clearAllMocks()
    window.sessionStorage.clear()
    vi.stubGlobal('IntersectionObserver', NoopIntersectionObserver)
})
afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    window.history.replaceState(null, '', '/')
})

describe('after signing up', () => {
    it('sign-up hands the address to the next page, and not in its web address', async () => {
        render(<SignupPageClient />)
        const type = (label: RegExp, value: string) =>
            fireEvent.change(screen.getByLabelText(label), {
                target: { value },
            })
        type(/nickname/i, 'robin')
        type(/^email/i, ' Robin@Example.com ')
        type(/^password/i, 'Str0ng!pass')
        type(/re-type/i, 'Str0ng!pass')
        fireEvent.submit(screen.getByLabelText(/nickname/i).closest('form')!)

        await waitFor(() =>
            expect(window.sessionStorage.getItem(KEY)).toBe(ADDRESS),
        )
        expect(window.location.href).not.toContain('robin')
    })

    it('the page names the address, mentions spam and sends again without typing', async () => {
        window.sessionStorage.setItem(KEY, ADDRESS)
        render(<VerifyPageClient signup="success" />)

        const shown = await screen.findByText(ADDRESS)
        // Masked in session recordings.
        expect(shown.className).toContain('ph-sensitive')
        expect(screen.getByText(/spam folder/i)).toBeTruthy()

        fireEvent.click(
            screen.getByRole('button', { name: 'Send another email' }),
        )
        await waitFor(() =>
            expect(sendVerificationEmail).toHaveBeenCalledWith({
                email: ADDRESS,
                callbackURL: '/login?verified=true',
            }),
        )
    })

    it('without a known address the page still works and asks for it', () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('site data blocked')
        })
        render(<VerifyPageClient signup="success" />)

        expect(screen.getByText(/if\s+this email\s+is new/i)).toBeTruthy()
        expect(screen.getByLabelText<HTMLInputElement>('Email').value).toBe('')
    })
})

describe('the account page after the link in the mail', () => {
    it('says that it worked, once', async () => {
        window.history.replaceState(null, '', '/profile?verified=true')
        render(<ProfilePageClient />)

        const line = await screen.findByText(/email is verified/i)
        expect(line.textContent).toMatch(/you are signed\s+in/i)
        expect(window.location.search).toBe('')
    })

    it('says nothing on an ordinary visit', () => {
        window.history.replaceState(null, '', '/profile')
        render(<ProfilePageClient />)
        expect(screen.queryByText(/email is verified/i)).toBeNull()
    })
})
