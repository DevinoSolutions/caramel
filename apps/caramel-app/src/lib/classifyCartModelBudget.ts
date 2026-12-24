// src/lib/classifyCartModelBudget.ts
//
// A hard ceiling on what /api/classify-cart can spend on the model — one
// instance of the shared per-client + global model-call budget
// (modelCallBudget.ts, which carries the full why: the route is anonymous by
// design, `origin: 'extension'` is forgeable, and per-IP buckets alone do not
// bound spend).
//
// Sizing (2026-10-09): Sentry holds ~330 classify-cart transactions for the
// previous 30 days at the server's 5% trace sample rate (sentry.common.config
// .ts) — so ~6,600-6,800 real requests, ~10/hour on average, and that count
// includes cache hits, which never reach this budget. The global ceiling of
// 100 PAID calls/hour is ~10x that average, so it should never trip for real
// shoppers, while one bad hour cannot use up the whole day's 300. Raise
// it here if organic traffic approaches it — the Sentry event the budget
// sends on a global trip is the signal that it has.
import {
    createModelCallBudget,
    ModelCallBudgetExceededError,
    type ModelBudgetScope,
} from '@/lib/modelCallBudget'

const PER_CLIENT = { points: 20, duration: 10 * 60 } // 20 model calls / 10 min
const GLOBAL = { points: 100, duration: 60 * 60 } // 100 model calls / hour
// 300 model calls / day, with a Sentry warning at 200. The Devino proxy's own
// daily limit for Caramel does not count direct Claude calls, so the ceiling
// lives here (2026-12-24). 220 requests a day is the highest estimate, cache
// hits included. 300 keeps a day under 50 cents even if every cart is as large
// as the route allows. Raise it with measured shopper numbers.
const DAILY = { points: 300, duration: 24 * 60 * 60, warnAt: 200 }

/** Thrown by admitClassifyModelCall when a model call would exceed a budget.
 * The route turns it into a 429; the extension already treats any non-2xx
 * from classify-cart as "no hint" and carries on. */
export class ClassifyModelBudgetExceededError extends ModelCallBudgetExceededError {
    constructor(scope: ModelBudgetScope, retryAfterSec: number) {
        super('classify-cart', scope, retryAfterSec)
        this.name = 'ClassifyModelBudgetExceededError'
    }
}

const budget = createModelCallBudget({
    label: 'classify-cart',
    abuseKind: 'classify-model',
    perClient: PER_CLIENT,
    global: GLOBAL,
    daily: DAILY,
    createError: (scope, retryAfterSec) =>
        new ClassifyModelBudgetExceededError(scope, retryAfterSec),
})

/**
 * Admit one uncached model call for `client`, or throw
 * ClassifyModelBudgetExceededError. Call it AFTER the classifier's cache
 * missed and BEFORE the model is called — a cache hit must never spend budget.
 */
export async function admitClassifyModelCall(client: {
    ip: string
    path: string
    userAgent: string
}): Promise<void> {
    await budget.admit(client)
}

/** Test-only reset of both buckets and the report throttle. */
export function resetClassifyModelBudgetForTests(): void {
    budget.resetForTests()
}

export const CLASSIFY_MODEL_BUDGET = {
    perClient: PER_CLIENT.points,
    global: GLOBAL.points,
    daily: DAILY.points,
    dailyWarnAt: DAILY.warnAt,
} as const
