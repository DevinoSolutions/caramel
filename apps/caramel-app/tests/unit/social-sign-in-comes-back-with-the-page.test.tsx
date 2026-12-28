// @vitest-environment jsdom
import SocialSignIn from '@/components/auth/SocialSignIn'
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Both buttons, on both pages, name the address a cancelled sign-in returns to.

const { socialMock } = vi.hoisted(() => ({
    socialMock: vi.fn(async () => ({ error: null })),
}))
vi.mock('@/lib/auth/client', () => ({ signIn: { social: socialMock } }))
vi.mock('@/lib/analytics/signupIntent', () => ({ markSignupIntent: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

beforeEach(() => socialMock.mockClear())
afterEach(() => cleanup())

describe('SocialSignIn names where a cancelled sign-in comes back to', () => {
    for (const [verb, provider, label] of [
        ['Sign in', 'google', 'Sign in with Google'],
        ['Sign in', 'apple', 'Sign in with Apple'],
        ['Sign up', 'google', 'Sign up with Google'],
        ['Sign up', 'apple', 'Sign up with Apple'],
    ] as const) {
        it(`${label} keeps the page the visitor came from`, async () => {
            render(<SocialSignIn verb={verb} callbackURL="/coupons/nike.com" />)
            fireEvent.click(screen.getByRole('button', { name: label }))
            await waitFor(() =>
                expect(socialMock).toHaveBeenCalledWith({
                    provider,
                    callbackURL: '/coupons/nike.com',
                    errorCallbackURL: '/login?next=%2Fcoupons%2Fnike.com',
                }),
            )
        })
    }
})
