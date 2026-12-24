import { beforeEach, describe, expect, it, vi } from 'vitest'

// The coupon-box pick on the wire: the REAL chat() client with only fetch
// faked, so this pins what actually leaves the server — the model named in the code,
// temperature 0, the JSON response format, and no X-ORF-Strict header, so the
// proxy can hedge to the pinned model's other hosts (coupon-box-pick.test.ts
// fakes chat() and cannot see the request itself).
const { envMock } = vi.hoisted(() => ({
    envMock: {
        OPENROUTER_API_KEY: 'test-openrouter-key',
        OPENROUTER_API_URL: 'https://openrouter.ai/api/v1',
        OPENROUTER_MODEL: 'anthropic/claude-haiku-4.5',
        COUPON_BOX_LLM_ENABLED: true,
        COUPON_BOX_PICK_MODEL: 'test/box-model',
    },
}))
vi.mock('@/lib/env', () => ({ env: envMock }))
vi.mock('@sentry/nextjs', () => ({
    getActiveSpan: () => undefined,
    captureException: vi.fn(),
    captureMessage: vi.fn(),
}))

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

import { pickCouponBox } from '@/lib/couponBoxPick'

beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue(
        new Response(
            JSON.stringify({
                choices: [
                    {
                        message: {
                            content:
                                '{"input": 7, "button": null, "toggle": null, "confidence": 80, "why": "promo field"}',
                        },
                    },
                ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    )
})

describe('coupon-box pick request', () => {
    it('sends the free model with no X-ORF-Strict, temperature 0, low reasoning effort and a JSON response format', async () => {
        const result = await pickCouponBox({
            domain: 'wire-test.example',
            outline: '- form:\n  - [7] textbox "Promo code"',
        })

        expect(result).toMatchObject({ outcome: 'box', input: 7 })
        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        expect(url).toBe('https://openrouter.ai/api/v1/chat/completions')
        const headers = init.headers as Record<string, string>
        expect(headers['X-ORF-Strict']).toBeUndefined()
        expect(headers['Authorization']).toBe('Bearer test-openrouter-key')
        const body = JSON.parse(init.body as string)
        expect(body).toMatchObject({
            model: 'nvidia/nemotron-3.5-super-vl:free',
            temperature: 0,
            response_format: { type: 'json_object' },
            // At the default effort the model can reason through its whole
            // token budget and time out (smkw.com, 2026-10-13).
            reasoning_effort: 'low',
        })
        expect(body.messages[1].content).toBe(
            'Store: wire-test.example\n\n- form:\n  - [7] textbox "Promo code"',
        )
    })

    // A free stand-in named here answered most live picks from 2026-12-15 and
    // missed the box on many pages.
    it('names no free second model, and asks the model in the code even when a setting names another', async () => {
        await pickCouponBox({
            domain: 'no-second-model.example',
            outline: '- form:\n  - [7] textbox "Promo code"',
        })
        const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        const headers = init.headers as Record<string, string>
        expect(headers['X-ORF-Free-Second-Model']).toBeUndefined()
        expect(headers['X-ORF-Strict']).toBeUndefined()
        expect(JSON.parse(init.body as string).model).toBe(
            'nvidia/nemotron-3.5-super-vl:free',
        )
    })

    describe('on the Devino proxy, only the two models we name may answer', () => {
        const answeredBy = (headers: Record<string, string>) =>
            fetchMock.mockResolvedValue(
                new Response(
                    JSON.stringify({
                        choices: [
                            {
                                message: {
                                    content:
                                        '{"input": 7, "button": null, "toggle": null, "confidence": 80, "why": "promo field"}',
                                },
                            },
                        ],
                    }),
                    { status: 200, headers },
                ),
            )
        const pick = async (domain: string) => {
            const onRoute = vi.fn()
            envMock.OPENROUTER_API_URL = 'https://proxyai.devino.ca/v1'
            try {
                const result = await pickCouponBox(
                    { domain, outline: '- [7] textbox "Promo code"' },
                    undefined,
                    { onRoute },
                )
                return { result, onRoute }
            } finally {
                envMock.OPENROUTER_API_URL = 'https://openrouter.ai/api/v1'
            }
        }

        it.each([
            ['kilo', 'nvidia/nemotron-3.5-super-vl:free'],
            ['anthropic-paid', 'claude-haiku-5-5'],
            ['openrouter-paid', 'anthropic/claude-haiku-5.5'],
        ])('uses an answer from %s by %s', async (provider, model) => {
            answeredBy({ 'x-orf-provider': provider, 'x-orf-model': model })
            const { result, onRoute } = await pick(`${provider}.example`)
            expect(result).toMatchObject({ outcome: 'box', input: 7 })
            expect(onRoute).toHaveBeenCalledWith({ provider, model })
        })

        it.each([
            [
                'the small stand-in',
                { 'x-orf-model': 'nvidia/nemotron-3.5-lightning:free' },
            ],
            ['nobody named', {} as Record<string, string>],
        ])('drops an answer by %s', async (label, headers) => {
            answeredBy(headers)
            const { result } = await pick(
                `${label.replace(/\W+/g, '-')}.example`,
            )
            expect(result).toEqual({
                outcome: 'no_pick',
                reason: 'model_error',
            })
        })
    })
})
