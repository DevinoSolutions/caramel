import { describe, expect, it } from 'vitest'
import {
    boxPickProblems,
    boxPickSummary,
    scoreBoxCase,
    type BoxCaseScore,
    type ScoredBoxCase,
} from '../../evals/boxPickScore'

const base = {
    matches: false,
    pickedSomething: false,
    outcome: 'box',
    reason: '',
    ranOutOfTime: false,
}

function cases(counts: Partial<Record<BoxCaseScore, number>>): ScoredBoxCase[] {
    return Object.entries(counts).flatMap(([score, n]) =>
        Array.from({ length: n }, (_, i) => ({
            store: `${score}-${i}.example`,
            score: score as BoxCaseScore,
        })),
    )
}

describe('one case', () => {
    it('is right when the pick matches the labels, and a wrong box when it does not', () => {
        expect(
            scoreBoxCase({ ...base, matches: true, pickedSomething: true }),
        ).toBe('right')
        expect(scoreBoxCase({ ...base, pickedSomething: true })).toBe(
            'wrong_pick',
        )
    })

    it('is missed when the page has a box and none was picked', () => {
        expect(scoreBoxCase({ ...base, outcome: 'no_box' })).toBe('missed')
    })

    it('is no answer in time only when the time ran out', () => {
        const error = { ...base, outcome: 'no_pick', reason: 'model_error' }
        expect(scoreBoxCase({ ...error, ranOutOfTime: true })).toBe(
            'no_answer_in_time',
        )
        // A refused request, a dropped connection or an empty reply.
        expect(scoreBoxCase(error)).toBe('missed')
    })

    it('never excuses an unreadable reply', () => {
        expect(
            scoreBoxCase({
                ...base,
                outcome: 'no_pick',
                reason: 'unparsable',
            }),
        ).toBe('missed')
    })

    it('does not count a failed call as right on a page with no box', () => {
        const noBoxPage = { ...base, matches: true, outcome: 'no_pick' }
        expect(
            scoreBoxCase({
                ...noBoxPage,
                reason: 'model_error',
                ranOutOfTime: true,
            }),
        ).toBe('no_answer_in_time')
        expect(scoreBoxCase({ ...noBoxPage, reason: 'unparsable' })).toBe(
            'missed',
        )
        expect(
            scoreBoxCase({ ...base, matches: true, outcome: 'no_box' }),
        ).toBe('right')
    })
})

describe('the suite', () => {
    it('is green up to 12 cases without an answer in time, red from 13', () => {
        expect(
            boxPickProblems(cases({ right: 52, no_answer_in_time: 12 })),
        ).toEqual([])
        expect(
            boxPickProblems(cases({ right: 51, no_answer_in_time: 13 })),
        ).toHaveLength(1)
    })

    it('is red on a single wrong box, whatever the share', () => {
        const problems = boxPickProblems(cases({ right: 63, wrong_pick: 1 }))
        expect(problems).toEqual([
            'picked a wrong box or button: wrong_pick-0.example',
        ])
    })

    it('measures the share on the answers that came', () => {
        expect(boxPickProblems(cases({ right: 58, missed: 6 }))).toEqual([])
        expect(boxPickProblems(cases({ right: 57, missed: 7 }))).toHaveLength(1)
        // 6 misses are too many once only 52 answers came.
        expect(
            boxPickProblems(
                cases({ right: 46, missed: 6, no_answer_in_time: 12 }),
            ),
        ).toHaveLength(1)
    })

    it('is red for a dead model: no answers, or an error every time', () => {
        expect(boxPickProblems(cases({ no_answer_in_time: 64 }))).toHaveLength(
            2,
        )
        expect(boxPickProblems(cases({ missed: 64 }))).toHaveLength(1)
        expect(boxPickSummary([]).rightShare).toBe(0)
    })
})
