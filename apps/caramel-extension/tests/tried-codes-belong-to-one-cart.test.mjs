import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest'
import { initCaramelBase } from '../caramel-base.js'
import { _getTriedCodes } from '../coupon-apply.js'
import { startApplyingCoupons } from '../coupon-runner.js'
import { tabHandoffBackground } from './_tab-handoff-background.mjs'

// A shopper runs Caramel on a $40 cart, the best code needs $50 and is
// refused. They add something and click again: until 2026-12-25 that code was
// skipped for 15 minutes. The memory of tried codes (sessionStorage) is real
// here; the store, the catalogue and the overlay are TEST DOUBLES.

const handoffs = tabHandoffBackground()
const stubs = vi.hoisted(() => ({
    cart: null,
    tried: [],
    cards: [],
    after: null,
}))

vi.mock('../coupon-apply.js', async importOriginal => ({
    ...(await importOriginal()),
    probeCartJson: async () => stubs.cart,
    applyViaDiscountLink: async code => {
        stubs.tried.push(code)
        return stubs.after
            ? stubs.after(code)
            : { ...stubs.cart, discount_codes: [] }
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
    stubs.after = null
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

    it('stays after a run of ours that changed the cart itself', async () => {
        stubs.after = () => (stubs.cart = cart(2, 4000))
        await firstRun()
        await startApplyingCoupons(REC)
        expect(stubs.tried).toEqual([])
    })
})

// A store that keeps refused codes on the cart, as harney.com was measured
// doing (own-code-survives-probing.test.mjs): sending an attached code again
// leaves it dead; after a clear it is taken as new.
describe('codes the store refused stay attached to the cart', () => {
    let attached, landed, clears, clearWorks
    const withCodes = () => ({
        ...stubs.cart,
        discount_codes: attached.map(e => ({ ...e })),
    })
    beforeEach(() => {
        attached = []
        landed = []
        clears = 0
        clearWorks = true
        stubs.after = code => {
            const at = attached.findIndex(e => e.code === code)
            if (at < 0) landed.push(code)
            else attached.splice(at, 1)
            attached.push({ code, applicable: false })
            return withCodes()
        }
        vi.stubGlobal('fetch', async url => {
            if (!String(url).includes('/cart/update.js')) return { ok: false }
            clears++
            if (clearWorks) attached = []
            return { ok: clearWorks }
        })
    })
    afterEach(() => vi.unstubAllGlobals())

    /** The first run on a small cart, then something is added to it. */
    async function cartGrows() {
        await firstRun()
        expect(clears).toBe(0)
        landed = []
    }

    it('are cleared first, so the store takes them as new', async () => {
        await cartGrows()
        stubs.cart = { ...cart(2, 5500), discount_codes: attached }
        await startApplyingCoupons(REC)
        expect(clears).toBe(1)
        expect(landed).toEqual(['OVER50', 'OTHER'])
    })

    it.each([
        ['a code of theirs is live', { code: 'MINE', applicable: true }],
        [
            'a refused code is not one of ours',
            { code: 'MINE', applicable: false },
        ],
    ])('are not cleared or sent again when %s', async (_, theirs) => {
        await cartGrows()
        attached.unshift(theirs)
        stubs.cart = { ...cart(2, 5500), discount_codes: attached }
        await startApplyingCoupons(REC)
        expect(clears).toBe(0)
        expect(stubs.tried).toEqual([])
    })

    // Money is off, but the store doesn't say which code does it: clearing the
    // list or trying again could lose that code for good.
    it.each([
        ['calls every code dead', () => attached],
        ['lists no codes at all', () => undefined],
    ])('stay when the total is lowered and the store %s', async (_, list) => {
        await cartGrows()
        stubs.cart = {
            ...cart(2, 5500, 4950),
            total_discount: 550,
            discount_codes: list(),
        }
        await startApplyingCoupons(REC)
        expect(clears).toBe(0)
        expect(stubs.tried).toEqual([])
    })

    // The same total, but the cart says why: colourpop.com and most stores with
    // a sale running name it 'automatic' on the line it takes the money off.
    const onSale = type => ({
        ...cart(2, 5500, 4950),
        total_discount: 550,
        discount_codes: attached,
        items: [
            {
                variant_id: 1,
                quantity: 2,
                line_level_discount_allocations: [
                    { amount: 550, discount_application: { type } },
                ],
            },
        ],
    })

    it('are cleared and sent again when only the store’s own sale takes money off', async () => {
        await cartGrows()
        stubs.cart = onSale('automatic')
        await startApplyingCoupons(REC)
        expect(clears).toBe(1)
        expect(landed).toEqual(['OVER50', 'OTHER'])
    })

    it.each(['discount_code', undefined])(
        'stay when what takes the money off is of the type %s',
        async type => {
            await cartGrows()
            stubs.cart = onSale(type)
            await startApplyingCoupons(REC)
            expect(clears).toBe(0)
            expect(stubs.tried).toEqual([])
        },
    )

    // naadam.co, 2026-12-26: the code went on below its minimum, the shopper
    // added an item and the store itself switched it on.
    it('and one of them that saves by now is named, not called tried', async () => {
        await cartGrows()
        attached[0].applicable = true
        stubs.cart = {
            ...cart(2, 14600, 12410),
            total_discount: 2190,
            discount_codes: attached,
        }
        const live = attached[0].code
        await startApplyingCoupons(REC)
        expect(stubs.tried).toEqual([])
        const [, , words, , list] = stubs.cards.at(-1)
        expect(words).toContain(
            `${live} is already applied and saving you $21.90`,
        )
        expect(list.map(c => c.code)).not.toContain(live)
        expect(list).toHaveLength(1)
    })

    it('are cleared on the next click when the page went away before', async () => {
        await cartGrows()
        const noted = sessionStorage.getItem('caramel_tried_cart')
        stubs.cart = { ...cart(2, 5500), discount_codes: attached }
        vi.stubGlobal('fetch', () => new Promise(() => {}))
        void startApplyingCoupons(REC)
        await new Promise(done => setTimeout(done, 50))
        expect(sessionStorage.getItem('caramel_tried_cart')).toBe(noted)
    })

    it('are not sent again when the store does not clear them', async () => {
        await cartGrows()
        clearWorks = false
        stubs.cart = { ...cart(2, 5500), discount_codes: attached }
        await startApplyingCoupons(REC)
        expect(clears).toBe(1)
        expect(stubs.tried).toEqual([])
    })
})
