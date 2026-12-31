// The hero wordmark once laid out at 0x0 until its image had downloaded: it was
// `w-full` inside shrink-to-fit parents, so the box grew ~92px on arrival and
// the vertically centred hero jumped. That was PageSpeed's whole mobile CLS
// (0.098, 2026-09-26). Its box now has a fixed width at every screen size and
// the image fills it, with the real pixel ratio declared. Read from source:
// jsdom does no layout, and Lighthouse only sees the shift when the image loses
// the race with first paint.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const hero = readFileSync(
    join(__dirname, '..', '..', 'src', 'components', 'HeroSection.tsx'),
    'utf8',
)

describe('hero wordmark reserves its box before the image loads', () => {
    it('the wrapper has a fixed width and the image fills it', () => {
        expect(hero).toMatch(
            /className="hero-enter-scale relative [^"]*\bw-52\b[^"]*\blg:w-44\b/,
        )
        expect(hero).toMatch(/height=\{467\}\s+width=\{1830\}/)
        expect(hero).toContain('className="h-auto w-full drop-shadow-lg"')
    })

    it('the wordmark is the pixel-identical lossless WebP', () => {
        expect(hero).toContain('src="/full-logo.webp"')
    })
})
