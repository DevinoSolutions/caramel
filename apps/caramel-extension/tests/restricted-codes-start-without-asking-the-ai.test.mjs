import { beforeEach, expect, it, vi } from 'vitest'

// Until 1.4.47 a store with a restricted code sent the cart to an AI and waited 1 to 8 seconds for
// a category that no screen showed. The shopper is waiting: the codes go straight to the run.
const sent = vi.hoisted(() => vi.fn(() => new Promise(() => {})))
const codes = [
    { id: 'c1', code: 'SHOES10', status: 'product_restriction' },
    { id: 'c2', code: 'SAVE20', status: 'valid' },
]

vi.mock('../caramel-base.js', async importOriginal => ({
    ...(await importOriginal()),
    caramelSendMessage: sent,
    log: () => {},
}))
vi.mock('../store-detect.js', async importOriginal => ({
    ...(await importOriginal()),
    getCachedCodes: async () => codes,
}))

import { getCoupons } from '../coupon-fetch.js'

beforeEach(() => {
    sent.mockClear()
    // What the content script publishes on every page.
    window.CaramelCartSignals = { collectCartSignals: async () => ({}) }
})

it('hands over a restricted code at once and asks nobody about the cart', async () => {
    const list = await Promise.race([
        getCoupons({ domain: 'shop.test' }),
        new Promise(resolve => setTimeout(() => resolve('still waiting'), 200)),
    ])
    expect(list).toEqual(codes)
    expect(sent).not.toHaveBeenCalled()
})
