import { describe, expect, it } from 'vitest'

import { alertFor, verdictOf } from '../scripts/watch-shop-pay.mjs'

const SEEN = {
    reached: true,
    prompted: true,
    buttonFound: true,
    codeTyped: true,
}
const row = (store, verdict) => ({ store, verdict })

describe('verdictOf', () => {
    it('passes a checkout where our button is found and a code is typed', () => {
        expect(verdictOf(SEEN)).toBe('ok')
    })

    it('fails a checkout where no code is typed, or our button is gone', () => {
        expect(verdictOf({ ...SEEN, codeTyped: false })).toBe('broken')
        expect(verdictOf({ ...SEEN, buttonFound: false })).toBe('broken')
    })

    it('says nothing about us when the store did not open or showed no prompt', () => {
        expect(verdictOf({ ...SEEN, reached: false, codeTyped: false })).toBe(
            'unknown',
        )
        expect(verdictOf({ ...SEEN, prompted: false, codeTyped: false })).toBe(
            'unknown',
        )
    })
})

describe('alertFor', () => {
    it('stays quiet when the stores that answered are fine', () => {
        expect(
            alertFor([
                row('a.com', 'ok'),
                row('b.com', 'ok'),
                row('c.com', 'unknown'),
            ]),
        ).toBeNull()
    })

    it('names the stores when two are broken', () => {
        expect(
            alertFor([
                row('a.com', 'broken'),
                row('b.com', 'broken'),
                row('c.com', 'ok'),
            ]),
        ).toContain('2 of 3 Shop Pay checkouts')
    })

    it('does not cry over one odd store among working ones', () => {
        expect(
            alertFor([
                row('a.com', 'broken'),
                row('b.com', 'ok'),
                row('c.com', 'ok'),
            ]),
        ).toBeNull()
    })

    it('alerts when the only store that answered is broken', () => {
        expect(
            alertFor([row('a.com', 'broken'), row('b.com', 'unknown')]),
        ).toContain('a.com')
    })

    it('alerts when it could see too little to tell', () => {
        expect(
            alertFor([
                row('a.com', 'ok'),
                row('b.com', 'unknown'),
                row('c.com', 'unknown'),
            ]),
        ).toContain('Only 1 of 3 stores')
    })
})
