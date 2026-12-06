// src/lib/auth/oauthRefreshGuard.ts
//
// A stale refresh token is refused alone; it never takes the refresh family
// with it. And an agent's refresh token does not end with the website session.
//
// WHY. One person runs many Claude Code sessions that share ONE token file.
// When the access token expires, several sessions refresh at once; a session
// that wakes up later presents a refresh token another session already
// rotated. The provider's stock answer to a rotated token presented AFTER the
// reuse interval is `invalidateRefreshFamily`: every refresh and access token
// this (client, user) holds is deleted, so every session must reconnect. That
// is right for a thief and wrong for a stale file.
//
// THE RULE. On `/oauth2/token` with `grant_type=refresh_token`, and on
// `/oauth2/revoke`, look the presented token up first. If its row is already
// revoked (rotated, or revoked on purpose) and is NOT inside the reuse
// interval, answer this one request with `400 invalid_grant` before the
// provider runs. The newest token of the family keeps working. Inside the
// interval the provider's native `refreshTokenReuseInterval` replays the
// stored response, so the guard leaves that case to it. Explicit revocation
// (Disconnect, consent delete, account delete) is untouched: a revoked token
// still cannot refresh.
//
// SECOND HALF: `detachRefreshTokenFromSession`. In oauth-provider 1.7.29 a
// refresh token WITHOUT `offline_access` is session-bound when its row carries
// a sessionId or an authorizationCodeId (resource-challenge isSessionBound
// RefreshToken): it is revoked when the web session is deleted and refused
// once the session has expired. An agent connection must not end because
// someone signed out of the website, so after a token is issued its refresh
// row is unbound (sessionId and authorizationCodeId = null). Scopes are not
// touched; every later rotation copies the empty binding forward. MCP calls
// never consult the web session (principal.ts checks the live consent row).
import * as Sentry from '@sentry/nextjs'
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { createHash } from 'node:crypto'

const REFRESH_TOKEN_PATH = '/oauth2/token'
const REVOKE_PATH = '/oauth2/revoke'

/** Seconds a rotated refresh token may be replayed (native stored-response replay). */
export const REFRESH_TOKEN_REUSE_INTERVAL_SECONDS = 120

/** The provider's default `storeTokens: 'hashed'`: SHA-256, unpadded base64url. */
export function hashOauthToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('base64url')
}

/** The columns of an `oauthRefreshToken` row this guard reads. */
export type RefreshTokenRow = {
    revoked?: Date | string | null
    rotatedAt?: Date | string | null
    rotationReplayExpiresAt?: Date | string | null
} | null

function asRecord(value: unknown): Record<string, unknown> | null {
    return typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>)
        : null
}

function nonEmptyString(value: unknown): string | null {
    return typeof value === 'string' && value.length > 0 ? value : null
}

/** The refresh token a request presents (grant or revoke), or null. */
export function presentedRefreshToken(
    path: string,
    body: unknown,
): { kind: 'grant' | 'revoke'; token: string } | null {
    const record = asRecord(body)
    if (record === null) return null
    if (path === REFRESH_TOKEN_PATH) {
        if (record.grant_type !== 'refresh_token') return null
        const token = nonEmptyString(record.refresh_token)
        return token === null ? null : { kind: 'grant', token }
    }
    if (path === REVOKE_PATH) {
        const token = nonEmptyString(record.token)
        return token === null ? null : { kind: 'revoke', token }
    }
    return null
}

function asTime(value: Date | string | null | undefined): number | null {
    if (value === null || value === undefined) return null
    const time = new Date(value).getTime()
    return Number.isNaN(time) ? null : time
}

/**
 * The guard and the provider each read the clock, so a replay a hair inside the window for the guard
 * can be a hair outside it for the provider, which then wipes the family. The guard therefore
 * treats the window as closed this many ms early: such a replay is refused alone (invalid_grant).
 */
export const REPLAY_CLOCK_MARGIN_MS = 5_000

