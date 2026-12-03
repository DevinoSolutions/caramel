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

describe('signup intent cookie', () => {
    it('serialises name, method, path, a 30 minute life and SameSite=Lax', () => {
        expect(serializeSignupIntentCookie('google')).toBe(
            `cm_signup_intent=google; Path=/; Max-Age=${SIGNUP_INTENT_MAX_AGE_SECONDS}; SameSite=Lax`,
        )
        expect(SIGNUP_INTENT_MAX_AGE_SECONDS).toBe(1800)
    })

    it('parses a known method out of a cookie string, among other cookies', () => {
        expect(
            parseSignupIntent('a=1; cm_signup_intent=apple; cm_ft=%7B%7D'),
        ).toBe('apple')
    })

    it.each([
        ['absent', 'a=1'],
        ['empty', 'cm_signup_intent='],
        ['unknown method', 'cm_signup_intent=github'],
        ['null header', null],
        ['undefined header', undefined],
    ])('%s -> null', (_label, header) => {
        expect(parseSignupIntent(header)).toBeNull()
    })

    it('markSignupIntent writes a cookie the parser (and so the server) reads back', () => {
        markSignupIntent('google')
        expect(parseSignupIntent(document.cookie)).toBe('google')
    })
})
