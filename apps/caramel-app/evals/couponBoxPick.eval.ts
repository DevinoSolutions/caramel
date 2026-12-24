// LIVE eval suite for the coupon-box pick (POST /api/extension/coupon-box-pick).
// Calls the PRODUCTION pickCouponBox() — real prompt, scrub, parsing and
// index validation, imported and never copied — on the labelled real cart
// pages in fixtures/coupon-box-cases.ts, scores each answer deterministically,
// and gates on three things (boxPickScore.ts): how many of the
// answers that came are right, no wrong box at all, and how many cases got no
// answer in time.
//
// NOT collected by the unit suite (vitest.config.ts excludes `**/*.eval.*`);
// only vitest.eval.config.ts picks it up. Needs OPENROUTER_API_KEY (and
// OPENROUTER_API_URL when the model lives behind another OpenAI-compatible
// base) plus COUPON_BOX_PICK_MODEL — the model under test. The live pick asks
// COUPON_BOX_MODEL and lets Claude step in; the proxy refuses paid Claude on
// test keys, so CI measures the free model alone. With no model the
// suite fails loudly instead of passing vacuously. Costs one short completion
// per case (65), temperature 0.
//
// A case passes when:
//   * the page has a box: the picked input is one of the labelled inputs (and,
//     on a case that labels its buttons, the picked button is one of them),
//     or no input was picked and the picked toggle is one of the labelled
//     toggles (the box is behind it);
//   * the page has no box: neither an input nor a toggle was picked.
// Anything else — a wrong field, a wrong apply button, a missed box, a pick on
// a box-less page, a model error or an unusable reply —
// fails the case. A call that ran out of time is counted on its own instead. A case marked knownMiss still runs and is reported, but is
// left out of the pass rate; one that passes fails the suite until its mark
// is removed.
import {
    CouponBoxOutlineTooLargeError,
    pickCouponBox,
    type CouponBoxPickResult,
} from '@/lib/couponBoxPick'
import { env } from '@/lib/env'
import { beforeAll, expect, it } from 'vitest'
import {
    boxPickProblems,
    boxPickSummary,
    scoreBoxCase,
    type BoxCaseScore,
} from './boxPickScore'
import { couponBoxCases, type CouponBoxCase } from './fixtures/coupon-box-cases'

// Cases run one at a time, as production calls arrive, so the latency figures
// are not inflated by the suite's own load (~2 minutes measured at 63 calls).
const SUITE_TIMEOUT_MS = 12 * 60 * 1000

interface Pick {
    input: number | null
    button: number | null
    toggle: number | null
}

interface CaseOutcome {
    store: string
    score: BoxCaseScore
    /** The pick's outcome, or 'too_large' when the outline was refused. */
    outcome: CouponBoxPickResult['outcome'] | 'too_large'
    detail: string
    picked: Pick
    ms: number
}

const NOTHING: Pick = { input: null, button: null, toggle: null }

function pickOf(result: CouponBoxPickResult): Pick {
    return result.outcome === 'box'
        ? { input: result.input, button: result.button, toggle: result.toggle }
        : NOTHING
}

function judge(c: CouponBoxCase, picked: Pick): boolean {
    const hasBox = c.inputs.length > 0 || c.toggles.length > 0
    if (!hasBox) return picked.input === null && picked.toggle === null
    if (picked.input !== null)
        return (
            c.inputs.includes(picked.input) &&
            (!c.buttons ||
                (picked.button !== null && c.buttons.includes(picked.button)))
        )
    return picked.toggle !== null && c.toggles.includes(picked.toggle)
}

async function runCase(c: CouponBoxCase): Promise<CaseOutcome> {
    const started = Date.now()
    let ranOutOfTime = false
    try {
        const result = await pickCouponBox(
            { domain: c.store, outline: c.outline },
            undefined,
            {
                model: env.COUPON_BOX_PICK_MODEL,
                onTimeout: () => {
                    ranOutOfTime = true
                },
            },
        )
        const picked = pickOf(result)
        const reason = result.outcome === 'no_pick' ? result.reason : ''
        return {
            store: c.store,
            score: scoreBoxCase({
                matches: judge(c, picked),
                pickedSomething:
                    picked.input !== null || picked.toggle !== null,
                outcome: result.outcome,
                reason,
                ranOutOfTime,
            }),
            outcome: result.outcome,
            detail: ranOutOfTime ? 'out of time' : reason,
            picked,
            ms: Date.now() - started,
        }
    } catch (error) {
        if (!(error instanceof CouponBoxOutlineTooLargeError)) throw error
        return {
            store: c.store,
            score: judge(c, NOTHING) ? 'right' : 'missed',
            outcome: 'too_large',
            detail: error.message,
            picked: NOTHING,
            ms: Date.now() - started,
        }
    }
}

