import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initCaramelBase } from '../caramel-base.js'
import { initCouponRunner, startApplyingCoupons } from '../coupon-runner.js'
import { insertCaramelPrompt } from '../UI-helpers.js'
import { tabHandoffBackground } from './_tab-handoff-background.mjs'
import { trustedClick } from './_trusted-events.mjs'

// When none of a store's codes is proven (the popup's badge rule,
// coupon-badge.js), a run says so and waits: nothing is tried until the shopper
// presses "Try them anyway". With one proven code, no codes, or a run carrying on
// after the store's own reload, nothing is asked. The cards here are the real
// ones; only the cart and the code list are stubbed.

const EXT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const handoffs = tabHandoffBackground()

const stubs = vi.hoisted(() => ({ codes: [], tried: [], cart: null }))

vi.mock('../caramel-base.js', async importOriginal => {
    const actual = await importOriginal()
    return {
        ...actual,
        // Assigned by initCaramelBase(); a spread would freeze it at undefined.
        get currentBrowser() {
            return actual.currentBrowser
        },
        sleep: async () => {},
    }
})
const cart = vi.hoisted(() => () => ({
    token: 't',
    total_price: 10000,
    item_count: 1,
    discount_codes: [],
    currency: 'USD',
}))
vi.mock('../coupon-apply.js', async importOriginal => ({
    ...(await importOriginal()),
    probeCartJson: async () => stubs.cart,
    applyViaDiscountLink: async code => {
        stubs.tried.push(code)
        return cart()
    },
}))
vi.mock('../store-detect.js', async importOriginal => ({
    ...(await importOriginal()),
    getCachedCodes: async () => stubs.codes,
    getDomainRecord: async () => REC,
}))

const REC = { domain: 'shop.example' }
const code = (name, over = {}) => ({
    id: name,
    code: name,
    title: `10% off with ${name}`,
    status: 'pending',
    ...over,
})
const ago = ms => new Date(Date.now() - ms).toISOString()
const HOUR = 60 * 60 * 1000

const LINE = 'None of these codes are confirmed to work.'
const card = () => document.getElementById('caramel-final-overlay')?.shadowRoot
const message = () => card()?.querySelector('.caramel-final-msg')?.textContent
const button = () => card()?.querySelector('#caramel-final-ok-btn')
const listed = () =>
    [...(card()?.querySelectorAll('.caramel-manual-copy') ?? [])].map(b =>
        b.getAttribute('data-code'),
    )
const cardUp = () => vi.waitFor(() => expect(card()).toBeTruthy())
const listeners = []

beforeAll(() => {
    const area = {
        get: (_keys, cb) => cb?.({}),
        set: (_items, cb) => cb?.(),
        remove: (_keys, cb) => cb?.(),
    }
    globalThis.chrome = {
        runtime: {
            getURL: p => p,
            lastError: undefined,
            sendMessage: (msg, cb) => {
                if (handoffs.answers(msg, cb)) return
                cb?.({})
            },
            onMessage: { addListener: fn => listeners.push(fn) },
        },
        storage: { local: area, sync: area },
    }
    initCaramelBase()
    initCouponRunner()
    globalThis.fetch = async relPath => ({
        ok: true,
        text: async () =>
            readFileSync(join(EXT_ROOT, 'public', relPath), 'utf8'),
    })
})

beforeEach(() => {
    handoffs.reset()
    document.body.innerHTML = ''
    sessionStorage.clear()
    stubs.codes = []
    stubs.tried = []
    stubs.cart = cart()
})

