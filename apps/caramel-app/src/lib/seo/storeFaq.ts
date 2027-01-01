// The store page's FAQ, as data. ONE list feeds both the visible questions on
// /coupons/<store> and that page's FAQPage JSON-LD, so the two cannot drift.
//
// Why it exists: Search Console (2026-09-19 to 09-25) has the store pages
// ranking around position 40 for "<store> promo code" queries, and the pages
// that outrank them (CouponFollow, RetailMeNot, Coupert) carry a per-store FAQ
// and per-store numbers. Caramel's page had one generic paragraph.
//
// CLAIM INTEGRITY: every per-store statement comes from the catalog read the
// page already makes (listStoreCoupons: the count, percent-off and
// fixed-amount counts, the best percent-off amount, the newest updated_at)
// or from the top-ranked coupon row the page lists first. Nothing about the
// store itself (shipping, returns, loyalty) is stated: the catalog holds no
// such facts. Fixed amounts get no currency symbol because the catalog has no
// currency column. The extension answers repeat claims already verified for
// the landing FAQ (src/lib/faqItems.ts: browsers, affiliate links, open
// source).
import { isCodesOnlyStore } from '@/lib/codesOnlyStores'
import type { StoreCouponFacts } from '@/lib/couponsRepo'

export type StoreFaqItem = { question: string; answer: string }

export type StoreFaqInput = {
    /** Registrable store domain, as the page's h1 shows it. */
    base: string
    /** Active (visible) codes for the store: the count the title states. */
    total: number
    facts: StoreCouponFacts
    /** The coupon the page lists first (its ranking order): its shopper-facing
     *  title (couponTitleText.ts) and its code. */
    topCoupon: { title: string; code: string } | null
    /** UK store: "discount code" vocabulary and a UK date format. */
    uk: boolean
}

function plural(count: number, one: string, many: string): string {
    return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`
}

function formatPercent(amount: number): string {
    // 12.5 stays 12.5; 20 stays 20 (no "20.0").
    return `${Number(amount.toFixed(1))}%`
}

/** The FAQ for a store page. Empty for a store with no active codes: that
 *  page is noindexed and must not answer questions about codes it lacks. */
export function buildStoreFaq(input: StoreFaqInput): StoreFaqItem[] {
    const { base, total, facts, topCoupon, uk } = input
    if (total <= 0) return []

    const noun = uk ? 'discount code' : 'coupon code'
    const nouns = `${noun}s`
    // "Active" is a claim: only where the verifier proved one of them.
    const active = facts.provenCodes > 0 ? 'active ' : ''
    const codesOnly = isCodesOnlyStore(base)
    const otherOffers = total - facts.percentOffCodes - facts.fixedAmountCodes

    const items: StoreFaqItem[] = []

    // 1. The best code. The biggest percent-off amount is the one number a
    // shopper can compare across sites; the first-listed title is the row
    // the page ranks first, named with its code: "what is the best <store>
    // promo code" is answered by a code, and answer engines quote this line.
    // (The code is no secret: the page's own payload carries it for the copy
    // button.)
    const bestParts: string[] = []
    if (facts.bestPercentOff !== null) {
        bestParts.push(
            `The biggest percent-off discount among the ${plural(total, `${active}${base} ${noun}`, `${active}${base} ${nouns}`)} Caramel lists is ${formatPercent(facts.bestPercentOff)} off.`,
        )
    } else if (facts.fixedAmountCodes > 0) {
        const fixed = facts.fixedAmountCodes
        bestParts.push(
            `Caramel lists ${plural(total, `${active}${base} ${noun}`, `${active}${base} ${nouns}`)}, and ${total === 1 ? 'it takes' : `${fixed.toLocaleString('en-US')} of them ${fixed === 1 ? 'takes' : 'take'}`} a fixed amount off rather than a percentage.`,
        )
    } else {
        bestParts.push(
            `Caramel lists ${plural(total, `${active}${base} ${noun}`, `${active}${base} ${nouns}`)}; none of them states a usable discount amount up front.`,
        )
    }
    if (topCoupon) {
        const title = topCoupon.title.trim()
        const code = topCoupon.code.trim()
        // A title built from the code (couponTitleText.ts) already names it.
        const withCode = code && !title.includes(code) ? ` (code ${code})` : ''
        bestParts.push(`The one Caramel ranks first is "${title}"${withCode}.`)
    }
    bestParts.push(
        codesOnly
            ? `Codes for ${base} only work for specific products and can stop working without notice, so copy one that matches your item.`
            : 'Codes can stop working without notice, so the Caramel extension can try them for you at checkout.',
    )
    items.push({
        question: `What is the best ${base} ${noun} right now?`,
        answer: bestParts.join(' '),
    })

    // 2. How many, broken down by the same rule the coupon cards badge by.
    const breakdown: string[] = []
    if (facts.percentOffCodes > 0) {
        breakdown.push(
            `${plural(facts.percentOffCodes, 'percent-off code', 'percent-off codes')}${facts.bestPercentOff !== null ? ` (up to ${formatPercent(facts.bestPercentOff)} off)` : ''}`,
        )
    }
    if (facts.fixedAmountCodes > 0) {
        breakdown.push(
            plural(
                facts.fixedAmountCodes,
                'fixed-amount code',
                'fixed-amount codes',
            ),
        )
    }
    if (otherOffers > 0 && breakdown.length > 0) {
        breakdown.push(
            // Codes with no amount, and percent-off amounts of 100 or more
            // (a producer error, see couponsRepo.ts percentOffSql).
            plural(otherOffers, 'other offer', 'other offers'),
        )
    }
    const lastPart = breakdown.pop()
    let countAnswer = `Caramel's catalog lists ${plural(total, `${active}${noun}`, `${active}${nouns}`)} for ${base}`
    if (lastPart === undefined) countAnswer += '.'
    else if (breakdown.length === 0) countAnswer += `: ${lastPart}.`
    else countAnswer += `: ${breakdown.join(', ')} and ${lastPart}.`
    if (facts.lastUpdated) {
        const date = facts.lastUpdated.toLocaleDateString(
            uk ? 'en-GB' : 'en-US',
            { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' },
        )
        countAnswer += ` The list was last updated on ${date}; codes that stop working are retired as they are found.`
    }
    items.push({
        question: `How many ${base} ${nouns} does Caramel have?`,
        answer: countAnswer,
    })

    // 3. How to use one: the copy button on each card, or the extension.
    items.push({
        question: `How do I use a ${base} ${noun}?`,
        answer: `Choose a code on this page and select "Get Coupon Code" to copy it, then paste it into the promo code box at checkout on ${base}. ${
            codesOnly
                ? `The free Caramel extension for Chrome, Firefox, Edge or Safari shows you the same codes there. It doesn't try them on ${base}, because they only work for specific products.`
                : `With the free Caramel extension for Chrome, Firefox, Edge or Safari you can skip the copying: at checkout it can try the ${base} codes for you.`
        }`,
    })

    // 4. The trust question (claims verified for the landing FAQ).
    items.push({
        question: `Does Caramel change affiliate links when I shop at ${base}?`,
        answer: 'No. The Caramel extension contains no affiliate code: it never adds, replaces or removes affiliate links, so whoever referred you to the store keeps the credit. The extension and the website are open source under the AGPL-3.0 license, so anyone can check this.',
    })

    return items
}
