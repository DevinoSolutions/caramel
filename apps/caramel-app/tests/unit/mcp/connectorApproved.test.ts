// `mcp_connector_approved` (src/lib/mcp/connectorApproved.ts): the assistant
// family comes from the stored registration, the event is captured once per
// approved consent with the right properties, a denial sends nothing, and an
// analytics failure never reaches the approval.
//
// MOCKED here (none of these is the real thing): PostHog capture, the Prisma
// client lookup, Sentry, and next/server `after()`, which only records the
// callback so each test decides when the deferred capture runs.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    captureServerEvent: vi.fn(),
    findUnique: vi.fn(),
    after: vi.fn(),
    captureException: vi.fn(),
    captureMessage: vi.fn(),
}))

vi.mock('@/lib/analytics/posthogServer', () => ({
    captureServerEvent: mocks.captureServerEvent,
}))
vi.mock('@/lib/prisma', () => ({
    default: { oauthClient: { findUnique: mocks.findUnique } },
}))
vi.mock('next/server', () => ({ after: mocks.after }))
vi.mock('@sentry/nextjs', () => ({
    captureException: mocks.captureException,
    captureMessage: mocks.captureMessage,
}))

import {
    approvalFromConsentCall,
    connectorApprovedAnalytics,
    connectorClientName,
    connectorFamilyFor,
    handleConsentCall,
    recordConnectorApproved,
} from '@/lib/mcp/connectorApproved'

const CHATGPT_CALLBACK = 'https://chatgpt.com/connector_platform_oauth_redirect'
const SIGNED_QUERY =
    'response_type=code&client_id=client-abc&scope=openid+caramel%3Aread+caramel%3Awrite&state=s1&exp=1&sig=x'

function approvedCall(overrides: { body?: object; returned?: unknown } = {}) {
    return {
        body: {
            accept: true,
            oauth_query: SIGNED_QUERY,
            scope: 'openid caramel:read',
            ...overrides.body,
        },
        context: {
            returned:
                'returned' in overrides
                    ? overrides.returned
                    : {
                          redirect: true,
                          url: `${CHATGPT_CALLBACK}?code=abc&state=s1`,
                      },
        },
    }
}

/** Run the capture `after()` was handed, as Next would once the response is sent. */
async function runDeferred(): Promise<void> {
    const deferred = mocks.after.mock.calls.map(
        ([callback]) => callback as () => Promise<void>,
    )
    for (const callback of deferred) await callback()
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.captureServerEvent.mockResolvedValue(true)
    mocks.findUnique.mockResolvedValue({
        name: 'ChatGPT',
        redirectUris: [CHATGPT_CALLBACK],
    })
})

describe('connectorFamilyFor', () => {
    it.each([
        ['chatgpt', 'anything', [CHATGPT_CALLBACK]],
        ['claude', null, ['https://claude.ai/api/mcp/auth_callback']],
        [
            'claude-code',
            'Claude Code (caramel)',
            ['http://127.0.0.1:51234/callback'],
        ],
        ['cursor', 'Cursor', ['cursor://anysphere.cursor-mcp/oauth/callback']],
    ] as const)('%s', (family, clientName, redirectUris) => {
        expect(connectorFamilyFor({ clientName, redirectUris })).toBe(family)
    })

    it('is "other" for a client that only NAMES itself after an assistant', () => {
        for (const clientName of ['ChatGPT', 'Claude']) {
            expect(
                connectorFamilyFor({
                    clientName,
                    redirectUris: ['https://evil.example/callback'],
                }),
            ).toBe('other')
            expect(
                connectorFamilyFor({
                    clientName,
                    redirectUris: ['http://127.0.0.1:4000/callback'],
                }),
            ).toBe('other')
        }
    })

    it('is "other" for a known client outside the four families, and for no registration', () => {
        expect(
            connectorFamilyFor({
                clientName: 'Codex',
                redirectUris: ['http://127.0.0.1:4000/callback'],
            }),
        ).toBe('other')
        expect(connectorFamilyFor({ clientName: null, redirectUris: [] })).toBe(
            'other',
        )
    })
})

describe('connectorClientName', () => {
    it('strips control and invisible characters, trims, and caps at 200', () => {
        expect(connectorClientName('  Chat\u0000GPT\n\tconnector‮ ')).toBe(
            'ChatGPT connector',
        )
        expect(connectorClientName('x'.repeat(500))).toHaveLength(200)
        expect(connectorClientName(null)).toBe('')
    })
})

describe('approvalFromConsentCall', () => {
    it('reads the client id and the granted scope count of an approval', () => {
        const call = approvedCall()
        expect(
            approvalFromConsentCall({
                body: call.body,
                returned: call.context.returned,
            }),
        ).toEqual({ clientId: 'client-abc', grantedScopeCount: 2 })
    })

    it('counts the originally requested scopes when the body names none', () => {
        const call = approvedCall({ body: { scope: undefined } })
        expect(
            approvalFromConsentCall({
                body: call.body,
                returned: call.context.returned,
            })?.grantedScopeCount,
        ).toBe(3)
    })

    it.each([
        ['a denial', { body: { accept: false } }],
        [
            'a denial redirect',
            {
                returned: {
                    redirect: true,
                    url: `${CHATGPT_CALLBACK}?error=access_denied&state=s1`,
                },
            },
        ],
        ['a refused request', { returned: new Error('invalid_signature') }],
        [
            'a bounce back to sign in',
            {
                returned: {
                    redirect: true,
                    url: '/login?client_id=client-abc',
                },
            },
        ],
        ['no response', { returned: undefined }],
    ])('is null for %s', (_name, overrides) => {
        const call = approvedCall(overrides)
        expect(
            approvalFromConsentCall({
                body: call.body,
                returned: call.context.returned,
            }),
        ).toBeNull()
    })
})