describe('a store where none of the codes is proven', () => {
    it('says so on the card and tries nothing', async () => {
        stubs.codes = [code('ONE'), code('TWO', { status: 'retry' })]
        await startApplyingCoupons(REC)
        await cardUp()

        expect(message()).toBe(LINE)
        expect(button().textContent).toBe('Try them anyway')
        expect(stubs.tried).toEqual([])
        // Every code stays there to copy, and there is no failure to report.
        expect(listed()).toEqual(['ONE', 'TWO'])
        expect(card().querySelector('#caramel-manual-feedback')).toBeNull()
        expect(document.getElementById('caramel-testing-overlay')).toBeNull()
    })

    it('"Try them anyway" tries every code, and is the only question asked', async () => {
        stubs.codes = [code('ONE'), code('TWO')]
        await startApplyingCoupons(REC)
        await cardUp()
        trustedClick(button())

        await vi.waitFor(() => {
            expect(stubs.tried).toEqual(['ONE', 'TWO'])
            expect(card()).toBeTruthy()
        })
        expect(message()).not.toBe(LINE)
        expect(button()).toBeNull()
    })

    it('asks on a store whose codes go through the promo box too', async () => {
        stubs.cart = null
        stubs.codes = [code('ONE')]
        document.body.innerHTML =
            '<input id="promo" /><button id="apply">Apply</button><div id="total">$50.00</div>'
        let sent = 0
        document
            .getElementById('apply')
            .addEventListener('click', () => (sent += 1))
        await startApplyingCoupons({
            ...REC,
            couponInput: '#promo',
            couponSubmit: '#apply',
            priceContainer: '#total',
        })
        await cardUp()

        expect(message()).toBe(LINE)
        expect(sent).toBe(0)
        expect(document.getElementById('promo').value).toBe('')
    })

    it('a second run in the same tab does not ask again', async () => {
        stubs.codes = [code('ONE')]
        await startApplyingCoupons(REC)
        await cardUp()
        trustedClick(button())
        await vi.waitFor(() => expect(stubs.tried).toEqual(['ONE']))
        await vi.waitFor(() => expect(message()).not.toBe(LINE))
        document.body.innerHTML = ''
        stubs.codes = [code('ONE'), code('NEW')]
        await startApplyingCoupons(REC)
        await cardUp()

        expect(stubs.tried).toEqual(['ONE', 'NEW'])
    })

    it('a click the page made itself does not start the tries', async () => {
        stubs.codes = [code('ONE')]
        await startApplyingCoupons(REC)
        await cardUp()
        button().click()
        await new Promise(r => setTimeout(r, 20))

        expect(stubs.tried).toEqual([])
        expect(message()).toBe(LINE)
    })

    it('closing the card tries nothing', async () => {
        stubs.codes = [code('ONE')]
        await startApplyingCoupons(REC)
        await cardUp()
        trustedClick(card().querySelector('#caramel-final-close'))
        await new Promise(r => setTimeout(r, 20))

        expect(card()).toBeUndefined()
        expect(stubs.tried).toEqual([])
    })

    it('asks when the run starts from the pill on the page', async () => {
        stubs.codes = [code('ONE')]
        await insertCaramelPrompt(REC)
        trustedClick(document.getElementById('caramel-small-prompt'))
        await cardUp()

        expect(message()).toBe(LINE)
        expect(stubs.tried).toEqual([])
    })

    it('asks when the run starts by itself after a sign-in', async () => {
        stubs.codes = [code('ONE')]
        for (const fn of listeners) fn({ action: 'userLoggedIn' }, {}, () => {})
        await cardUp()

        expect(message()).toBe(LINE)
        expect(stubs.tried).toEqual([])
    })

    it('an old success is not proof: the badge window is what counts', async () => {
        stubs.codes = [code('ONE', { lastWorkedAt: ago(72 * HOUR) })]
        await startApplyingCoupons(REC)
        await cardUp()

        expect(message()).toBe(LINE)
        expect(stubs.tried).toEqual([])
    })
})

describe('runs that are never asked about', () => {
    it.each([
        ['a verified code', { status: 'valid' }],
        ['a restricted code', { status: 'product_restriction' }],
        [
            'a code a shopper applied in the last hours',
            { lastWorkedAt: ago(2 * HOUR) },
        ],
        // A status this build does not know: nothing true can be said of it.
        ['a code with an unknown status', { status: 'added-later' }],
    ])('%s in the list: the run goes straight on', async (_name, over) => {
        stubs.codes = [code('GOOD', over), code('OTHER')]
        await startApplyingCoupons(REC)
        await cardUp()

        expect(stubs.tried).toEqual(['GOOD', 'OTHER'])
        expect(message()).not.toBe(LINE)
        expect(button()).toBeNull()
        expect(card().querySelector('#caramel-manual-feedback')).toBeTruthy()
    })

    it('a run carrying on after a reload goes straight on', async () => {
        stubs.codes = [code('ONE'), code('TWO')]
        await startApplyingCoupons(REC, { resumed: true })
        await cardUp()

        expect(stubs.tried).toEqual(['ONE', 'TWO'])
        expect(message()).not.toBe(LINE)
    })

    it('no codes at all: the card says what it said before', async () => {
        await startApplyingCoupons(REC)
        await cardUp()

        expect(message()).toBe(
            "No codes for this store just yet — we're working on it.",
        )
        expect(button().textContent).toBe('Got it')
        expect(stubs.tried).toEqual([])
    })

    it('an empty cart: the card says that, not this', async () => {
        stubs.cart = { ...cart(), item_count: 0, total_price: 0 }
        stubs.codes = [code('ONE')]
        await startApplyingCoupons(REC)
        await cardUp()

        expect(message()).toContain('Your cart is empty')
        expect(stubs.tried).toEqual([])
    })

    it('every code already tried here: the card says that instead', async () => {
        stubs.codes = [code('ONE')]
        await startApplyingCoupons(REC, { resumed: true })
        await cardUp()
        document.body.innerHTML = ''
        await startApplyingCoupons(REC)
        await cardUp()

        expect(message()).toContain('We already tried these codes')
        expect(button()).toBeNull()
    })
})
