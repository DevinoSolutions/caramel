import { withLastRealTries } from '@/lib/withLastRealTries'
import { describe, expect, it } from 'vitest'

const at = new Date('2026-12-31T08:00:00.000Z')
const rows = [
    { id: 'works', status: 'valid' },
    { id: 'refused', status: 'unknown' },
    { id: 'no-longer-valid', status: 'unknown' },
    { id: 'never-tried', status: 'valid' },
]
const tries = new Map([
    ['works', { at, result: 'works' as const }],
    ['refused', { at, result: 'refused' as const }],
    ['no-longer-valid', { at, result: 'works' as const }],
])
const shown = (openChecks: number) =>
    withLastRealTries(rows, tries, openChecks)
        .filter(row => row.lastRealTry)
        .map(row => row.id)

describe('withLastRealTries (T-29179)', () => {
    it('says "works" only about a code that is valid now, and "refused" always', () => {
        expect(shown(0)).toEqual(['works', 'refused'])
    })

    it('says "works" about no code while the store has open checks, "refused" still', () => {
        expect(shown(1)).toEqual(['refused'])
    })
})
