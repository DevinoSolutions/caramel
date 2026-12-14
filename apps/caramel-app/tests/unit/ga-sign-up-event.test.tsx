// @vitest-environment jsdom
import {
    flushPendingGaSignUp,
    GA_SIGN_UP_COOKIE_NAME,
    parseGaSignUpCookie,
} from '@/lib/analytics/gaSignUp'
import GaSignUpEvent, {
    GA_SIGN_UP_MAX_RETRIES,
    GA_SIGN_UP_RETRY_MS,
} from '@/lib/analytics/GaSignUpEvent'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The browser half of the GA4 `sign_up` hand-off: the server sets
// `cm_ga_signup=<method>` on the response that created the account
// (signup-started-auth-router.test.ts covers that half); the browser sends the
// event once and clears the cookie. `window.gtag` here is a TEST DOUBLE
// (gtagMock), standing in for the function providers.tsx's GA init defines.

vi.mock('next/navigation', () => ({ usePathname: () => '/verify' }))

const gtagMock = vi.fn()

function setPending(value: string) {
    document.cookie = `${GA_SIGN_UP_COOKIE_NAME}=${value}; Path=/`
}

function pendingCookie() {
    return document.cookie
        .split(';')
        .map(part => part.trim())
        .find(part => part.startsWith(`${GA_SIGN_UP_COOKIE_NAME}=`))
}

function signUpEvents() {
    return gtagMock.mock.calls.filter(
        call => call[0] === 'event' && call[1] === 'sign_up',
    )
}

beforeEach(() => {
    gtagMock.mockReset()
    window.gtag = gtagMock as unknown as Gtag.Gtag
    document.cookie = `${GA_SIGN_UP_COOKIE_NAME}=; Path=/; Max-Age=0`
})

afterEach(() => {
    cleanup()
    vi.useRealTimers()
    delete (window as { gtag?: unknown }).gtag
})

describe('parseGaSignUpCookie', () => {
    it('reads the method among other cookies', () => {
        expect(
            parseGaSignUpCookie(`a=1; ${GA_SIGN_UP_COOKIE_NAME}=apple; b=2`),
        ).toBe('apple')
    })

    it('rejects anything that is not a known method', () => {
        expect(
            parseGaSignUpCookie(
                `${GA_SIGN_UP_COOKIE_NAME}=someone@example.com`,
            ),
        ).toBeNull()
        expect(parseGaSignUpCookie(null)).toBeNull()
    })
})

describe('flushPendingGaSignUp', () => {
    it('sends sign_up with the method only, clears the cookie first, and never sends twice (refresh / second tab)', () => {
        setPending('google')

        expect(flushPendingGaSignUp()).toBe('sent')
        expect(signUpEvents()).toEqual([
            ['event', 'sign_up', { method: 'google' }],
        ])
        expect(pendingCookie()).toBeUndefined()

        expect(flushPendingGaSignUp()).toBe('none')
        expect(signUpEvents()).toHaveLength(1)
    })

    it('without a pending sign-up (an existing user logging in) sends nothing', () => {
        expect(flushPendingGaSignUp()).toBe('none')
        expect(gtagMock).not.toHaveBeenCalled()
    })

    it('a malformed value is cleared and nothing is sent', () => {
        setPending('bogus')
        expect(flushPendingGaSignUp()).toBe('none')
        expect(gtagMock).not.toHaveBeenCalled()
        expect(pendingCookie()).toBeUndefined()
    })

    it('while GA is not loaded it is a no-op that keeps the cookie for later', () => {
        delete (window as { gtag?: unknown }).gtag
        setPending('email')
        expect(flushPendingGaSignUp()).toBe('waiting')
        expect(pendingCookie()).toBe(`${GA_SIGN_UP_COOKIE_NAME}=email`)
    })
})

describe('<GaSignUpEvent />', () => {
    it('sends the pending sign_up on mount', () => {
        setPending('email')
        render(<GaSignUpEvent />)
        expect(signUpEvents()).toEqual([
            ['event', 'sign_up', { method: 'email' }],
        ])
    })

    it('waits for the GA init script when gtag is not defined yet, then sends once', () => {
        vi.useFakeTimers()
        delete (window as { gtag?: unknown }).gtag
        setPending('apple')
        render(<GaSignUpEvent />)
        expect(gtagMock).not.toHaveBeenCalled()

        window.gtag = gtagMock as unknown as Gtag.Gtag
        vi.advanceTimersByTime(GA_SIGN_UP_RETRY_MS * 3)
        expect(signUpEvents()).toEqual([
            ['event', 'sign_up', { method: 'apple' }],
        ])
    })

    it('gives up (sends nothing) when GA never loads', () => {
        vi.useFakeTimers()
        delete (window as { gtag?: unknown }).gtag
        setPending('apple')
        render(<GaSignUpEvent />)
        vi.advanceTimersByTime(
            GA_SIGN_UP_RETRY_MS * (GA_SIGN_UP_MAX_RETRIES + 5),
        )
        expect(vi.getTimerCount()).toBe(0)
        expect(gtagMock).not.toHaveBeenCalled()
    })
})