/** The provider's test (rotated, replay window still open), shrunk by REPLAY_CLOCK_MARGIN_MS. */
export function isInsideReuseInterval(
    row: NonNullable<RefreshTokenRow>,
    nowMs: number,
): boolean {
    const expires = asTime(row.rotationReplayExpiresAt)
    return (
        asTime(row.rotatedAt) !== null &&
        expires !== null &&
        expires - REPLAY_CLOCK_MARGIN_MS >= nowMs
    )
}

/**
 * Throws `invalid_grant` (grant) or `invalid_request` (revoke) for a revoked
 * refresh token outside the reuse interval, so the provider never reaches its
 * family teardown. Everything else, and an unknown token, passes untouched.
 */
export async function refuseStaleRefreshReplay(input: {
    path: string
    body: unknown
    findRow: (storedToken: string) => Promise<RefreshTokenRow>
    now?: () => number
}): Promise<void> {
    const presented = presentedRefreshToken(input.path, input.body)
    if (presented === null) return
    const row = await input.findRow(hashOauthToken(presented.token))
    if (row === null || asTime(row.revoked) === null) return
    const nowMs = (input.now ?? Date.now)()
    if (presented.kind === 'grant') {
        if (isInsideReuseInterval(row, nowMs)) return
        throw new APIError('BAD_REQUEST', {
            error: 'invalid_grant',
            error_description: 'invalid refresh token',
        })
    }
    throw new APIError('BAD_REQUEST', {
        error: 'invalid_request',
        error_description: 'refresh token revoked',
    })
}

/** What the token endpoint answered: the new refresh token, or null. */
function issuedRefreshToken(path: string, returned: unknown): string | null {
    if (path !== REFRESH_TOKEN_PATH) return null
    const record = asRecord(returned)
    if (record === null || 'statusCode' in record || returned instanceof Error)
        return null
    return nonEmptyString(record.refresh_token)
}

/**
 * Unbinds the refresh row the token endpoint just issued from its web session.
 * Never throws: the exchange the client waits on must not fail because of it.
 */
export async function detachRefreshTokenFromSession(input: {
    path: string
    returned: unknown
    detach: (storedToken: string) => Promise<void>
    report: (err: unknown) => void
}): Promise<void> {
    const token = issuedRefreshToken(input.path, input.returned)
    if (token === null) return
    try {
        await input.detach(hashOauthToken(token))
    } catch (err) {
        input.report(err)
    }
}

/** Better Auth plugin wiring the two halves. Mount it next to oauthProvider(). */
export function oauthRefreshGuard() {
    return {
        id: 'caramel-oauth-refresh-guard',
        hooks: {
            before: [
                {
                    matcher: context =>
                        context.path === REFRESH_TOKEN_PATH ||
                        context.path === REVOKE_PATH,
                    handler: createAuthMiddleware(async context => {
                        await refuseStaleRefreshReplay({
                            path: context.path,
                            body: context.body,
                            findRow: storedToken =>
                                context.context.adapter.findOne({
                                    model: 'oauthRefreshToken',
                                    where: [
                                        { field: 'token', value: storedToken },
                                    ],
                                }),
                        })
                    }),
                },
            ],
            after: [
                {
                    matcher: context => context.path === REFRESH_TOKEN_PATH,
                    handler: createAuthMiddleware(async context => {
                        await detachRefreshTokenFromSession({
                            path: context.path,
                            returned: (
                                context.context as { returned?: unknown }
                            ).returned,
                            detach: async storedToken => {
                                await context.context.adapter.updateMany({
                                    model: 'oauthRefreshToken',
                                    where: [
                                        { field: 'token', value: storedToken },
                                    ],
                                    update: {
                                        sessionId: null,
                                        authorizationCodeId: null,
                                    },
                                })
                            },
                            report: err =>
                                Sentry.captureException(err, {
                                    tags: { surface: 'oauth-refresh-detach' },
                                }),
                        })
                    }),
                },
            ],
        },
    } satisfies BetterAuthPlugin
}
