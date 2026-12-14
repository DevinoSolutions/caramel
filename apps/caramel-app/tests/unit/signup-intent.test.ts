// @vitest-environment jsdom
import {
    markSignupIntent,
    parseSignupIntent,
    serializeSignupIntentCookie,
    SIGNUP_INTENT_COOKIE_NAME,
    SIGNUP_INTENT_MAX_AGE_SECONDS,
} from '@/lib/analytics/signupIntent'
import * as Sentry from '@sentry/nextjs'
import { afterEach, describe, expect, it, vi } from 'vitest'

// TEST DOUBLE: Sentry, so a reported failure can be observed.
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.mocked(Sentry.captureException).mockClear()
    document.cookie = `${SIGNUP_INTENT_COOKIE_NAME}=; Path=/; Max-Age=0`
})

const ID = '3f2b8c1e-5a47-4d6b-9e10-7c2d4a8b9f01'

describe('signup intent cookie', () => {
    it('serialises name, method.id, path, a 2 hour life and SameSite=Lax', () => {
        expect(serializeSignupIntentCookie({ method: 'google', id: ID })).toBe(
            `cm_signup_intent=google.${ID}; Path=/; Max-Age=7200; SameSite=Lax`,
        )
        expect(SIGNUP_INTENT_MAX_AGE_SECONDS).toBe(7200)
    })

    it('parses method and id out of a cookie string, among other cookies', () => {
        expect(
            parseSignupIntent(
                `a=1; cm_signup_intent=apple.${ID}; cm_ft=%7B%7D`,
            ),
        ).toEqual({ method: 'apple', id: ID })
    })

    it('lower-cases the id so the same click is always the same identity', () => {
        expect(
            parseSignupIntent(`cm_signup_intent=google.${ID.toUpperCase()}`),
        ).toEqual({ method: 'google', id: ID })
    })

    it.each([
        ['absent', 'a=1'],
        ['empty', 'cm_signup_intent='],
        ['the old method-only value', 'cm_signup_intent=google'],
        ['unknown method', `cm_signup_intent=github.${ID}`],
        ['an id that is not a UUID', 'cm_signup_intent=google.not-a-uuid'],
        ['null header', null],
        ['undefined header', undefined],
    ])('%s -> null', (_label, header) => {
        expect(parseSignupIntent(header)).toBeNull()
    })

    it('markSignupIntent writes a fresh id per click that the parser (and so the server) reads back', () => {
        markSignupIntent('google')
        const first = parseSignupIntent(document.cookie)
        expect(first?.method).toBe('google')
        markSignupIntent('google')
        const second = parseSignupIntent(document.cookie)
        expect(second?.id).not.toBe(first?.id)
    })

    it('still records an intent where crypto.randomUUID does not exist (Safari < 15.4, plain http)', () => {
        const getRandomValues = crypto.getRandomValues.bind(crypto)
        vi.stubGlobal('crypto', { getRandomValues })

        markSignupIntent('apple')

        const intent = parseSignupIntent(document.cookie)
        expect(intent?.method).toBe('apple')
        // A version-4, RFC 4122 variant id.
        expect(intent?.id).toMatch(
            /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        )
        expect(Sentry.captureException).not.toHaveBeenCalled()
    })

    it('never throws into the sign-up click: a failure is reported and the click goes on', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.stubGlobal('crypto', {
            getRandomValues: () => {
                throw new Error('no entropy')
            },
        })

        expect(() => markSignupIntent('google')).not.toThrow()

        expect(parseSignupIntent(document.cookie)).toBeNull()
        expect(Sentry.captureException).toHaveBeenCalledWith(
            expect.any(Error),
            expect.objectContaining({
                tags: { operation: 'signup_intent', step: 'mark' },
            }),
        )
    })
})
