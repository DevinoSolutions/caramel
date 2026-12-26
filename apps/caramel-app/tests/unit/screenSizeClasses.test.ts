import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '../../src')
const MAX_VARIANT = /[\s"'`:]max-(?:xs|sm|md|lg|xl|2xl|3xl):/

// styles/globals.css clears Tailwind's breakpoints and defines sm, md, lg and
// the others itself, each as "up to this width". Tailwind makes no max-* twin
// of those, so "max-lg:block" puts no rule in the stylesheet at all. On
// 2026-12-26 two comparison tables went live that way: green tests, no change
// on a phone. Write the phone's rule as "lg:" and the computer's as the plain
// class.
describe('screen size classes', () => {
    it('defines every size as "up to this width"', () => {
        const css = readFileSync(join(SRC, 'styles/globals.css'), 'utf8')
        expect(css).toContain('--breakpoint-*: initial;')
        for (const size of ['sm', 'md', 'lg', 'xl']) {
            expect(css).toMatch(
                new RegExp(`@custom-variant ${size} \\(@media \\(max-width:`),
            )
        }
    })

    it('uses no max-* class, which the stylesheet would leave out', () => {
        const files = readdirSync(SRC, {
            recursive: true,
            encoding: 'utf8',
        }).filter(file => /\.(tsx?|css)$/.test(file))
        expect(files.length).toBeGreaterThan(100)
        const found = files.filter(file =>
            MAX_VARIANT.test(readFileSync(join(SRC, file), 'utf8')),
        )
        expect(found).toEqual([])
    })
})
