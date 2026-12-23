import { faqItems } from '@/lib/faqItems'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// The "no coupons for a store" FAQ answer quotes the extension popup's own
// headings and names the website's Request Support button. Search engines and
// AI answer engines quote this copy verbatim, so if either UI string is
// renamed, this fails until the answer is updated to match.

const QUESTION = 'What if Caramel has no coupons for a store?'
const UNSUPPORTED_VIEW = path.resolve(
    __dirname,
    '../../../caramel-extension/entrypoints/popup/views/UnsupportedView.tsx',
)
const SUGGESTION_FORM = path.resolve(
    __dirname,
    '../../src/components/supported-site/suggestion-form.tsx',
)
const STORE_PAGE = path.resolve(
    __dirname,
    '../../src/app/(marketing)/coupons/[store]/page.tsx',
)

function answer(): string {
    const item = faqItems.find(i => i.question === QUESTION)
    expect(item, `FAQ item "${QUESTION}" must exist`).toBeTruthy()
    return item!.answer
}

describe('FAQ: what if Caramel has no coupons for a store', () => {
    it('names both popup cases the way the extension shows them', () => {
        const view = fs.readFileSync(UNSUPPORTED_VIEW, 'utf8')
        expect(answer()).toContain('"No coupons for this site yet"')
        expect(view).toContain("'No coupons for this site yet'")
        // Not in quotes: shoppers on an older extension still read its former heading.
        expect(answer()).toContain('no code to show right now')
        expect(view).toContain("'No code to show right now'")
        // "keeps looking" mirrors the covered-but-dry body copy.
        expect(answer()).toMatch(/keeps looking/)
        expect(view).toContain("We'll keep looking.")
    })

    it('names the Request Support button a store page really offers', () => {
        expect(answer()).toMatch(/Request Support\.$/)
        expect(fs.readFileSync(SUGGESTION_FORM, 'utf8')).toContain(
            'Request Support for',
        )
        // The store page renders that form for a store Caramel does not cover.
        expect(fs.readFileSync(STORE_PAGE, 'utf8')).toMatch(
            /unknownStore && \([\s\S]*?<SuggestionForm/,
        )
    })
})
