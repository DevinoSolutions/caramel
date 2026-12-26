import { GET as getLlmsFull } from '@/app/llms-full.txt/route'
import { GET as getLlms } from '@/app/llms.txt/route'
import { HOW_CARAMEL_TRIES } from '@/lib/marketing/howCaramelPicks'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The site said Caramel "keeps the one with the biggest discount" at every
// store. The extension does that only where a store takes codes by link.

const APP = join(import.meta.dirname, '../..')
const runner = readFileSync(
    join(APP, '../caramel-extension/coupon-runner.js'),
    'utf8',
)

describe('how Caramel picks a code', () => {
    it('names the same limit as the extension on both of its paths', () => {
        expect(HOW_CARAMEL_TRIES).toContain('up to 8 codes')
        expect(runner).toContain('const MAX_ATTEMPTS = 8')
        expect(runner).toMatch(/\)\.slice\(0, 8\)/)
    })

    it('is in the text files answer engines read', async () => {
        for (const get of [getLlms, getLlmsFull]) {
            const text = await (await get()).text()
            expect(text).toContain(HOW_CARAMEL_TRIES)
        }
    })

    it('leaves no page that promises the biggest discount at every store', () => {
        const files = readdirSync(join(APP, 'src'), {
            recursive: true,
            encoding: 'utf8',
        }).filter(
            file =>
                /\.tsx?$/.test(file) && !file.endsWith('howCaramelPicks.ts'),
        )
        expect(files.length).toBeGreaterThan(100)
        for (const file of files) {
            const text = readFileSync(join(APP, 'src', file), 'utf8').replace(
                /\s+/g,
                ' ',
            )
            expect(text, file).not.toMatch(
                /keeps the one (with|that gives) the (best|biggest) discount|keeps the one that saves you most|always get the best deal|applies the best deals automatically/,
            )
        }
    })
})
