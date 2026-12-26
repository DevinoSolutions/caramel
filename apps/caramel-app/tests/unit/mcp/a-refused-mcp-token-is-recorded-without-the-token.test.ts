import {
    recordBearerRejected,
    scheduleBearerRejected,
} from '@/lib/mcp/bearerRejected'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { captureMock, sentryMock } = vi.hoisted(() => ({
    sentryMock: vi.fn(),
    captureMock: vi.fn(async (_event: unknown) => true),
}))
vi.mock('@/lib/analytics/posthogServer', () => ({
    captureServerEvent: captureMock,
}))

vi.mock('@sentry/nextjs', async load => ({
    ...(await load<typeof import('@sentry/nextjs')>()),
    captureException: sentryMock,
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

describe('scheduleBearerRejected', () => {
    it('never throws, not even where nothing can be scheduled', () => {
        // The real `after` throws here: a unit test has no Next request.
        expect(() =>
            scheduleBearerRejected(asked('Bearer a-plain-token'), REASON),
        ).not.toThrow()
        expect(sentryMock).toHaveBeenCalledTimes(1)
    })
})
