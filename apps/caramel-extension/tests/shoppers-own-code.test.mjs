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
import {
    caramelArrivedCodeList,
    caramelArrivedMessage,
    caramelCodeInRow,
    caramelPaysMore,
} from '../coupon-own-discount.js'
import { startApplyingCoupons } from '../coupon-runner.js'
import {
    caramelHeldArrived,
    caramelHoldArrived,
    caramelMarkPendingSubmit,
} from '../dom-utils.js'
import {
    _caramelResetCachedCodes,
    getDomainRecord,
    startCheckoutDetection,
} from '../store-detect.js'
import { tabHandoffBackground } from './_tab-handoff-background.mjs'

// A shopper who presses our button with a code of their own on the cart never
// ends up paying more than before.
//
// Many stores take one code at a time: ours goes in, theirs comes off. If ours
// is weaker they pay more, so theirs goes back on, also in a store that reloads
// after every code. A code we could not put back is not pushed out at all.

const handoffs = tabHandoffBackground()
const stubs = vi.hoisted(() => ({ ours: [], cards: [], outcomes: [] }))

vi.mock('../coupon-fetch.js', async importOriginal => ({
    ...(await importOriginal()),
    getCoupons: async () => stubs.ours,
    fetchCoupons: async () => stubs.ours,
}))
vi.mock('../UI-helpers.js', async importOriginal => ({
    ...(await importOriginal()),
    showTestingModal: async () => {},
    updateTestingModal: async () => {},
    hideTestingModal: () => {},
    showFinalModal: (...args) => stubs.cards.push(args),
    insertCaramelPrompt: async () => {},
}))

const REC = {
    domain: location.hostname,
    couponInput: '#promo',
    couponSubmit: '#apply',
    priceContainer: '#total',
    successIndicator: '.applied-coupon',
    errorIndicator: '.error',
    couponRemove: '.applied-coupon .remove-coupon',
}
const VALUE = {
    MYOWN20: 20,
    '10WELCOME': 20,
    FRIENDS: 20,
    REWARDS: 20,
    WEAK10: 10,
    SAME20: 20,
    BEST30: 30,
    ZERO: 0,
}

// The made-up store: $100.00 of goods, codes that replace each other or add up.
const shop = {}
const total = () => 100 - shop.on.reduce((sum, c) => sum + VALUE[c], 0)
function draw() {
    document.getElementById('total').textContent =
        `${shop.fullPriceToo ? '$100.00 ' : ''}$${total().toFixed(2)}`
    document.getElementById('rows').innerHTML = shop.on
        .map(
            c =>
                `<div class="applied-coupon">${shop.html?.(c) ?? `<span>${shop.row(c)} -$${VALUE[c]}.00</span>`}` +
                `<form><button type="button" class="remove-coupon" data-code="${c}">Remove</button></form></div>`,
        )
        .join('')
}
function openShop(options) {
    Object.assign(
        shop,
        {
            on: ['MYOWN20'],
            single: true,
            onlyOnce: false,
            fullPriceToo: false,
            row: c => `Coupon ${c}`,
            html: null,
            tried: [],
        },
        options,
    )
    document.body.innerHTML =
        '<div id="summary"><div id="rows"></div><div id="total"></div></div>' +
        '<div><input id="promo" type="text" /><button type="button" id="apply">Apply coupon</button><p class="error"></p></div>'
    draw()
    document.getElementById('apply').addEventListener('click', () => {
        const box = document.getElementById('promo')
        const code = box.value.trim().toUpperCase()
        shop.tried.push(code)
        setTimeout(() => {
            const refused =
                !(code in VALUE) || (shop.onlyOnce && code === 'MYOWN20')
            document.querySelector('.error').textContent = refused
                ? `Coupon code "${code}" is not valid.`
                : ''
            if (refused) return
            shop.on = shop.single ? [code] : [...new Set([...shop.on, code])]
            box.value = ''
            draw()
        }, 120)
    })
    document.getElementById('rows').addEventListener('click', e => {
        const { code } = e.target.dataset
        if (!code) return
        shop.on = shop.on.filter(c => c !== code)
        setTimeout(draw, 50)
    })
}
const ours = (...codes) => {
    stubs.ours = codes.map((code, i) => ({ code, id: `id${i}` }))
}
async function finish(run) {
    let done = false
    run.finally(() => {
        done = true
    })
    for (let t = 0; t < 120000 && !done; t += 50)
        await vi.advanceTimersByTimeAsync(50)
    expect(done).toBe(true)
    await run
}
const press = () => finish(startApplyingCoupons({ ...REC }))
const card = () => ({
    saved: stubs.cards.at(-1)?.[0],
    code: stubs.cards.at(-1)?.[1],
    text: stubs.cards.at(-1)?.[2],
    codes: (stubs.cards.at(-1)?.[4] ?? []).map(c => c.code),
})

