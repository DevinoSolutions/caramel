import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

describe('soft scrolling stays out of page changes', () => {
    it('the page that scrolls softly tells Next.js so, so a link opens the next page at its top', () => {
        // Next.js only switches soft scrolling off during a page change when
        // <html> carries this attribute. Without it the scroll to the top can be
        // cut short and a visitor lands in the middle or at the footer.
        const softlyScrolling = /html\s*\{[^}]*scroll-behavior:\s*smooth/.test(
            read('src/styles/globals.css'),
        )
        expect(softlyScrolling).toBe(true)
        expect(read('src/app/layout.tsx')).toMatch(
            /<html\b[^>]*\sdata-scroll-behavior="smooth"/,
        )
    })
})
