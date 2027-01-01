import type { StoreCouponFacts } from '@/lib/couponsRepo'
import { faqPageJsonLd } from '@/lib/jsonLd'
import { buildStoreFaq } from '@/lib/seo/storeFaq'
import { describe, expect, it } from 'vitest'

// The store page's FAQ (src/lib/seo/storeFaq.ts) states per-store numbers
// in public copy that answer engines quote, so each number must be the
// catalog's and every branch must stay truthful when a fact is missing.

const facts = (over: Partial<StoreCouponFacts> = {}): StoreCouponFacts => ({
    percentOffCodes: 12,
    bestPercentOff: 20,
    fixedAmountCodes: 3,
    provenCodes: 1,
    indexabilityCodes: 0,
    pageWasOpen: false,
    lastUpdated: new Date('2026-09-24T23:30:00Z'),
    ...over,
})

const answerTo = (items: { question: string; answer: string }[], q: RegExp) =>
    items.find(item => q.test(item.question))?.answer ?? ''

describe('buildStoreFaq', () => {
    it('calls the codes active only where one of them is verified', () => {
        const text = (provenCodes: number) =>
            buildStoreFaq({
                base: 'tradeinn.com',
                total: 15,
                facts: facts({ provenCodes }),
                topCoupon: null,
                uk: false,
            })
                .map(item => item.answer)
                .join(' ')
        expect(text(1)).toMatch(/15 active/)
        expect(text(0)).not.toMatch(/\bactive\b/i)
        expect(text(0)).toContain('15 coupon codes')
    })

    it('states the catalog numbers: best percent off, the breakdown, the update date', () => {
        const items = buildStoreFaq({
            base: 'tradeinn.com',
            total: 17,
            facts: facts(),
            topCoupon: { title: '15% Off Your Cart ', code: 'CART15' },
            uk: false,
        })

        expect(items.map(item => item.question)).toEqual([
            'What is the best tradeinn.com coupon code right now?',
            'How many tradeinn.com coupon codes does Caramel have?',
        ])
        expect(answerTo(items, /best/)).toContain(
            'The biggest percent-off discount among the 17 active tradeinn.com coupon codes Caramel lists is 20% off.',
        )
        expect(answerTo(items, /best/)).toContain(
            'The one Caramel ranks first is "15% Off Your Cart" (code CART15).',
        )
        // A title built from the code (couponTitleText.ts) already names it.
        const codeTitled = buildStoreFaq({
            base: 'eharmony.ca',
            total: 12,
            facts: facts(),
            topCoupon: {
                title: 'eharmony.ca promo code EHLOVE20',
                code: 'EHLOVE20',
            },
            uk: false,
        })
        expect(answerTo(codeTitled, /best/)).toContain(
            'The one Caramel ranks first is "eharmony.ca promo code EHLOVE20".',
        )
        // 17 - 12 - 3 = 2 other offers.
        expect(answerTo(items, /How many/)).toBe(
            "Caramel's catalog lists 17 active coupon codes for tradeinn.com: 12 percent-off codes (up to 20% off), 3 fixed-amount codes and 2 other offers. The list was last updated on September 24, 2026; codes that stop working are retired as they are found.",
        )
    })

    it('uses UK vocabulary and a UK date for UK stores, with the date in UTC', () => {
        const items = buildStoreFaq({
            base: 'argos.co.uk',
            total: 1,
            facts: facts({
                percentOffCodes: 1,
                bestPercentOff: 12.5,
                fixedAmountCodes: 0,
                provenCodes: 1,
                indexabilityCodes: 0,
                pageWasOpen: false,
                lastUpdated: new Date('2026-09-24T23:30:00Z'),
            }),
            topCoupon: null,
            uk: true,
        })
        expect(items[0]?.question).toBe(
            'What is the best argos.co.uk discount code right now?',
        )
        expect(answerTo(items, /best/)).toContain(
            'among the 1 active argos.co.uk discount code Caramel lists is 12.5% off.',
        )
        expect(answerTo(items, /How many/)).toContain(
            'lists 1 active discount code for argos.co.uk: 1 percent-off code (up to 12.5% off).',
        )
        expect(answerTo(items, /How many/)).toContain(
            'last updated on 24 September 2026',
        )
    })

    it('never names a percentage when the store has none, and gives no currency for fixed amounts', () => {
        const items = buildStoreFaq({
            base: 'example.com',
            total: 4,
            facts: facts({
                percentOffCodes: 0,
                bestPercentOff: null,
                fixedAmountCodes: 4,
                provenCodes: 1,
            }),
            topCoupon: null,
            uk: false,
        })
        const best = answerTo(items, /best/)
        expect(best).toContain(
            'Caramel lists 4 active example.com coupon codes, and 4 of them take a fixed amount off rather than a percentage.',
        )
        expect(best).not.toMatch(/%|\$|£|€/)
        expect(answerTo(items, /How many/)).toContain(': 4 fixed-amount codes.')
    })

    it('says no amount is stated when no code has one, and omits the date when there is none', () => {
        const items = buildStoreFaq({
            base: 'example.com',
            total: 2,
            facts: facts({
                percentOffCodes: 0,
                bestPercentOff: null,
                fixedAmountCodes: 0,
                provenCodes: 1,
                indexabilityCodes: 0,
                pageWasOpen: false,
                lastUpdated: null,
            }),
            topCoupon: null,
            uk: false,
        })
        expect(answerTo(items, /best/)).toContain(
            'none of them states a usable discount amount up front.',
        )
        expect(answerTo(items, /How many/)).toBe(
            "Caramel's catalog lists 2 active coupon codes for example.com.",
        )
    })

    // Until 2026-12-26 two of the four answers read the same on every store page
    // once the store's name was taken out.
    it('gives no answer that is the same at every store', () => {
        const answers = (base: string, total: number, percent: number) =>
            buildStoreFaq({
                base,
                total,
                facts: facts({
                    percentOffCodes: total,
                    bestPercentOff: percent,
                    fixedAmountCodes: 0,
                }),
                topCoupon: null,
                uk: false,
            }).map(item => item.answer.split(base).join('STORE'))
        const one = answers('example.com', 5, 10)
        const other = answers('tradeinn.com', 17, 20)
        expect(one.length).toBeGreaterThan(0)
        for (const [index, answer] of one.entries()) {
            expect(answer).not.toBe(other[index])
        }
    })

    it('is empty for a store with no active codes (that page is noindexed)', () => {
        expect(
            buildStoreFaq({
                base: 'example.com',
                total: 0,
                facts: facts(),
                topCoupon: null,
                uk: false,
            }),
        ).toEqual([])
    })
})

describe('faqPageJsonLd', () => {
    it('marks up exactly the rendered questions and answers', () => {
        const items = buildStoreFaq({
            base: 'tradeinn.com',
            total: 17,
            facts: facts(),
            topCoupon: null,
            uk: false,
        })
        const jsonLd = faqPageJsonLd(items)
        expect(jsonLd['@type']).toBe('FAQPage')
        expect(
            jsonLd.mainEntity.map(q => [q.name, q.acceptedAnswer.text]),
        ).toEqual(items.map(item => [item.question, item.answer]))
    })
})