beforeAll(() => {
    globalThis.chrome = {
        runtime: {
            lastError: undefined,
            sendMessage: (message, cb) => {
                if (handoffs.answers(message, cb)) return
                if (message.action === 'reportOutcome')
                    stubs.outcomes.push(message.outcome)
                cb?.({})
            },
        },
        storage: {
            local: { get: (_k, cb) => cb?.({}), set: (_i, cb) => cb?.() },
            sync: { get: (_k, cb) => cb?.({}), set: (_i, cb) => cb?.() },
            session: { get: (_k, cb) => cb?.({}), set: (_i, cb) => cb?.() },
        },
    }
    initCaramelBase()
    const { Element, HTMLElement } = globalThis.window ?? globalThis
    Element.prototype.checkVisibility = () => true
    Element.prototype.scrollIntoView = () => {}
    Element.prototype.getBoundingClientRect = () => ({
        width: 100,
        height: 20,
        top: 10,
        left: 10,
        right: 110,
        bottom: 30,
        x: 10,
        y: 10,
    })
    Object.defineProperty(HTMLElement.prototype, 'innerText', {
        configurable: true,
        get() {
            return this.textContent
        },
        set(v) {
            this.textContent = v
        },
    })
})

beforeEach(() => {
    vi.useFakeTimers()
    handoffs.reset()
    sessionStorage.clear()
    vi.stubGlobal('fetch', async () => {
        throw new Error('no cart endpoint')
    })
    globalThis._caramelCancelled = false
    stubs.cards = []
    stubs.outcomes = []
    _caramelResetCachedCodes()
    getDomainRecord.cache = [REC]
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('a cart with the shopper’s own code, store takes one code at a time', () => {
    it('puts theirs back when ours is weaker, and says so', async () => {
        openShop()
        ours('WEAK10')
        await press()

        expect(shop.on).toEqual(['MYOWN20'])
        expect(card().saved).toBe(0)
        expect(card().text).toBe(
            "Your MYOWN20 is still your best deal: none of the codes we tried beat it, and we've put it back on your cart.",
        )
        expect(card().codes).not.toContain('MYOWN20')
    })

    it('puts theirs back when ours is worth the same', async () => {
        openShop()
        ours('SAME20')
        await press()

        expect(shop.on).toEqual(['MYOWN20'])
        expect(card().code).toBeNull()
    })

    it('keeps ours when it beats theirs, and counts only the difference', async () => {
        openShop()
        ours('WEAK10', 'BEST30')
        await press()

        expect(shop.on).toEqual(['BEST30'])
        expect(card()).toMatchObject({ saved: 10, code: 'BEST30' })
    })

    it('never calls a higher price a saving because the full price stands beside it', async () => {
        openShop({ fullPriceToo: true })
        ours('WEAK10')
        await press()

        expect(total()).toBe(80)
        expect(card().saved).toBe(0)
        expect(stubs.outcomes).not.toContain('worked')
    })

    it('says that theirs is gone, with both sums, when the store refuses it', async () => {
        openShop({ onlyOnce: true })
        ours('WEAK10')
        await press()

        expect(total()).toBe(90)
        expect(card().text).toBe(
            "The store took your MYOWN20 off while we were testing codes, and we couldn't put it back. Your total was $80.00 and is now $90.00. Try putting MYOWN20 back in before you pay.",
        )
        expect(card().codes[0]).toBe('MYOWN20')
    })

    it.each([
        ['MYOWN20', c => `<span>${c}</span><span>-$20.00</span>`],
        ['MYOWN20', c => `<b>${c}</b><i>Applied</i>`],
        ['10WELCOME', c => `<span>${c} -$20.00</span>`],
        ['FRIENDS', c => `<span>${c} 20% OFF</span>`],
    ])('puts %s back as the row prints it, case %#', async (theirs, html) => {
        openShop({ on: [theirs], html })
        ours('WEAK10')
        await press()

        expect(shop.on).toEqual([theirs])
        expect(shop.tried).toEqual(['WEAK10', theirs])
        expect(card().text).toContain(`Your ${theirs} is still your best deal`)
    })

    it('does not take a word of the row for a code', async () => {
        openShop({ on: ['REWARDS'], row: c => c })
        ours('WEAK10')
        await press()

        expect(shop.tried).toEqual([])
        expect(card().text).not.toContain('REWARDS')
    })

    it('still marks the codes the store refused in the list', async () => {
        openShop()
        ours('WEAK10', 'NOPE1')
        await press()

        expect(total()).toBe(80)
        expect(
            stubs.cards.at(-1)[4].find(c => c.code === 'NOPE1'),
        ).toMatchObject({ rejected: true })
    })

    it('tries nothing when the page does not name their code', async () => {
        openShop({ row: () => 'Discount applied' })
        ours('BEST30')
        await press()

        expect(shop.tried).toEqual([])
        expect(card().text).toContain("so we didn't try ours")
    })

    it('puts theirs back when the shopper stops the run', async () => {
        openShop()
        ours('WEAK10', 'NOPE1', 'NOPE2')
        const run = startApplyingCoupons({ ...REC })
        while (shop.on[0] !== 'WEAK10') await vi.advanceTimersByTimeAsync(50)
        globalThis._caramelCancelled = true
        await finish(run)

        expect(shop.on).toEqual(['MYOWN20'])
        expect(stubs.cards).toEqual([])
    })
})

describe('a cart with the shopper’s own code, codes add up', () => {
    it('adds ours and leaves theirs on', async () => {
        openShop({ single: false })
        ours('WEAK10')
        await press()

        expect(shop.on).toEqual(['MYOWN20', 'WEAK10'])
        expect(card()).toMatchObject({ saved: 10, code: 'WEAK10' })
    })
})

describe('the page a store loads after a code', () => {
    // What the page before left behind: their code and sum, ours just sent.
    async function afterReload({ on, sent, paidBefore, stage }) {
        openShop({ on })
        await caramelHoldArrived({ code: 'MYOWN20', prices: [80], stage })
        if (sent) await caramelMarkPendingSubmit(sent, 'id0', [paidBefore])
        await finish(startCheckoutDetection())
    }

    it('puts theirs back when no code of ours is left to try', async () => {
        ours('WEAK10')
        await afterReload({ on: ['WEAK10'], sent: 'WEAK10', paidBefore: 80 })

        expect(shop.on).toEqual(['MYOWN20'])
        expect(card().text).toContain('MYOWN20 is still your best deal')
        expect(await caramelHeldArrived()).toBeNull()
    })

    it('does not call it a win when ours only beats the page before', async () => {
        ours('WEAK10')
        await afterReload({ on: ['WEAK10'], sent: 'WEAK10', paidBefore: 100 })

        expect(card().saved).toBe(0)
        expect(stubs.outcomes).not.toContain('worked')
        expect(total()).toBe(80)
    })

    it('counts the saving from what they paid before the run', async () => {
        ours('BEST30')
        await afterReload({ on: ['BEST30'], sent: 'BEST30', paidBefore: 90 })

        expect(card()).toMatchObject({ saved: 10, code: 'BEST30' })
        expect(shop.on).toEqual(['BEST30'])
    })

    it('says how putting it back went, when that reloaded the page too', async () => {
        ours('WEAK10')
        await afterReload({ on: ['MYOWN20'], stage: 'back' })
        expect(card().text).toContain("we've put it back on your cart")

        await afterReload({ on: ['WEAK10'], stage: 'back' })
        expect(card().text).toContain("we couldn't put it back")
        expect(card().codes[0]).toBe('MYOWN20')
    })

    it('does not advise pasting another code over theirs', async () => {
        ours('NOPE1')
        await afterReload({ on: ['MYOWN20'], sent: 'NOPE1', paidBefore: 80 })

        expect(card().text).toContain("may replace what you've got")
        expect(card().text).not.toContain('copy another code below')
    })
})

describe('reading the row and the sums', () => {
    it.each([
        ['Coupon MYOWN20 -$20.00', 'MYOWN20'],
        ['Coupon: myown20 -$20.00', 'myown20'],
        ['SUMMER Remove', 'SUMMER'],
        ['Discount applied -$20.00', null],
        ['Promo code REMOVE', null],
        ['MYOWN20 and OTHER15', null],
        [['MYOWN20', '-$20.00'], 'MYOWN20'],
        [['MYOWN20', 'Applied'], 'MYOWN20'],
        ['Coupon:MYOWN20$20.00 off', 'MYOWN20'],
        ['MYOWN20-$20.00', 'MYOWN20'],
        ['MYOWN20 -20USD', 'MYOWN20'],
        ['Discount (MYOWN20) -€20', 'MYOWN20'],
        ['GUTSCHEIN MYOWN20 -20 €', 'MYOWN20'],
        ['Coupon: 20OFF -$20.00', '20OFF'],
        ['10WELCOME -$10.00', '10WELCOME'],
        ['2027NEWYEAR -$10', '2027NEWYEAR'],
        ['WELCOME 10% OFF', 'WELCOME'],
        ['SUMMER.SALE -$10', 'SUMMER.SALE'],
        ['FREESHIP You save USD 10', 'FREESHIP'],
        ['welcome -$10.00', null],
        ['RABATT -20 €', null],
        ['PROMO CODE APPLIED -$20', null],
        ['MEMBER PRICE -$20', null],
        ['YOUR DISCOUNT -$20', null],
        ['REWARDS -$20', null],
        ['SALE -$20', null],
        ['', null],
    ])('%s → %s', (text, code) => {
        expect(caramelCodeInRow(text)).toBe(code)
    })

    it.each([
        ['higher total', [80], [90], true],
        ['lower total', [80], [70], false],
        ['nothing moved', [100, 80], [100, 80], false],
        ['full price beside the total, higher', [100, 80], [100, 90], true],
        ['full price beside the total, lower', [100, 80], [100, 70], false],
        ['discount gone, one number left', [100, 80], [100], true],
        ['no total to read', [80], [], null],
    ])('%s', (_name, before, now, more) => {
        expect(caramelPaysMore(before, now)).toBe(more)
    })

    it('names no sums when the box held more than the total', () => {
        const text = caramelArrivedMessage({
            restored: false,
            code: 'MYOWN20',
            before: [100, 80],
            now: [100, 90],
        })
        expect(text).not.toContain('$')
    })

    it('offers their code first only when it is not back on', () => {
        const codes = [{ code: 'WEAK10' }, { code: 'MYOWN20' }]
        const names = given =>
            caramelArrivedCodeList({ code: 'MYOWN20', ...given }, codes).map(
                c => c.code,
            )
        expect(names({ restored: true })).toEqual(['WEAK10'])
        expect(names({ restored: false })).toEqual(['MYOWN20', 'WEAK10'])
    })
})
