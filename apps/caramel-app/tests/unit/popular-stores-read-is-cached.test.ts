import { readFileSync, readdirSync } from 'node:fs'
import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(__dirname, '../../src')
const OWNERS = ['lib/anonymousReadCaches.ts', 'lib/couponsRepo.ts']

// T-29415: listTopSites reads the whole catalog. It ran on every store page
// view, next to the cache built for it, and took the database's memory.
describe('the popular stores read', () => {
    it('is called only through its cache', () => {
        const callers = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
            .filter(file => /\.tsx?$/.test(file))
            .filter(file =>
                /\blistTopSites\(|import [^;]*?\blistTopSites\b[^;]*?from/.test(
                    readFileSync(join(SRC, file), 'utf8'),
                ),
            )
            .map(file => file.split(sep).join('/'))
            .sort()
        expect(callers).toEqual(OWNERS)
    })
})