async function runAll(cases: readonly CouponBoxCase[]): Promise<CaseOutcome[]> {
    const outcomes: CaseOutcome[] = []
    for (const c of cases) outcomes.push(await runCase(c))
    return outcomes
}

function percentile(values: number[], p: number): number {
    const sorted = [...values].sort((a, b) => a - b)
    return (
        sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0
    )
}

const fmt = (n: number | null) => (n === null ? '-' : String(n))
const fmtPick = (p: Pick) =>
    `input=${fmt(p.input)} button=${fmt(p.button)} toggle=${fmt(p.toggle)}`
const fmtList = (xs: number[]) => (xs.length ? xs.join('|') : '-')

let outcomes: CaseOutcome[] = []
const scoredOutcomes = () =>
    outcomes.filter((_, i) => !couponBoxCases[i]!.knownMiss)

beforeAll(async () => {
    if (!env.COUPON_BOX_PICK_MODEL) {
        throw new Error(
            'COUPON_BOX_PICK_MODEL is not set: the coupon-box pick eval needs the model under test',
        )
    }
    // A label that names no node in its own outline can never be matched: it
    // would silently turn a case into a free miss or a free pass.
    const stale = couponBoxCases.flatMap(c =>
        [...c.inputs, ...(c.buttons ?? []), ...c.toggles]
            .filter(
                n =>
                    !new RegExp(`^\\s*- \\[${n}\\] [a-z]`, 'm').test(c.outline),
            )
            .map(n => `${c.store}[${n}]`),
    )
    if (stale.length)
        throw new Error(
            `fixture labels not in their outline: ${stale.join(', ')}`,
        )
    outcomes = await runAll(couponBoxCases)
    const scored = scoredOutcomes()
    const summary = boxPickSummary(scored)
    const answered = outcomes
        .filter(o => o.outcome !== 'too_large')
        .map(o => o.ms)
    console.log(
        `[coupon-box-pick-eval] model=${env.COUPON_BOX_PICK_MODEL} cases=${scored.length} right=${summary.right}/${summary.answered} answers (${(summary.rightShare * 100).toFixed(1)}%) wrong-box=${summary.wrongPicks.length} no-answer-in-time=${summary.noAnswerInTime.length} p50=${percentile(answered, 0.5)}ms p95=${percentile(answered, 0.95)}ms known-misses=${outcomes.length - scored.length}`,
    )
    // Paired by position, not by store: a store can have more than one case
    // (two snapshots of its page), so its name does not pick out one label.
    outcomes.forEach((o, i) => {
        const c = couponBoxCases[i]!
        const verdict = c.knownMiss
            ? o.score === 'right'
                ? 'KNOWN-MISS-NOW-PASSES'
                : 'known-miss'
            : o.score
        console.log(
            `[coupon-box-pick-eval] ${verdict} ${o.store} ${o.ms}ms: ${o.outcome}${o.detail ? ` (${o.detail})` : ''} picked ${fmtPick(o.picked)}; expected input=${fmtList(c.inputs)} button=${c.buttons ? fmtList(c.buttons) : 'any'} toggle=${fmtList(c.toggles)}`,
        )
    })
}, SUITE_TIMEOUT_MS)

it('the answers that came are right, none is a wrong box, and few are too late', () => {
    expect(outcomes).toHaveLength(couponBoxCases.length)
    expect(boxPickProblems(scoredOutcomes())).toEqual([])
})

// A knownMiss that now passes has stopped being one: left marked, it stays out
// of the counts, and a later regression on it would go unscored.
it('no case marked knownMiss passes', () => {
    const nowPassing = outcomes
        .filter((o, i) => couponBoxCases[i]!.knownMiss && o.score === 'right')
        .map(o => o.store)
    expect(
        nowPassing,
        'these cases now pass: remove knownMiss from them in evals/fixtures/coupon-box-cases.ts',
    ).toEqual([])
})
