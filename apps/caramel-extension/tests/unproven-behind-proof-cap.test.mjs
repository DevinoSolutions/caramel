import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initCaramelBase } from '../caramel-base.js'
import {
    MAX_UNPROVEN_TRIES_BEHIND_PROOF,
    caramelCapUnprovenBehindProof,
} from '../coupon-fetch.js'
import { startApplyingCoupons } from '../coupon-runner.js'
import { tabHandoffBackground } from './_tab-handoff-background.mjs'
const handoffs = tabHandoffBackground()

// 2026-12-06. When the list holds a code our verifier PROVED, the runner tries
// at most MAX_UNPROVEN_TRIES_BEHIND_PROOF unproven codes behind it: behind a
// proven code, unproven ones rarely win and win early (8-10 s a try). A list
// with NO proven code is untouched, because there the later tries still win.
// Restricted codes are real codes and are never capped. What the shopper can
// copy is never capped. Harness: keeps-failing-cap.test.mjs's.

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

describe('caramelCapUnprovenBehindProof', () => {
    it('keeps every proven code and only the first two unproven ones', () => {
        const list = [
            code('V1', { status: 'valid' }),
            code('V2', { status: 'valid' }),
            code('P1'),
            code('P2'),
            code('P3'),
            code('P4'),
        ]
        expect(MAX_UNPROVEN_TRIES_BEHIND_PROOF).toBe(2)
        expect(caramelCapUnprovenBehindProof(list).map(c => c.code)).toEqual([
            'V1',
            'V2',
            'P1',
            'P2',
        ])
    })

    it('never caps a restricted code', () => {
        const list = [
            code('V1', { status: 'valid' }),
            code('P1'),
            code('P2'),
            code('R1', { status: 'product_restriction' }),
            code('P3'),
        ]
        expect(caramelCapUnprovenBehindProof(list).map(c => c.code)).toEqual([
            'V1',
            'P1',
            'P2',
            'R1',
        ])
    })

    it('leaves a list with no proven code whole', () => {
        const list = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'].map(c => code(c))
        expect(caramelCapUnprovenBehindProof(list)).toEqual(list)
        expect(caramelCapUnprovenBehindProof(null)).toEqual([])
    })
})

describe('the runner', () => {
    it('behind a proven code tries two unproven codes, not six', async () => {
        stubs.getCoupons = async () => [
            code('V1', { status: 'valid' }),
            ...['P1', 'P2', 'P3', 'P4', 'P5', 'P6'].map(c => code(c)),
        ]
        await startApplyingCoupons({ domain: 'shop.example' })
        expect(linkCalls).toEqual(['V1', 'P1', 'P2'])
    })

    it('with no proven code still tries up to eight', async () => {
        stubs.getCoupons = async () =>
            ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9'].map(c =>
                code(c),
            )
        // The shopper said yes to trying unproven codes (see
        // no-proven-code-asks-before-trying.test.mjs for the question).
        await startApplyingCoupons(
            { domain: 'shop.example' },
            { unprovenAgreed: true },
        )
        expect(linkCalls).toHaveLength(8)
    })

    it('the capped codes stay in the copy list', async () => {
        stubs.getCoupons = async () => [
            code('V1', { status: 'valid' }),
            ...['P1', 'P2', 'P3', 'P4'].map(c => code(c)),
        ]
        await startApplyingCoupons({ domain: 'shop.example' })
        const codes = finalModalCalls.at(-1)?.[4] ?? []
        expect(codes.map(c => c.code)).toEqual(
            expect.arrayContaining(['V1', 'P1', 'P2', 'P3', 'P4']),
        )
    })
})
