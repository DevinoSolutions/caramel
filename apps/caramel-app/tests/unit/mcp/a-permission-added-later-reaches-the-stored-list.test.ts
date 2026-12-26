import { oauthProvider } from '@better-auth/oauth-provider'
import { betterAuth } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { jwt } from 'better-auth/plugins'
import { describe, expect, it, vi } from 'vitest'

// The sign-in library keeps the MCP permission list in the database and by
// default writes it only at the very first start. A permission added to the
// code later then never reaches a connection, although the person allowed it
// (108 uNotes connections were stuck on "read" that way, found 2026-12-26).
// Here: Caramel's own provider options, started on a list from the past.

vi.mock('@/lib/prisma', () => ({ default: {} }))

import { auth } from '@/lib/auth/auth'
import { MCP_RESOURCE, MCP_SCOPES, OIDC_SCOPES } from '@/lib/mcp/oauthConfig'

type ProviderOptions = Parameters<typeof oauthProvider>[0]

describe('the stored MCP permission list', () => {
    it('follows the code on the next start and leaves a switched-off row off', async () => {
        const provider = auth.options.plugins.find(
            plugin => plugin.id === 'oauth-provider',
        ) as unknown as { options: ProviderOptions }
        const row = {
            id: 'r1',
            identifier: MCP_RESOURCE,
            name: MCP_RESOURCE,
            allowedScopes: ['openid', 'caramel:read'],
            disabled: true,
        }
        const db: Record<string, unknown[]> = {
            user: [],
            session: [],
            account: [],
            verification: [],
            jwks: [],
            oauthResource: [row],
        }
        const started = betterAuth({
            baseURL: 'http://localhost:3000',
            secret: 'a-test-secret-that-is-long-enough-for-this',
            database: memoryAdapter(db),
            disabledPaths: ['/token'],
            plugins: [
                jwt({ disableSettingJwtHeader: true }),
                oauthProvider(provider.options),
            ],
        })
        await started.$context

        expect(db.oauthResource).toHaveLength(1)
        expect(db.oauthResource[0]).toMatchObject({
            allowedScopes: [...OIDC_SCOPES, ...MCP_SCOPES],
            disabled: true,
        })
    })
})
