import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initCaramelBase } from '../caramel-base.js'
import { _getTriedCodes } from '../coupon-apply.js'
import { startApplyingCoupons } from '../coupon-runner.js'
import { tabHandoffBackground } from './_tab-handoff-background.mjs'

// A shopper runs Caramel on a $40 cart, the best code needs $50 and is
// refused. They add something and click again: until 2026-12-25 that code was
// skipped for 15 minutes. The memory of tried codes (sessionStorage) is real
// here; the store, the catalogue and the overlay are TEST DOUBLES.

const handoffs = tabHandoffBackground()
const stubs = vi.hoisted(() => ({ cart: null, tried: [], cards: [] }))

vi.mock('../coupon-apply.js', async importOriginal => ({
    ...(await importOriginal()),
    probeCartJson: async () => stubs.cart,
    applyViaDiscountLink: async code => {
        stubs.tried.push(code)
        return { ...stubs.cart, discount_codes: [] }
    },
}))
vi.mock('../coupon-fetch.js', async importOriginal => ({
    ...(await importOriginal()),
    getCoupons: async () =>
        ['OVER50', 'OTHER'].map((code, i) => ({ code, id: `c${i}` })),
}))
vi.mock('../UI-helpers.js', async importOriginal => ({
    ...(await importOriginal()),
    showTestingModal: async () => {},
    updateTestingModal: async () => {},
    hideTestingModal: () => {},
    showFinalModal: (...args) => stubs.cards.push(args),
}))
vi.mock('../caramel-base.js', async importOriginal => {
    const actual = await importOriginal()
    return {
        ...actual,
        get currentBrowser() {
            return actual.currentBrowser
        },
        sleep: async () => {},
        caramelRecordSaving: () => {},
    }
})

const REC = { domain: 'example.com', couponInput: '#promo' }
const cart = (items, price, paid = price) => ({
    token: 't',
    item_count: items,
    original_total_price: price,
    total_price: paid,
    currency: 'USD',
    items: [],
})

beforeAll(() => {
    const area = { get: (_k, cb) => cb?.({}), set: (_i, cb) => cb?.() }
    globalThis.chrome = {
        runtime: {
            lastError: undefined,
            sendMessage: (message, cb) => {
                if (!handoffs.answers(message, cb)) cb?.({})
            },
        },
        storage: { local: area, sync: area, session: area },
    }
    initCaramelBase()
    globalThis.Element.prototype.checkVisibility = () => true
})
beforeEach(() => {
    sessionStorage.clear()
    document.body.innerHTML = '<input id="promo" />'
    stubs.tried = []
    stubs.cards = []
})

/** Both codes tried on a $40 cart, neither lowered the total. */
async function firstRun() {
    stubs.cart = cart(1, 4000)
    await startApplyingCoupons(REC)
    expect(stubs.tried).toEqual(['OVER50', 'OTHER'])
    stubs.tried = []
    stubs.cards = []
}

describe('the memory of tried codes', () => {
    it('is dropped when the cart changed before the next click', async () => {
        await firstRun()
        stubs.cart = cart(2, 5500)
        await startApplyingCoupons(REC)
        expect(stubs.tried).toContain('OVER50')
    })

    it('is dropped when an item was swapped for one at the same price', async () => {
        await firstRun()
        stubs.cart = {
            ...cart(1, 4000),
            items: [{ variant_id: 2, quantity: 1 }],
        }
        await startApplyingCoupons(REC)
        expect(stubs.tried).toEqual(['OVER50', 'OTHER'])
    })

    // Sending a live code again is what knocks it off (harney.com, see
    // coupon-apply.js _caramelClearCartDiscounts).
    it('never sends a code again that is live on the changed cart', async () => {
        await firstRun()
        stubs.cart = {
            ...cart(2, 5500),
            discount_codes: [{ code: 'OTHER', applicable: true }],
        }
        await startApplyingCoupons(REC)
        expect(stubs.tried).toEqual(['OVER50'])
    })

    it('stays for the same cart, also when a code of ours took money off', async () => {
        await firstRun()
        stubs.cart = cart(1, 4000, 3600)
        await startApplyingCoupons(REC)
        expect(stubs.tried).toEqual([])
        expect(stubs.cards[0][2]).toMatch(/already tried these codes/)
    })

    it('stays on a run the store cut short, whose code may have added a gift', async () => {
        await firstRun()
        stubs.cart = cart(2, 4500)
        await startApplyingCoupons(REC, { resumed: true })
        expect(stubs.tried).toEqual([])
        expect(Object.keys(_getTriedCodes())).toEqual(['OVER50', 'OTHER'])
    })

    it('stays where the store tells us nothing about its cart', async () => {
        await firstRun()
        stubs.cart = null
        await startApplyingCoupons(REC)
        expect(Object.keys(_getTriedCodes())).toEqual(['OVER50', 'OTHER'])
    })
})
