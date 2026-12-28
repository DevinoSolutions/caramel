import { beforeEach, expect, it, vi } from 'vitest'

// The privacy page says Claude works out the cart category. So the call names
// Claude, and an answer the proxy got from anybody else is dropped.
// MOCK (announced): fake network and env; chat() and classifyCart are real.
const { envMock, fetchMock } = vi.hoisted(() => ({
    envMock: {
        OPENROUTER_API_KEY: 'test-key',
        OPENROUTER_API_URL: 'https://proxyai.devino.ca/v1',
        // What production had on 2026-12-24: the setting must not matter.
        OPENROUTER_MODEL: 'fast-best',
    },
    fetchMock: vi.fn(),
}))
vi.mock('@/lib/env', async importOriginal => {
    const actual = await importOriginal<typeof import('@/lib/env')>()
    return { ...actual, env: { ...actual.env, ...envMock } }
})
vi.stubGlobal('fetch', fetchMock)

import { CATEGORY_ENUM, classifyCart } from '@/lib/cartClassifier'
import { CLASSIFY_MODEL_BUDGET } from '@/lib/classifyCartModelBudget'

let shop = 0
const cart = () => ({
    domain: `claude-only-${shop++}.example`,
    title: 'Your cart',
    cart_items: ['2-Person Camping Tent'],
})
function reply(provider?: string) {
    fetchMock.mockImplementation(
        async () =>
            new Response(
                JSON.stringify({
                    choices: [
                        {
                            message: {
                                content:
                                    '{"primary":"sports_outdoors","secondary":null,"confidence":0.9}',
                            },
                        },
                    ],
                }),
                {
                    status: 200,
                    headers: provider ? { 'x-orf-provider': provider } : {},
                },
            ),
    )
}
beforeEach(() => fetchMock.mockReset())

it('asks for Claude Haiku by its full name, whatever OPENROUTER_MODEL says, with no paid-fallback key', async () => {
    reply('anthropic')
    await expect(classifyCart(cart())).resolves.toMatchObject({
        primary: 'sports_outdoors',
    })
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect(JSON.parse(String(init.body))).toMatchObject({
        model: 'anthropic/claude-haiku-5-5',
        reasoning_effort: 'low',
    })
    expect(new Headers(init.headers).has('x-orf-fallback-key')).toBe(false)
})

it('lets only the eval model answer without thinking first, inside the same deadline', async () => {
    reply('nvidia')
    await classifyCart(cart(), undefined, 'nemotron-3.5-super-vl')
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect(JSON.parse(String(init.body))).toMatchObject({
        model: 'nemotron-3.5-super-vl',
        reasoning_effort: 'none',
    })
})

it.each(['cohere', 'nvidia', undefined])(
    'gives no category when the reply came from %s',
    async provider => {
        reply(provider)
        await expect(classifyCart(cart())).rejects.toThrow('reply dropped')
    },
)

it('tells the model what every category covers', async () => {
    reply('anthropic')
    await classifyCart(cart())
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit
    const { messages } = JSON.parse(String(init.body)) as {
        messages: { content: string }[]
    }
    for (const category of CATEGORY_ENUM) {
        expect(messages[0]?.content).toMatch(
            new RegExp(`^${category}: \\S`, 'm'),
        )
    }
})

it('stops at 300 model calls a day and warns at 200', () => {
    expect(CLASSIFY_MODEL_BUDGET.daily).toBe(300)
    expect(CLASSIFY_MODEL_BUDGET.dailyWarnAt).toBe(200)
})
