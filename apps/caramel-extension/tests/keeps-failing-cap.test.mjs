import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initCaramelBase } from '../caramel-base.js'
import {
    MAX_KEEPS_FAILING_TRIES,
    caramelCapKeepsFailing,
    caramelIsCodesOnlyStore,
} from '../coupon-fetch.js'
import { startApplyingCoupons } from '../coupon-runner.js'
import { tabHandoffBackground } from './_tab-handoff-background.mjs'
const handoffs = tabHandoffBackground()

// 2026-12-04. Two rules on what the runner TRIES, never on what the shopper
// can copy:
//  1. at most MAX_KEEPS_FAILING_TRIES codes shoppers keep reporting as failing
//     are tried per run, and a PROVEN code is never capped, so reports, honest
//     or forged, cannot stop a verified code being tried;
//  2. Amazon's seller/product codes are shown, not tried (they never won a
//     shopper try on any Amazon domain).
// The harness is best-value-code.test.mjs's: the real ranking path, stubbed
// network and modal.

const stubs = vi.hoisted(() => ({
    applyViaDiscountLink: null,
    probeCartJson: null,
    getCoupons: null,
    updateTestingModal: null,
    finalModalCalls: [],
}))

vi.mock('../caramel-base.js', async importOriginal => {
    const actual = await importOriginal()
    return {
        ...actual,
        // Assigned by initCaramelBase(); a spread would freeze it at undefined.
        get currentBrowser() {
            return actual.currentBrowser
        },
        sleep: async () => {},
        caramelRecordSaving: () => {},
    }
})
vi.mock('../coupon-apply.js', async importOriginal => ({
    ...(await importOriginal()),
    probeCartJson: (...args) => stubs.probeCartJson(...args),
    applyViaDiscountLink: (...args) => stubs.applyViaDiscountLink(...args),
    _getTriedCodes: () => ({}),
    _markTriedCode: () => {},
    _unmarkTriedCode: () => {},
}))
// getCoupons() reads its list from store-detect's getCachedCodes, and that is
// where the stub goes: coupon-fetch sits in the store-detect ↔ coupon-runner
// import cycle, so a mock of coupon-fetch loaded from here is bound too late —
// coupon-runner ends up holding the real getCoupons. Feeding the cache instead
// keeps the whole ranking path (_caramelCleanCodes → caramelRankByValue) real,
// which is the path this file is about.
vi.mock('../store-detect.js', async importOriginal => ({
    ...(await importOriginal()),
    getCachedCodes: (...args) => stubs.getCoupons(...args),
}))
vi.mock('../UI-helpers.js', async importOriginal => ({
    ...(await importOriginal()),
    showTestingModal: async () => {},
    updateTestingModal: (...args) => stubs.updateTestingModal(...args),
    hideTestingModal: () => {},
    showFinalModal: (...args) => stubs.finalModalCalls.push(args),
}))

let linkCalls
let finalModalCalls

const BASE = 10000
function cart(total) {
    return {
        token: 't',
        total_price: total,
        item_count: 1,
        discount_codes: [],
        currency: 'USD',
    }
}
function alwaysVisible() {
    return true
}

beforeAll(() => {
    // Only the per-tab handoff messages are answered; outcome reports are not
    // what this file asserts.
    globalThis.chrome = {
        runtime: {
            sendMessage: (msg, cb) => {
                if (handoffs.answers(msg, cb)) return
            },
        },
    }
    initCaramelBase()
    // jsdom performs no layout, so the real _isVisible fails closed on every
    // element; the old suite said "everything here is visible" by replacing it.
    const { Element } = globalThis.window ?? globalThis
    Element.prototype.checkVisibility = alwaysVisible
})

const code = (c, over = {}) => ({ code: c, id: c, status: 'pending', ...over })

beforeEach(() => {
    handoffs.reset()
    document.body.innerHTML = ''
    sessionStorage.clear()
    linkCalls = []
    finalModalCalls = stubs.finalModalCalls = []
    globalThis._caramelCancelled = false
    stubs.updateTestingModal = async () => {}
    stubs.probeCartJson = async () => cart(BASE)
    stubs.applyViaDiscountLink = async c => {
        linkCalls.push(c)
        return cart(BASE)
    }
})

describe('caramelCapKeepsFailing', () => {
    it('keeps only the first two keeps-failing codes, in order, and every other code', () => {
        const list = [
            code('A'),
            code('F1', { keepsFailing: true }),
            code('B'),
            code('F2', { keepsFailing: true }),
            code('F3', { keepsFailing: true }),
            code('F4', { keepsFailing: true }),
        ]
        expect(MAX_KEEPS_FAILING_TRIES).toBe(2)
        expect(caramelCapKeepsFailing(list).map(c => c.code)).toEqual([
            'A',
            'F1',
            'B',
            'F2',
        ])
    })

    it('never caps a proven code, however many reports it carries', () => {
        const list = [
            code('F1', { keepsFailing: true }),
            code('F2', { keepsFailing: true }),
            code('PROVEN', { keepsFailing: true, status: 'valid' }),
            code('F3', { keepsFailing: true }),
        ]
        expect(caramelCapKeepsFailing(list).map(c => c.code)).toEqual([
            'F1',
            'F2',
            'PROVEN',
        ])
    })

    it('an older server with no flag changes nothing', () => {
        const list = [code('A'), code('B'), code('C')]
        expect(caramelCapKeepsFailing(list)).toEqual(list)
        expect(caramelCapKeepsFailing(null)).toEqual([])
    })
})

describe('caramelIsCodesOnlyStore', () => {
    it.each([
        'amazon.com',
        'www.amazon.com',
        'amazon.ca',
        'www.amazon.co.uk',
        'amazon.de',
        'amazon.in',
        'amazon.ae',
        'amazon.com.au',
        'amazon.co.jp',
        'amazon.fr',
        'smile.amazon.com',
        'amazon.com.',
    ])('%s is codes-only', host =>
        expect(caramelIsCodesOnlyStore(host)).toBe(true),
    )
    it.each([
        'amazonaws.com',
        'notamazon.com',
        'amazon.example',
        'shop.app',
        'walmart.com',
        '',
        null,
    ])('%s is not', host => expect(caramelIsCodesOnlyStore(host)).toBe(false))
})

describe('the runner', () => {
    it('tries at most two keeps-failing codes on the discount-link path', async () => {
        stubs.getCoupons = async () => [
            code('GOOD1'),
            code('GOOD2'),
            code('F1', { keepsFailing: true }),
            code('F2', { keepsFailing: true }),
            code('F3', { keepsFailing: true }),
            code('F4', { keepsFailing: true }),
        ]
        // The shopper said yes to trying unproven codes.
        await startApplyingCoupons(
            { domain: 'shop.example' },
            { unprovenAgreed: true },
        )
        expect(linkCalls).toEqual(['GOOD1', 'GOOD2', 'F1', 'F2'])
    })

    it('on Amazon tries nothing and hands the shopper every code to copy', async () => {
        const held = [code('SELLER1'), code('SELLER2')]
        stubs.getCoupons = async () => held
        await startApplyingCoupons({ domain: 'amazon.com' })
        expect(linkCalls).toEqual([])
        expect(finalModalCalls).toHaveLength(1)
        const [saved, best, message, , codes] = finalModalCalls[0]
        expect(saved).toBe(0)
        expect(best).toBeNull()
        expect(message).toMatch(/only work for specific products/)
        expect(codes.map(c => c.code)).toEqual(['SELLER1', 'SELLER2'])
    })
})
