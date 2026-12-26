import { recordBearerRejected } from '@/lib/mcp/bearerRejected'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { captureMock } = vi.hoisted(() => ({
    captureMock: vi.fn(async (_event: unknown) => true),
}))
vi.mock('@/lib/analytics/posthogServer', () => ({
    captureServerEvent: captureMock,
}))

const REASON = 'The access token is invalid or expired.'
const asked = (authorization?: string) =>
    new Headers({
        'user-agent': 'An AI app '.repeat(30),
        ...(authorization ? { authorization } : {}),
    })

describe('recordBearerRejected', () => {
    beforeEach(() => captureMock.mockClear())

    it.each([
        ['aaaaaa.bbbbbb.cccccc', 'signed'],
        ['a-plain-string-token', 'unsigned'],
    ])('records %s as %s, and never the token', async (token, form) => {
        expect(
            await recordBearerRejected(asked(`Bearer ${token}`), REASON),
        ).toBe(true)
        expect(captureMock).toHaveBeenCalledTimes(1)
        expect(captureMock.mock.calls[0]?.[0]).toMatchObject({
            event: 'mcp_bearer_rejected',
            distinctId: expect.stringMatching(/^mcp-bearer:[0-9a-f]{32}$/),
            properties: {
                reason: REASON,
                token_form: form,
                user_agent: 'An AI app '.repeat(12),
                $process_person_profile: false,
            },
        })
        expect(JSON.stringify(captureMock.mock.calls)).not.toContain(token)
    })

    it('records nothing for a request without a token', async () => {
        expect(await recordBearerRejected(asked(), REASON)).toBe(false)
        expect(captureMock).not.toHaveBeenCalled()
    })
})
