import { describe, expect, it, vi } from 'vitest'

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }))

import {
    REFRESH_TOKEN_REUSE_INTERVAL_SECONDS,
    detachRefreshTokenFromSession,
    hashOauthToken,
    isInsideReuseInterval,
    oauthRefreshGuard,
    presentedRefreshToken,
    refuseStaleRefreshReplay,
    type RefreshTokenRow,
} from '@/lib/auth/oauthRefreshGuard'
import {
    ACCESS_TOKEN_TTL_SECONDS,
    REFRESH_TOKEN_TTL_SECONDS,
} from '@/lib/mcp/oauthConfig'

const NOW = Date.parse('2026-12-05T12:00:00Z')
const ago = (seconds: number) => new Date(NOW - seconds * 1000)
const ahead = (seconds: number) => new Date(NOW + seconds * 1000)

const rotatedRow = (rotatedSecondsAgo: number): RefreshTokenRow => ({
    revoked: ago(rotatedSecondsAgo),
    rotatedAt: ago(rotatedSecondsAgo),
    rotationReplayExpiresAt: ahead(120 - rotatedSecondsAgo),
})

function lookup(row: RefreshTokenRow) {
    const asked: string[] = []
    return {
        asked,
        findRow: async (stored: string) => {
            asked.push(stored)
            return row
        },
    }
}

const grantBody = {
    grant_type: 'refresh_token',
    refresh_token: 'rt-old',
    client_id: 'c1',
}

describe('refresh token reuse guard', () => {
    it('issues 30-day access, 365-day sliding refresh and gives a rotated token 120 seconds of reuse grace', () => {
        expect(ACCESS_TOKEN_TTL_SECONDS).toBe(2_592_000)
        expect(REFRESH_TOKEN_TTL_SECONDS).toBe(31_536_000)
        expect(REFRESH_TOKEN_REUSE_INTERVAL_SECONDS).toBe(120)
    })

    it('refuses a rotated token presented after the grace with invalid_grant, looked up by its hash', async () => {
        const { asked, findRow } = lookup(rotatedRow(121))
        await expect(
            refuseStaleRefreshReplay({
                path: '/oauth2/token',
                body: grantBody,
                findRow,
                now: () => NOW,
            }),
        ).rejects.toMatchObject({
            statusCode: 400,
            body: { error: 'invalid_grant' },
        })
        expect(asked).toEqual([hashOauthToken('rt-old')])
    })

    it('leaves a rotated token inside the grace to the provider stored-response replay', async () => {
        const { findRow } = lookup(rotatedRow(30))
        await expect(
            refuseStaleRefreshReplay({
                path: '/oauth2/token',
                body: grantBody,
                findRow,
                now: () => NOW,
            }),
        ).resolves.toBeUndefined()
        expect(
            isInsideReuseInterval(
                rotatedRow(114) as NonNullable<RefreshTokenRow>,
                NOW,
            ),
        ).toBe(true)
        // inside the provider's window but within the clock margin: refused alone
        expect(
            isInsideReuseInterval(
                rotatedRow(117) as NonNullable<RefreshTokenRow>,
                NOW,
            ),
        ).toBe(false)
        expect(
            isInsideReuseInterval(
                rotatedRow(121) as NonNullable<RefreshTokenRow>,
                NOW,
            ),
        ).toBe(false)
    })

    it('lets the newest token (not revoked) and unknown tokens through', async () => {
        await expect(
            refuseStaleRefreshReplay({
                path: '/oauth2/token',
                body: grantBody,
                findRow: lookup({
                    revoked: null,
                    rotatedAt: null,
                    rotationReplayExpiresAt: null,
                }).findRow,
            }),
        ).resolves.toBeUndefined()
        await expect(
            refuseStaleRefreshReplay({
                path: '/oauth2/token',
                body: grantBody,
                findRow: lookup(null).findRow,
            }),
        ).resolves.toBeUndefined()
    })

    it('still refuses a token revoked on purpose', async () => {
        const { findRow } = lookup({
            revoked: ago(5000),
            rotatedAt: null,
            rotationReplayExpiresAt: null,
        })
        await expect(
            refuseStaleRefreshReplay({
                path: '/oauth2/token',
                body: grantBody,
                findRow,
                now: () => NOW,
            }),
        ).rejects.toMatchObject({
            statusCode: 400,
            body: { error: 'invalid_grant' },
        })
    })

    it('revoking an already-rotated token revokes nothing else; revoking a live token reaches the provider', async () => {
        await expect(
            refuseStaleRefreshReplay({
                path: '/oauth2/revoke',
                body: { token: 'rt-old' },
                findRow: lookup(rotatedRow(500)).findRow,
                now: () => NOW,
            }),
        ).rejects.toMatchObject({ statusCode: 400 })
        await expect(
            refuseStaleRefreshReplay({
                path: '/oauth2/revoke',
                body: { token: 'rt-live' },
                findRow: lookup({ revoked: null }).findRow,
            }),
        ).resolves.toBeUndefined()
    })

    it('does not look at other endpoints or grants', async () => {
        const { asked, findRow } = lookup(rotatedRow(500))
        await refuseStaleRefreshReplay({
            path: '/oauth2/token',
            body: { grant_type: 'authorization_code', code: 'x' },
            findRow,
        })
        await refuseStaleRefreshReplay({
            path: '/sign-in/email',
            body: grantBody,
            findRow,
        })
        expect(asked).toEqual([])
        expect(presentedRefreshToken('/oauth2/token', null)).toBeNull()
    })

    it('unbinds an issued refresh token from its web session and reports, not throws, on failure', async () => {
        const detached: string[] = []
        const reported: unknown[] = []
        await detachRefreshTokenFromSession({
            path: '/oauth2/token',
            returned: { access_token: 'a', refresh_token: 'rt-new' },
            detach: async stored => {
                detached.push(stored)
            },
            report: e => reported.push(e),
        })
        expect(detached).toEqual([hashOauthToken('rt-new')])
        await detachRefreshTokenFromSession({
            path: '/oauth2/token',
            returned: { access_token: 'a', refresh_token: 'rt-new' },
            detach: async () => {
                throw new Error('db down')
            },
            report: e => reported.push(e),
        })
        expect(reported).toHaveLength(1)
        await detachRefreshTokenFromSession({
            path: '/oauth2/token',
            returned: { statusCode: 400 },
            detach: async () => {
                throw new Error('nothing was issued')
            },
            report: () => {
                throw new Error('nothing was issued')
            },
        })
    })

    it('is mounted on the token and revoke endpoints, and detaches after the token endpoint only', () => {
        const { hooks } = oauthRefreshGuard()
        const ctx = (path: string) => ({ path }) as never
        const [before] = hooks.before
        const [after] = hooks.after
        expect(before.matcher(ctx('/oauth2/token'))).toBe(true)
        expect(before.matcher(ctx('/oauth2/revoke'))).toBe(true)
        expect(before.matcher(ctx('/oauth2/authorize'))).toBe(false)
        expect(after.matcher(ctx('/oauth2/token'))).toBe(true)
        expect(after.matcher(ctx('/oauth2/revoke'))).toBe(false)
    })
})
