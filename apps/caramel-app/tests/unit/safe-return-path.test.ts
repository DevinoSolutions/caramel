import { safeReturnPath } from '@/lib/auth/safeReturnPath'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('safeReturnPath', () => {
    it('returns / for undefined or null', () => {
        expect(safeReturnPath(undefined)).toBe('/')
        expect(safeReturnPath(null)).toBe('/')
        expect(safeReturnPath('')).toBe('/')
    })

    it('accepts a simple relative path', () => {
        expect(safeReturnPath('/profile')).toBe('/profile')
        expect(safeReturnPath('/coupons/amazon.com')).toBe(
            '/coupons/amazon.com',
        )
    })

    it('accepts paths with query strings', () => {
        expect(safeReturnPath('/coupons?page=2')).toBe('/coupons?page=2')
    })

    it('rejects absolute URLs (open redirect)', () => {
        expect(safeReturnPath('https://evil.com')).toBe('/')
        expect(safeReturnPath('http://evil.com/path')).toBe('/')
    })

    it('rejects protocol-relative URLs', () => {
        expect(safeReturnPath('//evil.com')).toBe('/')
        expect(safeReturnPath('//evil.com/path')).toBe('/')
    })

    it.each([
        '/.//evil.com',
        '/x/..//evil.com',
        '/%2e//evil.com',
        '/./%2E%2e//evil.com/path',
    ])('rejects %s, which the URL parser shortens to another site', path => {
        expect(safeReturnPath(path)).toBe('/')
    })

    it('keeps a dot path that stays on this site', () => {
        expect(safeReturnPath('/x/../coupons/nike.com')).toBe(
            '/coupons/nike.com',
        )
    })

    it('rejects scheme injection via colon', () => {
        expect(safeReturnPath('/javascript:alert(1)')).toBe('/')
    })

    it('rejects redirect loops to login/signup', () => {
        expect(safeReturnPath('/login')).toBe('/')
        expect(safeReturnPath('/login?next=/profile')).toBe('/')
        expect(safeReturnPath('/signup')).toBe('/')
    })

    it('trims whitespace', () => {
        expect(safeReturnPath('  /profile  ')).toBe('/profile')
    })

    it('rejects backslash smuggling (browsers normalise \\ to /)', () => {
        expect(safeReturnPath('/\\evil.com')).toBe('/')
        expect(safeReturnPath('/\\\\evil.com')).toBe('/')
    })

    it('rejects control characters (tab/newline URL smuggling)', () => {
        expect(safeReturnPath('/\tevil.com')).toBe('/')
        expect(safeReturnPath('/\nevil.com')).toBe('/')
        expect(safeReturnPath('/\revil.com')).toBe('/')
    })

    it('preserves hash fragments', () => {
        expect(safeReturnPath('/coupons#top')).toBe('/coupons#top')
    })
})

describe('pages that take ?next=', () => {
    it.each(['signup', 'verify', 'login'])(
        '%s passes on a string only: ?next=/a&next=/b arrives as a list',
        page => {
            const source = readFileSync(
                join(
                    import.meta.dirname,
                    `../../src/app/(auth)/${page}/page.tsx`,
                ),
                'utf8',
            )
            expect(source).toMatch(/typeof [\w.]*next === 'string'/)
        },
    )
})
