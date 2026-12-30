import {
    PROVIDER_RETRY_WAITS_MS,
    providerFetch,
} from '@/lib/auth/providerFetch'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// global fetch is a double: it fails the way Node's own fetch does, a
// TypeError whose `cause` carries the system code.
const USERINFO = 'https://www.googleapis.com/oauth2/v2/userinfo'

function notReached(code: string): TypeError {
    return new TypeError('fetch failed', {
        cause: Object.assign(new Error(`getaddrinfo ${code}`), { code }),
    })
}

const fetchMock = vi.fn<typeof fetch>()

beforeEach(() => {
    vi.useFakeTimers()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

async function settle(call: Promise<Response>) {
    const outcome = call.then(
        response => ({ response, error: undefined }),
        (error: unknown) => ({ response: undefined, error }),
    )
    await vi.runAllTimersAsync()
    return outcome
}

describe('a sign-in whose provider cannot be reached for a moment', () => {
    it.each(['EAI_AGAIN', 'ECONNREFUSED'])(
        'goes on after %s with the same request',
        async code => {
            const answer = new Response('{}', { status: 200 })
            fetchMock.mockRejectedValueOnce(notReached(code))
            fetchMock.mockResolvedValueOnce(answer)
            const init = { headers: { Authorization: 'Bearer test' } }

            const { response } = await settle(providerFetch(USERINFO, init))

            expect(response).toBe(answer)
            expect(fetchMock.mock.calls).toEqual([
                [USERINFO, init],
                [USERINFO, init],
            ])
        },
    )

    it('gives up after the last try with the real reason', async () => {
        const last = notReached('EAI_AGAIN')
        fetchMock.mockRejectedValue(last)

        const { error } = await settle(providerFetch(USERINFO, {}))

        expect(error).toBe(last)
        expect(fetchMock).toHaveBeenCalledTimes(
            PROVIDER_RETRY_WAITS_MS.length + 1,
        )
    })

    it.each(['ECONNRESET', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT'])(
        'never sends a second time after %s, the first may have arrived',
        async code => {
            const broken = notReached(code)
            fetchMock.mockRejectedValue(broken)

            const { error } = await settle(providerFetch(USERINFO, {}))

            expect(error).toBe(broken)
            expect(fetchMock).toHaveBeenCalledTimes(1)
        },
    )

    it('takes a refusal by the provider as the answer', async () => {
        fetchMock.mockResolvedValue(new Response('{}', { status: 400 }))

        const { response } = await settle(providerFetch(USERINFO, {}))

        expect(response?.status).toBe(400)
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it('covers every provider call of the extension sign-in route', () => {
        const route = readFileSync(
            path.resolve(
                __dirname,
                '../../src/app/api/extension/oauth/route.ts',
            ),
            'utf8',
        )
        expect(route.match(/await providerFetch\(/g)).toHaveLength(3)
        expect(route).not.toMatch(/await fetch\(/)
    })
})
