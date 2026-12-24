// How the coupon-box pick eval counts one case, and when the suite is red.
// Pure, so tests/unit/coupon-box-eval-score.test.ts pins it without a model.
//
// Live, Claude steps in when the free model has not started its answer after 5
// seconds (couponBoxPick.ts); CI's test key may not do that. So a call that ran
// out of time says how busy the free model is, not whether it picks the right
// box: it is counted on its own, with its own ceiling. Everything else the
// model does, an error or an unreadable reply included, still counts against it.

/** Share of the answers that came which must be right (58 of 64 = 0.906). */
export const MIN_RIGHT_SHARE = 0.9
/** Of the 64 scored cases, how many may get no answer in time. Above it the
 * free model is as good as dead and the suite is red. */
export const MAX_NO_ANSWER_IN_TIME = 12

export type BoxCaseScore =
    'right' | 'wrong_pick' | 'missed' | 'no_answer_in_time'

export interface ScoredBoxCase {
    store: string
    score: BoxCaseScore
}

export function scoreBoxCase(result: {
    /** The pick matches the labels ("nothing picked" on a page with no box). */
    matches: boolean
    pickedSomething: boolean
    outcome: string
    /** The reason of a `no_pick`, else ''. */
    reason: string
    /** The call was cut off at the pick's own time limit. */
    ranOutOfTime: boolean
}): BoxCaseScore {
    if (result.ranOutOfTime) return 'no_answer_in_time'
    // A failed call is not "nothing to pick", also on a page with no box.
    if (
        result.outcome === 'no_pick' &&
        (result.reason === 'model_error' || result.reason === 'unparsable')
    )
        return 'missed'
    if (result.matches) return 'right'
    return result.pickedSomething ? 'wrong_pick' : 'missed'
}

export function boxPickSummary(cases: readonly ScoredBoxCase[]) {
    const storesOf = (score: BoxCaseScore) =>
        cases.filter(c => c.score === score).map(c => c.store)
    const right = storesOf('right').length
    const noAnswerInTime = storesOf('no_answer_in_time')
    const answered = cases.length - noAnswerInTime.length
    return {
        right,
        answered,
        rightShare: answered ? right / answered : 0,
        wrongPicks: storesOf('wrong_pick'),
        missed: storesOf('missed'),
        noAnswerInTime,
    }
}

/** Why the suite is red; empty when it is green. */
export function boxPickProblems(cases: readonly ScoredBoxCase[]): string[] {
    const s = boxPickSummary(cases)
    const problems: string[] = []
    if (s.wrongPicks.length)
        problems.push(
            `picked a wrong box or button: ${s.wrongPicks.join(', ')}`,
        )
    if (s.rightShare < MIN_RIGHT_SHARE)
        problems.push(
            `${s.right} of ${s.answered} answers right (${(s.rightShare * 100).toFixed(1)}%), missed: ${s.missed.join(', ')}`,
        )
    if (s.noAnswerInTime.length > MAX_NO_ANSWER_IN_TIME)
        problems.push(
            `no answer in time ${s.noAnswerInTime.length} times (at most ${MAX_NO_ANSWER_IN_TIME}): ${s.noAnswerInTime.join(', ')}`,
        )
    return problems
}
