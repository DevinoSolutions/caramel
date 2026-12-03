// @vitest-environment jsdom
import {
    markSignupIntent,
    parseSignupIntent,
    serializeSignupIntentCookie,
    SIGNUP_INTENT_COOKIE_NAME,
    SIGNUP_INTENT_MAX_AGE_SECONDS,
} from '@/lib/analytics/signupIntent'
import { afterEach, describe, expect, it } from 'vitest'

afterEach(() => {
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
})
