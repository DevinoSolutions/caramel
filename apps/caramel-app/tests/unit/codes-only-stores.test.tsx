import CouponsInstallStrip from '@/components/coupons/CouponsInstallStrip'
import { isCodesOnlyStore } from '@/lib/codesOnlyStores'
import type { StoreCouponFacts } from '@/lib/couponsRepo'
import { buildStoreFaq } from '@/lib/seo/storeFaq'
import { buildStoreDescription } from '@/lib/seo/storeMetadata'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

// The extension shows Amazon's codes and never tries them (coupon-fetch.js
// caramelIsCodesOnlyStore). Until 2026-12-25 every Amazon page of ours said it
// tries them and keeps the biggest discount.

vi.mock('@/components/growth/InstallSurfaceGate', () => ({
    default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

const AMAZON = [
    'amazon.com',
    'amazon.co.uk',
    'amazon.com.au',
    'amazon.de',
    'www.amazon.fr',
]
const ORDINARY = ['nike.com', 'notamazon.com', 'amazon.example.com', 'ebay.com']
const PROMISES_A_TRY =
    /tries (them|it|these|the)|can try|try (them|it) at checkout|automatically at checkout/i

const facts: StoreCouponFacts = {
    percentOffCodes: 12,
    bestPercentOff: 20,
    fixedAmountCodes: 3,
    provenCodes: 0,
    indexabilityCodes: 0,
    pageWasOpen: false,
    lastUpdated: new Date('2026-12-20T10:00:00Z'),
}
const faqText = (base: string) =>
    buildStoreFaq({
        base,
        total: 17,
        facts,
        topCoupon: { title: '15% Off', code: 'SAVE15' },
        uk: false,
    })
        .map(item => item.answer)
        .join(' ')
const description = (base: string) =>
    buildStoreDescription({
        base,
        total: 17,
        facts,
        uk: false,
    } as Parameters<typeof buildStoreDescription>[0])

describe('stores whose codes we show but never try', () => {
    it('uses the same pattern as the extension, which decides it', () => {
        const pattern = (file: string) =>
            /const CODES_ONLY_STORE = (\/.*\/i)/.exec(
                readFileSync(new URL(file, import.meta.url), 'utf8'),
            )?.[1]
        const extension = pattern('../../../caramel-extension/coupon-fetch.js')
        expect(extension).toBeTruthy()
        expect(pattern('../../src/lib/codesOnlyStores.ts')).toBe(extension)
    })

    it('knows every Amazon storefront and nothing that only looks like one', () => {
        for (const host of AMAZON)
            expect(isCodesOnlyStore(host), host).toBe(true)
        for (const host of ORDINARY) {
            expect(isCodesOnlyStore(host), host).toBe(false)
        }
        expect(isCodesOnlyStore('')).toBe(false)
    })

    it('never promises a try at Amazon: not in the answers, not in the search description', () => {
        for (const base of AMAZON) {
            expect(faqText(base), base).not.toMatch(PROMISES_A_TRY)
            expect(faqText(base), base).toContain(
                `It doesn't try them on ${base}`,
            )
            expect(description(base), base).not.toMatch(PROMISES_A_TRY)
            expect(description(base), base).toContain('matches your item')
        }
    })

    it('leaves the words of every other store as they were', () => {
        for (const base of ORDINARY) {
            expect(faqText(base), base).toMatch(PROMISES_A_TRY)
            expect(faqText(base), base).not.toContain('specific products')
            expect(description(base), base).toMatch(PROMISES_A_TRY)
        }
    })

    it('the install strip says see at Amazon and try elsewhere', () => {
        expect(
            renderToStaticMarkup(<CouponsInstallStrip codesOnly />),
        ).toContain('see these codes while you shop')
        expect(renderToStaticMarkup(<CouponsInstallStrip />)).toContain(
            'tries these codes at checkout',
        )
    })
})