describe('handleConsentCall', () => {
    it('captures mcp_connector_approved once, after the response, with the right properties', async () => {
        handleConsentCall(approvedCall(), async () => 'user-1')

        // Nothing is sent while the approval is still being answered.
        expect(mocks.after).toHaveBeenCalledTimes(1)
        expect(mocks.captureServerEvent).not.toHaveBeenCalled()

        await runDeferred()

        expect(mocks.findUnique).toHaveBeenCalledWith({
            where: { clientId: 'client-abc' },
            select: { name: true, redirectUris: true },
        })
        expect(mocks.captureServerEvent).toHaveBeenCalledTimes(1)
        expect(mocks.captureServerEvent).toHaveBeenCalledWith({
            event: 'mcp_connector_approved',
            distinctId: 'user-1',
            properties: {
                oauth_client_id: 'client-abc',
                oauth_client_family: 'chatgpt',
                oauth_client_name: 'ChatGPT',
                granted_scope_count: 2,
            },
        })
    })

    it('sends nothing on a denial', async () => {
        const resolveUserId = vi.fn(async () => 'user-1')
        handleConsentCall(
            approvedCall({
                body: { accept: false },
                returned: {
                    redirect: true,
                    url: `${CHATGPT_CALLBACK}?error=access_denied&state=s1`,
                },
            }),
            resolveUserId,
        )
        await runDeferred()

        expect(mocks.after).not.toHaveBeenCalled()
        expect(resolveUserId).not.toHaveBeenCalled()
        expect(mocks.captureServerEvent).not.toHaveBeenCalled()
    })

    it('does not break the approval when the capture, the lookup or the session read fails', async () => {
        mocks.captureServerEvent.mockRejectedValueOnce(
            new Error('posthog down'),
        )
        expect(() =>
            handleConsentCall(approvedCall(), async () => 'user-1'),
        ).not.toThrow()
        await expect(runDeferred()).resolves.toBeUndefined()

        mocks.after.mockClear()
        mocks.findUnique.mockRejectedValueOnce(new Error('db down'))
        handleConsentCall(approvedCall(), async () => 'user-1')
        await expect(runDeferred()).resolves.toBeUndefined()

        mocks.after.mockClear()
        handleConsentCall(approvedCall(), async () => {
            throw new Error('session store down')
        })
        await expect(runDeferred()).resolves.toBeUndefined()

        // Each failure is reported, none is thrown.
        expect(mocks.captureException).toHaveBeenCalledTimes(3)
    })

    it('does not break the approval when the capture cannot be scheduled', () => {
        mocks.after.mockImplementationOnce(() => {
            throw new Error('after() called outside a request scope')
        })
        expect(() =>
            handleConsentCall(approvedCall(), async () => 'user-1'),
        ).not.toThrow()
        expect(mocks.captureException).toHaveBeenCalledTimes(1)
        expect(mocks.captureServerEvent).not.toHaveBeenCalled()
    })

    it('reports an approval that has no session user and sends nothing', async () => {
        handleConsentCall(approvedCall(), async () => null)
        await runDeferred()

        expect(mocks.captureServerEvent).not.toHaveBeenCalled()
        expect(mocks.captureMessage).toHaveBeenCalledTimes(1)
    })
})

describe('recordConnectorApproved', () => {
    it('calls a client it cannot place "other", under its cleaned registered name', async () => {
        mocks.findUnique.mockResolvedValueOnce({
            name: 'Claude\n',
            redirectUris: ['https://evil.example/callback'],
        })
        await recordConnectorApproved({
            userId: 'user-1',
            clientId: 'client-x',
            grantedScopeCount: 1,
        })
        expect(
            mocks.captureServerEvent.mock.calls[0]?.[0].properties,
        ).toMatchObject({
            oauth_client_family: 'other',
            oauth_client_name: 'Claude',
        })
    })

    it('omits oauth_client_name when the client registered none', async () => {
        mocks.findUnique.mockResolvedValueOnce({ name: null, redirectUris: [] })
        await recordConnectorApproved({
            userId: 'user-1',
            clientId: 'client-x',
            grantedScopeCount: 0,
        })
        const properties =
            mocks.captureServerEvent.mock.calls[0]?.[0].properties
        expect(properties).not.toHaveProperty('oauth_client_name')
        expect(properties.oauth_client_family).toBe('other')
    })

    it('resolves false, never throws, when the capture fails', async () => {
        mocks.captureServerEvent.mockRejectedValueOnce(
            new Error('posthog down'),
        )
        await expect(
            recordConnectorApproved({
                userId: 'user-1',
                clientId: 'client-abc',
                grantedScopeCount: 1,
            }),
        ).resolves.toBe(false)
    })
})

describe('connectorApprovedAnalytics', () => {
    it('hooks only the consent endpoint', () => {
        const [hook] = connectorApprovedAnalytics().hooks.after
        const matches = (path: string) =>
            hook?.matcher({ path } as Parameters<typeof hook.matcher>[0])
        expect(matches('/oauth2/consent')).toBe(true)
        expect(matches('/oauth2/authorize')).toBe(false)
        expect(matches('/oauth2/token')).toBe(false)
    })
})
