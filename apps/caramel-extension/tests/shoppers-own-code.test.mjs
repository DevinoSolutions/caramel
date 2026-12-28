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
    MID15: 15,
    HUGE85: 85,
    MyOwn20: 20,
    welcome: 15,
    SAVE20: 20,
    VIP10: 20,
    FALL25: 20,
}

// The made-up store: $100.00 of goods, codes that replace each other or add up.
const shop = {}
// `offer`: $20.00 the store gives by itself while no code is on the cart.
const offerOn = () => shop.offer && !shop.on.length && !shop.offerGone
const total = () =>
    100 - (offerOn() ? 20 : shop.on.reduce((sum, c) => sum + VALUE[c], 0))
function draw() {
    if (shop.on.length && shop.offer === 'once') shop.offerGone = true
    document.getElementById('total').textContent =
        shop.box?.(total()) ??
        `${shop.fullPriceToo ? '$100.00 ' : ''}$${total().toFixed(2)}`
    document.getElementById('rows').innerHTML = (shop.unnamed ? [] : shop.on)
        .map(
            c =>
                `<div class="applied-coupon">${shop.html?.(c) ?? `<span>${shop.row(c)} -$${VALUE[c]}.00</span>`}` +
                (shop.bare === true || (shop.bare && shop.bare(c))
                    ? '</div>'
                    : `<form><button type="button" class="remove-coupon" data-code="${c}">Remove</button></form></div>`),
        )
        .join('')
    if (offerOn())
        document.getElementById('rows').innerHTML =
            '<div class="applied-coupon"><span>Discount -$20.00</span></div>'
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
            bare: false,
            unnamed: false,
            box: null,
            offer: false,
            offerGone: false,
            exact: false,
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
        const code = shop.exact
            ? box.value.trim()
            : box.value.trim().toUpperCase()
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
const press = rec => finish(startApplyingCoupons({ ...REC, ...rec }))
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

    it('says so after a stop when theirs would not go back on and they pay more', async () => {
        openShop({ onlyOnce: true })
        ours('WEAK10', 'NOPE1', 'NOPE2')
        const run = startApplyingCoupons({ ...REC })
        while (shop.on[0] !== 'WEAK10') await vi.advanceTimersByTimeAsync(50)
        globalThis._caramelCancelled = true
        await finish(run)

        expect(total()).toBe(90)
        expect(stubs.cards).toHaveLength(1)
        expect(card().text).toBe(
            "The store took your MYOWN20 off while we were testing codes, and we couldn't put it back. Your total was $80.00 and is now $90.00. Try putting MYOWN20 back in before you pay.",
        )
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

describe('what the order says beside the total', () => {
    const discountRow = t =>
        `Subtotal $100.00 Discount -$${100 - t}.00 Total $${t}.00`
    const savedLine = t => `Total $${t}.00 You saved $${200 - t}.00`

    it('keeps a much better code of ours although the discount line grew', async () => {
        openShop({ box: discountRow })
        ours('HUGE85')
        await press()

        expect(shop.on).toEqual(['HUGE85'])
        expect(card()).toMatchObject({ saved: 65, code: 'HUGE85' })
    })

    it.each([
        ['a discount line', discountRow],
        ['a "you saved" line', savedLine],
    ])('sees through %s that ours is weaker', async (_name, box) => {
        openShop({ box })
        ours('WEAK10')
        await press()

        expect(shop.on).toEqual(['MYOWN20'])
        expect(card().saved).toBe(0)
        expect(stubs.outcomes).not.toContain('worked')
    })

    it('puts theirs back, and claims nothing, when the amounts disagree', async () => {
        openShop({
            box: t => (t === 80 ? 'A $80.00 B $5.00' : 'A $75.00 B $30.00'),
        })
        ours('WEAK10')
        await press()

        expect(shop.on).toEqual(['MYOWN20'])
        expect(card().saved).toBe(0)
        expect(card().text).toContain(
            "We couldn't tell if one of our codes beats",
        )
    })
})

describe('reading the shopper’s own code off the cart', () => {
    it.each([['WEAK10'], ['WEAK10', 'MID15']])(
        'finds it when the store’s success message is not its row: %s %s',
        async (...codes) => {
            openShop({ row: c => `Coupon ${c}` })
            ours(...codes.filter(Boolean))
            await press({
                successIndicator: '.coupon-message',
                couponRemove: '.remove-coupon',
            })

            expect(shop.on).toEqual(['MYOWN20'])
            expect(stubs.outcomes).not.toContain('worked')
        },
    )

    it('still tries the code a banner advertises', async () => {
        openShop({ on: [] })
        document
            .getElementById('summary')
            .insertAdjacentHTML(
                'beforeend',
                '<div class="applied-coupon">Use code BEST30 for $30 off</div>',
            )
        ours('BEST30')
        await press()

        expect(shop.on).toEqual(['BEST30'])
        expect(card()).toMatchObject({ saved: 30, code: 'BEST30' })
    })

    it('puts back a code that is listed without a remove button', async () => {
        openShop({ html: c => `<span>Coupon ${c}: -$${VALUE[c]}.00</span>` })
        document.getElementById('rows').innerHTML = document
            .getElementById('rows')
            .innerHTML.replace(/<form>.*<\/form>/, '')
        ours('WEAK10')
        await press()

        expect(shop.on).toEqual(['MYOWN20'])
    })

    it('types it the way the page spells it', async () => {
        openShop({ on: ['MyOwn20'], exact: true })
        ours('WEAK10')
        await press()

        expect(shop.on).toEqual(['MyOwn20'])
        expect(card().text).toContain('Your MyOwn20 is still your best deal')
    })

    it.each([
        ['a second code it cannot read', ['MYOWN20', 'welcome'], c => c],
        ['an amount', ['MYOWN20'], () => 'Rabatt −20kr'],
    ])('tries nothing beside %s', async (_name, on, row) => {
        openShop({ on, html: c => `<span>${row(c)}</span>` })
        ours('WEAK10')
        await press()

        expect(shop.tried).toEqual([])
        expect(shop.on).toEqual(on)
        expect(card().text).toContain("so we didn't try ours")
    })

    it('says so when theirs is the only code there is', async () => {
        openShop()
        ours('MYOWN20')
        await press()

        expect(shop.tried).toEqual([])
        expect(card().text).toBe(
            'Your cart already has MYOWN20 on it, and we had no other code to try.',
        )
        expect(card().codes).toEqual([])
    })
})

describe('codes, amounts and banners that look like each other', () => {
    const OWN = ['SAVE20', 'VIP10', 'FALL25'].flatMap(own => [
        [own, 'with', false],
        [own, 'without', true],
    ])
    it.each(OWN)(
        'beats %s on a row %s a remove button',
        async (own, _w, bare) => {
            openShop({ on: [own], bare })
            ours('WEAK10', 'BEST30')
            await press()

            expect(shop.on).toEqual(['BEST30'])
            expect(card()).toMatchObject({ saved: 10, code: 'BEST30' })
        },
    )
    it.each(OWN)(
        'puts %s back on a row %s a remove button',
        async (own, _w, bare) => {
            openShop({ on: [own], bare })
            ours('WEAK10')
            await press()

            expect(shop.tried).toContain('WEAK10')
            expect(shop.on).toEqual([own])
        },
    )

    it('puts ours back when taking it off left them paying more', async () => {
        openShop({
            html: c =>
                `<span>${c === 'MYOWN20' ? 'Discount' : c} -$${VALUE[c]}.00</span>`,
            bare: c => c === 'MYOWN20',
        })
        ours('WEAK10')
        await press()

        expect(shop.on).toEqual(['WEAK10'])
        expect(card().text).toContain('went up')
    })

    it.each([
        [
            'a discount row that only names the code',
            t => `Subtotal $100 MYOWN20 -$${100 - t} Total $${t}`,
            10,
        ],
        [
            'shipping that appears',
            t =>
                t === 70
                    ? 'Subtotal $70 Shipping $5 Total $75'
                    : `Subtotal $${t} Total $${t}`,
            5,
        ],
        [
            '"Coupon applied" before the subtotal',
            t => `Items $100 Coupon applied Subtotal $${t}`,
            10,
        ],
        [
            'Dutch',
            t => `Subtotaal €100 Kortingscode toegepast Totaal €${t}`,
            10,
        ],
        [
            'Swedish',
            t => `Delsumma 100 kr Rabattkod tillagd Totalt ${t} kr`,
            10,
        ],
    ])('keeps a better code of ours: %s', async (_name, box, saved) => {
        openShop({ box })
        ours('BEST30')
        await press()

        expect(shop.on).toEqual(['BEST30'])
        expect(card()).toMatchObject({ saved, code: 'BEST30' })
    })

    it.each([
        ['Use code SUMMER30 - $30 off your order'],
        ['Use code SPRING-30 today'],
        ['Code SPRING-30'],
    ])('does not take a banner for their code: %s', async text => {
        openShop({ on: [] })
        document
            .getElementById('summary')
            .insertAdjacentHTML(
                'beforeend',
                `<div class="applied-coupon">${text}</div>`,
            )
        ours('BEST30')
        await press()

        expect(shop.on).toEqual(['BEST30'])
    })

    it('does not take a product for a coupon', async () => {
        openShop({ on: [] })
        document
            .getElementById('summary')
            .insertAdjacentHTML(
                'beforeend',
                '<div class="line"><span>Blue shirt, Product code: 48213</span><button type="button" aria-label="Remove Blue shirt">x</button></div>',
            )
        ours('BEST30')
        await press({ couponRemove: '[aria-label*="Remove"]' })

        expect(shop.on).toEqual(['BEST30'])
    })

    it('tries nothing when one element holds two codes and one is unreadable', async () => {
        openShop({ on: ['MYOWN20', 'welcome'], html: c => `<span>${c}</span>` })
        await press({
            successIndicator: '#rows',
            couponRemove: '.remove-coupon',
        })

        expect(shop.tried).toEqual([])
        expect(shop.on).toEqual(['MYOWN20', 'welcome'])
    })
})

describe('what the page calls the total', () => {
    const sum = n => `$${n.toFixed(2)}`
    const offOf = t => sum(100 - t)

    // Each box holds the total and an amount that is not it.
    const BOXES = {
        'coupon savings behind it': t =>
            `Subtotal $100.00 Total ${sum(t)} Total coupon savings ${offOf(t)}`,
        'promo savings behind it': t =>
            `Subtotal $100.00 Total ${sum(t)} Total promo savings ${offOf(t)}`,
        'you saved behind it': t =>
            `Subtotal $100.00 Total ${sum(t)} Total you saved ${offOf(t)}`,
        'French savings': t => `Total ${sum(t)} Total remises ${offOf(t)}`,
        'Spanish savings': t => `Total ${sum(t)} Total descuentos ${offOf(t)}`,
        'German savings': t =>
            `Gesamtsumme ${sum(t)} Gesamtersparnis ${offOf(t)}`,
        'Dutch savings': t => `Totaal ${sum(t)} Totaal korting ${offOf(t)}`,
        'the amount due': t =>
            `Order total $100.00 Discount -${offOf(t)} Amount due ${sum(t)}`,
        'the retail value': t => `Total ${sum(t)} Total retail value $100.00`,
        'a monthly price': t =>
            `Total ${sum(t)} Recurring total $100.00 / month`,
        'a saved line behind it': t =>
            `Subtotal $100.00 Total ${sum(t)} Saved ${offOf(t)}`,
        'a German saved line': t =>
            `Zwischensumme $100.00 Gesamtsumme ${sum(t)} Rabatt ${offOf(t)}`,
        'the tax before it': t =>
            `Total Including ${sum(t / 6)} in taxes ${sum(t)}`,
        'the taxes behind it': t => `Total ${sum(t)} Total taxes ${sum(t / 5)}`,
        'the number of items': t =>
            `Subtotal $100.00 Total (2 items) ${sum(t)}`,
        'the tax included': t => `Subtotal $100.00 Total incl. VAT ${sum(t)}`,
        'a total after the discount': t =>
            `Total $100.00 Discount -${offOf(t)} Total after discount ${sum(t)}`,
        'a Spanish one after it': t =>
            `Total $100.00 Descuento -${offOf(t)} Total con descuento ${sum(t)}`,
        'a German total with its tax rate': t =>
            `Summe $100.00 Rabatt -${offOf(t)} Gesamtsumme inkl. 19% MwSt. ${sum(t)}`,
        'you pay': t => `Total $100.00 Discount -${offOf(t)} You pay ${sum(t)}`,
        'to pay': t =>
            `Order total $100.00 Discount -${offOf(t)} To pay ${sum(t)}`,
        'a final price': t =>
            `Total price $100.00 Coupon -${offOf(t)} Final price ${sum(t)}`,
        'a name nobody knows': t =>
            `Total $100.00 Discount -${offOf(t)} Zu Lasten ${sum(t)}`,
        'a Swedish total': t =>
            `Delsumma ${sum(t)} Frakt $0.00 Att betala ${sum(t)}`,
        'the discount in brackets and the tax behind it': t =>
            `Total before discount $100.00 Total TTC $100.00 ${sum(t)}` +
            (t < 100 ? ` Coupon discount (${offOf(t)})` : '') +
            ` VAT included ${sum(t / 6)} Compare at $140.00`,
        'pay now, the discount elsewhere': t =>
            `Total $100.00 Pay now ${sum(t)}`,
        'an unknown name, the discount elsewhere': t =>
            `Total $100.00 Netto ${sum(t)} incl. ${sum(t / 6)} tax`,
        'saved right behind a total': t =>
            `Total $100.00 ${offOf(t)} saved Total incl. tax ${sum(t)}`,
        'saved in front of the total after the discount': t =>
            `Total before discount $100.00 ${offOf(t)} saved Total after discount ${sum(t)} VAT included ${sum(t / 6)}`,
        'the steps to free shipping': t =>
            `Total ${sum(t)} Free shipping over $150.00`,
        'four payments': t => `Total ${sum(t)} or 4 payments of ${sum(t / 4)}`,
    }
    const all = Object.keys(BOXES)

    it.each(all)('keeps theirs when ours is weaker: %s', async name => {
        openShop({ box: BOXES[name] })
        ours('WEAK10')
        await press()

        expect(total()).toBe(80)
        expect(card().saved).toBe(0)
        expect(stubs.outcomes).not.toContain('worked')
    })

    it.each(all)('takes ours when it is cheaper: %s', async name => {
        openShop({ box: BOXES[name] })
        ours('WEAK10', 'BEST30')
        await press()

        expect(total()).toBe(70)
        expect(card().text ?? '').not.toContain('still your best deal')
    })

    it.each(all)('keeps the offer of the store: %s', async name => {
        openShop({ on: [], offer: true, box: BOXES[name] })
        ours('WEAK10')
        await press()

        expect(total()).toBe(80)
        expect(card().saved).toBe(0)
    })

    it.each(all)('beats the offer of the store: %s', async name => {
        openShop({ on: [], offer: true, box: BOXES[name] })
        ours('BEST30')
        await press()

        expect(total()).toBe(70)
        expect(card().text ?? '').not.toContain('beat it')
    })

    it.each(all)('names no sum that is not the total: %s', async name => {
        openShop({ onlyOnce: true, box: BOXES[name] })
        ours('WEAK10')
        await press()

        const said = (card().text ?? '').match(/\$\d+\.\d\d/g) ?? []
        for (const s of said) expect(['$80.00', '$90.00']).toContain(s)
    })

    it('says the whole saving when the total stands there without and with tax', async () => {
        openShop({
            box: t =>
                `Total excl. GST ${sum(t)} GST ${sum(t / 10)} Total incl. GST ${sum(t * 1.1)}`,
        })
        ours('BEST30')
        await press()

        expect(total()).toBe(70)
        expect(card().saved).toBeCloseTo(11)
    })

    it('says the saving of the total, not of the tax in it', async () => {
        openShop({
            box: BOXES['saved in front of the total after the discount'],
        })
        ours('BEST30')
        await press()

        expect(card().saved).toBeCloseTo(10)
    })

    it('goes on after a code that only equals theirs', async () => {
        openShop({})
        ours('WEAK10', 'SAME20', 'BEST30')
        await press()

        expect(total()).toBe(70)
        expect(card().code).toBe('BEST30')
    })

    it('does not say ours lost when the total could not be read', async () => {
        openShop({
            on: [],
            offer: true,
            box: t =>
                t === 70
                    ? 'Now $95.00 Fees $75.00 Pay $70.00'
                    : `Now ${sum(t)}`,
        })
        ours('BEST30')
        await press()

        expect(total()).toBe(80)
        expect(card().text).not.toContain('beat it')
    })

    it.each([null, t => `Subtotal $100.00 Total ${sum(t)}`])(
        'leaves the lesser harm when the offer does not come back',
        async box => {
            openShop({ on: [], offer: 'once', box })
            ours('WEAK10')
            await press()

            expect(total()).toBe(90)
            expect(card().text).toContain('Your total went up')
        },
    )

    it.each([
        ['with code', c => `<span>Discount with code ${c} -$20.00</span>`],
        ['a percentage', c => `<span>Coupon ${c} -20%</span>`],
        ['off', c => `<span>Coupon ${c} $20.00 off</span>`],
    ])('puts back a code listed without a button: %s', async (_name, html) => {
        for (const bare of [true, c => c === 'MYOWN20']) {
            openShop({
                html: c => (c === 'MYOWN20' ? html(c) : `<span>${c}</span>`),
                bare,
                box: t => `Subtotal $100.00 Total ${sum(t)}`,
            })
            ours('WEAK10')
            await press()

            expect(shop.on).toEqual(['MYOWN20'])
        }
    })

    it('counts the code we tried in plain words', async () => {
        openShop({ on: [], offer: true })
        ours('WEAK10')
        await press()

        expect(card().text ?? '').not.toContain('none of the 1 code')
    })

    it.each([
        '<span>Blue shirt</span><span>Product code: 48213</span>',
        '<span>Blue shirt $105.00</span><span>Sale discount -$5.00</span>',
    ])('tries ours beside a product line: %s', async line => {
        openShop({ on: [] })
        document
            .getElementById('summary')
            .insertAdjacentHTML(
                'beforeend',
                `<div class="line">${line}<button type="button" aria-label="Remove item">x</button></div>`,
            )
        ours('BEST30')
        await press({ couponRemove: '[aria-label*="Remove"]' })

        expect(shop.on).toEqual(['BEST30'])
    })

    it('counts a wrapper and the button inside it once', async () => {
        openShop({
            html: c =>
                `<span>Coupon ${c} -$20.00</span><span class="remove-coupon"><button type="button" class="remove-coupon" data-code="${c}">x</button></span>`,
            bare: true,
        })
        ours('BEST30')
        await press()

        expect(shop.on).toEqual(['BEST30'])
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

    it('keeps ours when it is cheaper, with the full price beside the total', async () => {
        ours('BEST30')
        openShop({ on: ['BEST30'], fullPriceToo: true })
        await caramelHoldArrived({ code: 'MYOWN20', prices: [100, 80] })
        await caramelMarkPendingSubmit('BEST30', 'id0', [100, 80])
        await finish(startCheckoutDetection())

        expect(shop.on).toEqual(['BEST30'])
        expect(card()).toMatchObject({ saved: 10, code: 'BEST30' })
    })

    it.each([[['WEAK10']], [[]]])(
        'puts theirs back when the run was cut off between two codes, %j on',
        async on => {
            ours('WEAK10', 'BEST30')
            await afterReload({ on })

            expect(shop.on).toEqual(['MYOWN20'])
            expect(card().text).toContain('MYOWN20')
            expect(await caramelHeldArrived()).toBeNull()
        },
    )

    it('puts theirs back on the same page with another slash at its end', async () => {
        ours('WEAK10')
        openShop({ on: [] })
        const was = location.pathname
        history.pushState({}, '', '/cart')
        await caramelHoldArrived({ code: 'MYOWN20', prices: [80] })
        history.pushState({}, '', '/cart/')
        await finish(startCheckoutDetection())

        expect(shop.on).toEqual(['MYOWN20'])
        history.pushState({}, '', was)
    })

    it('forgets their code once the order is placed', async () => {
        openShop({ on: [] })
        const was = location.pathname
        await caramelHoldArrived({ code: 'MYOWN20', prices: [80] })
        history.pushState({}, '', '/checkout/thank-you')
        await finish(startCheckoutDetection())

        expect(await caramelHeldArrived()).toBeNull()
        history.pushState({}, '', was)
    })

    it('leaves a cart alone that still has theirs, even at a higher total', async () => {
        ours('WEAK10')
        openShop({ on: ['MYOWN20'], box: () => '$180.00' })
        await caramelHoldArrived({ code: 'MYOWN20', prices: [80] })
        await finish(startCheckoutDetection())

        expect(shop.tried).toEqual([])
        expect(stubs.cards).toEqual([])
    })

    const NOT_SEEN = /took your|couldn't put it back/

    it('waits for the cart when the shopper left for a page without one', async () => {
        ours('WEAK10')
        openShop({ on: ['WEAK10'] })
        await caramelHoldArrived({ code: 'MYOWN20', prices: [80] })
        await caramelMarkPendingSubmit('WEAK10', 'id0', [80])
        const cart = document.body.innerHTML
        const cartPath = location.pathname
        history.pushState({}, '', '/products/blue-shirt')
        document.body.innerHTML = '<h1>Blue shirt</h1>'
        await finish(startCheckoutDetection())
        expect(card().text ?? '').not.toMatch(NOT_SEEN)
        expect(await caramelHeldArrived()).not.toBeNull()

        history.pushState({}, '', cartPath)
        expect(cart).toContain('WEAK10')
        openShop({ on: ['WEAK10'] })
        await finish(startCheckoutDetection())
        expect(shop.on).toEqual(['MYOWN20'])
    })

    it('puts theirs back at another address that still has the promo box', async () => {
        ours('WEAK10')
        openShop({ on: [] })
        await caramelHoldArrived({ code: 'MYOWN20', prices: [80] })
        await caramelMarkPendingSubmit('WEAK10', 'id0', [80])
        const cartPath = location.pathname
        history.pushState({}, '', '/cart/coupon')
        await finish(startCheckoutDetection())
        history.pushState({}, '', cartPath)

        expect(shop.on).toEqual(['MYOWN20'])
    })

    it('does not blame the store for the shipping of the next step', async () => {
        ours('WEAK10')
        openShop({ on: ['MYOWN20'], html: () => '', box: () => 'Total $92.00' })
        shop.unnamed = true
        draw()
        await caramelHoldArrived({ code: 'MYOWN20', prices: [80] })
        await caramelMarkPendingSubmit('WEAK10', 'id0', [80])
        const cartPath = location.pathname
        history.pushState({}, '', '/checkout/shipping')
        await finish(startCheckoutDetection())
        history.pushState({}, '', cartPath)

        expect(card().text).not.toMatch(NOT_SEEN)
    })

    it.each([['trying'], ['back']])(
        'says theirs is on when the cart grew meanwhile (%s)',
        async stage => {
            ours('WEAK10')
            openShop({
                on: [stage === 'back' ? 'MYOWN20' : 'WEAK10'],
                box: t => `$${t + 100}.00`,
            })
            await caramelHoldArrived({ code: 'MYOWN20', prices: [80], stage })
            await finish(startCheckoutDetection())

            expect(shop.on).toEqual(['MYOWN20'])
            expect(card().text).toContain('Your MYOWN20 is on your cart')
            expect(card().text).not.toMatch(NOT_SEEN)
        },
    )

    it('claims nothing beside an offer when the total never reads', async () => {
        ours('WEAK10')
        openShop({ on: [], box: () => 'Updating' })
        await caramelHoldArrived({ code: null, prices: [] })
        await caramelMarkPendingSubmit('WEAK10', 'id0', [])
        await finish(startCheckoutDetection())

        expect(card().text).not.toContain('beat it')
    })

    it('does not say theirs is back when only the price is', async () => {
        ours('SAME20')
        await afterReload({ on: ['SAME20'], stage: 'back' })

        expect(card().text).not.toContain("we've put it back")
        expect(card().text).toContain('Check your order summary')
    })

    it('does not say ours lost when the total cannot be read', async () => {
        ours('WEAK10')
        openShop({ on: ['WEAK10'], onlyOnce: true, box: () => 'Updating' })
        await caramelHoldArrived({ code: 'MYOWN20', prices: [80] })
        await caramelMarkPendingSubmit('WEAK10', 'id0', [80])
        await finish(startCheckoutDetection())

        expect(card().text).not.toContain('beat it')
    })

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
        ['Rabatt −20kr', null],
        ['AED50', null],
        ['CHF20', null],
        ['SUMMER20 -100kr', 'SUMMER20'],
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
        ['subtotal, tax and total, all higher', [80, 8, 88], [90, 9, 99], true],
        ['amounts that disagree', [80, 5], [75, 30], null],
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
