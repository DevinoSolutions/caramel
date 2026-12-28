import { firstJsonObject } from '@/lib/llmJson'
import { chat, OpenRouterError } from '@/lib/openrouter'
import { createTtlLruCache } from '@/lib/ttlLruCache'
import * as Sentry from '@sentry/nextjs'
import crypto from 'node:crypto'
import { z } from 'zod'

export const CATEGORY_ENUM = [
    'apparel',
    'beauty',
    'books_media',
    'electronics',
    'food_grocery',
    'health_supplements',
    'home_garden',
    'jewelry_accessories',
    'office_supplies',
    'pet',
    'services_subscriptions',
    'sports_outdoors',
    'tools_hardware',
    'toys_games',
    'travel',
    'other',
] as const

export type Category = (typeof CATEGORY_ENUM)[number]

// What each label covers, in the prompt. Without it Claude Haiku 5.5 filed a
// tent under "travel" and a sofa under "apparel" (36-38 of the 41 eval carts;
// 40-41 with it, evals/SCOREBOARD.md 2026-12-24).
const CATEGORY_MEANING: Record<Category, string> = {
    apparel: 'clothing and everyday shoes',
    beauty: 'makeup, skincare, hair care, fragrance',
    books_media: 'books, music, films',
    electronics: 'computers, phones, audio, appliances with a screen or chip',
    food_grocery: 'food and drink',
    health_supplements: 'vitamins, supplements, medical and wellness products',
    home_garden: 'furniture, bedding, kitchen, decor, garden',
    jewelry_accessories: 'jewelry, watches, bags, small accessories',
    office_supplies: 'paper, ink, desk and school supplies',
    pet: 'anything for animals',
    services_subscriptions:
        'paid plans, software, memberships, online services',
    sports_outdoors:
        'sports, fitness, running, camping and hiking gear, including sports shoes',
    tools_hardware: 'power tools, hand tools, building hardware',
    toys_games: 'toys, board games, video games',
    travel: 'flights, hotels, car rental, trips',
    other: 'nothing above fits, or the page is not a shop (documentation, news, social media, sign-in pages, gibberish)',
}

// The model is named here, not in an env var: the privacy page says Claude works
// this out, and a production setting had quietly sent it to other companies'
// models. An `anthropic/...` name reaches only Claude through the Devino proxy,
// which also names who answered in a reply header. An answer from anybody else
// is dropped: no category, no stand-in.
export const CART_CATEGORY_MODEL = 'anthropic/claude-haiku-5-5'
const ANTHROPIC_PIN = 'anthropic/'

// Abort deadline for the model call (eval-gated together with maxTokens).
const CLASSIFY_TIMEOUT_MS = 7000

export interface CartSignals {
    domain: string
    url_path?: string
    title?: string
    meta_description?: string
    og_site_name?: string
    og_type?: string
    cart_items?: string[]
    platform_hints?: Record<string, boolean>
}

export interface Classification {
    primary: Category
    secondary?: Category
    confidence: number
    cached: boolean
}

// In-memory LRU-ish cache, capped at 2000 entries, 24h TTL.
const cache = createTtlLruCache<Omit<Classification, 'cached'>>({
    ttlMs: 24 * 60 * 60 * 1000,
    maxEntries: 2000,
})

function cacheKey(s: CartSignals): string {
    const norm = {
        d: s.domain,
        t: (s.title || '').toLowerCase().slice(0, 120),
        m: (s.meta_description || '').toLowerCase().slice(0, 160),
        i: (s.cart_items || []).map(x => x.toLowerCase().slice(0, 80)).sort(),
    }
    return crypto
        .createHash('sha256')
        .update(JSON.stringify(norm))
        .digest('hex')
        .slice(0, 32)
}

function buildMessages(s: CartSignals) {
    const payload = {
        domain: s.domain,
        title: s.title || '',
        meta_description: s.meta_description || '',
        site_name: s.og_site_name || '',
        cart_items: (s.cart_items || []).slice(0, 6),
    }
    const allowed = CATEGORY_ENUM.map(
        category => `${category}: ${CATEGORY_MEANING[category]}`,
    ).join('\n')
    return [
        {
            role: 'system' as const,
            content:
                'You classify e-commerce carts into a category so the app can show relevant coupons. ' +
                'You get a compact JSON snapshot of the shop and cart. ' +
                `Return JSON ONLY, schema: {"primary":"<one_of>","secondary":"<one_of_or_null>","confidence":0..1}. ` +
                'Judge by what the cart items are and what the shop mainly sells. ' +
                `Allowed categories, spelled exactly like this:\n${allowed}\n` +
                `Use "other" only when nothing fits. Use secondary when two categories are plausibly valid (e.g. a gift store with both jewelry and apparel).`,
        },
        {
            role: 'user' as const,
            content: JSON.stringify(payload),
        },
    ]
}

// F-012 — output schema for the LLM's classification JSON, exported so the
// eval harness (apps/caramel-app/evals/) validates live results against the
// SAME contract production uses (never a re-implemented/copied check).
//
// The .transform() body is a byte-exact port of the hand-rolled validation
// it replaces (see PLAN-F-012.md — verified via a characterization-test
// pin, tests/unit/cartClassifier.parse.test.ts, that stayed green across
// the refactor): a missing/blank primary is the ONLY hard failure (a
// non-blank label outside the vocabulary is degraded by parseResponse, see
// CARAMEL-T below); unknown
// secondary / secondary===primary / out-of-range|non-numeric|missing
// confidence all self-heal (drop / coerce to 0.5) exactly as before,
// because prod is designed to degrade gracefully on those two fields.
//
// Every field is `.optional()` even though the system prompt always asks
// for all three keys — zod v4 treats a wholly ABSENT object key as a
// validation failure for a bare `z.unknown()` field (only an explicit
// `undefined` value passes), and a real LLM response can omit a key
// (e.g. no `secondary`) rather than sending it as `null`/`undefined`.
//
// `ctx.addIssue(string)` + `return z.NEVER` marks the parse as failed with
// a custom message — but a raw ZodError's `.message` is a JSON-stringified
// issues array, not that message string, so parseResponse below must catch
// it and re-throw a plain Error carrying `issues[0].message` verbatim; a
// bare `classificationSchema.parse(...)` would leak the JSON blob into
// Sentry/the 500 response body instead of `unknown primary category: X`.
export const classificationSchema = z
    .object({
        primary: z.unknown().optional(),
        secondary: z.unknown().optional(),
        confidence: z.unknown().optional(),
    })
    .transform((parsed, ctx) => {
        const obj = parsed as {
            primary?: string
            secondary?: string | null
            confidence?: number
        }
        const primary = (obj.primary || '').trim()
        if (!(CATEGORY_ENUM as readonly string[]).includes(primary)) {
            // A NON-EMPTY label outside the vocabulary is model drift
            // (CARAMEL-T: "furniture"); parseResponse degrades it to the
            // fallback category. It is told apart from a missing/blank
            // primary (a malformed reply, still a hard failure) by the
            // `outOfVocabularyPrimary` param, so no caller matches on the
            // message text. The schema itself stays strict: the eval
            // harness's scoreSchemaValid relies on it rejecting a result
            // whose primary is not a real category.
            ctx.addIssue({
                code: 'custom',
                message: `unknown primary category: ${primary}`,
                params: primary ? { outOfVocabularyPrimary: primary } : {},
            })
            return z.NEVER
        }
        const secondary = obj.secondary
            ? String(obj.secondary).trim()
            : undefined
        const validSecondary =
            secondary &&
            secondary !== primary &&
            (CATEGORY_ENUM as readonly string[]).includes(secondary)
                ? (secondary as Category)
                : undefined
        const confidence =
            typeof obj.confidence === 'number' &&
            obj.confidence >= 0 &&
            obj.confidence <= 1
                ? obj.confidence
                : 0.5
        return {
            primary: primary as Category,
            secondary: validSecondary,
            confidence,
        }
    })

// CARAMEL-T (2026-10-06) — the model answered with a category outside
// CATEGORY_ENUM ("furniture") and the whole request failed with a 500, so the
// shopper's cart got no coupon filtering at all. The prompt is eval-gated and
// stays as is; the RESPONSE handling degrades instead: the vocabulary's own
// fallback ('other') at a confidence low enough that no consumer mistakes it
// for a real classification. Never silent: every occurrence is a Sentry
// warning carrying the raw label, so drift in the model's vocabulary (and
// therefore a missing category or prompt gap) stays visible.
const FALLBACK_CATEGORY: Category = 'other'
const OUT_OF_VOCABULARY_CONFIDENCE = 0.2
const RAW_LABEL_LOG_MAX = 80

function degradeOutOfVocabularyPrimary(
    rawPrimary: string,
    domain: string,
): Omit<Classification, 'cached'> {
    Sentry.captureMessage(
        'classify-cart: model returned a primary category outside the vocabulary; degraded to fallback',
        {
            level: 'warning',
            tags: { surface: 'classify-cart', operation: 'unknown_primary' },
            // One issue for the whole drift class; the raw label is context.
            fingerprint: ['classify-cart', 'unknown-primary-category'],
            extra: {
                rawPrimary: rawPrimary.slice(0, RAW_LABEL_LOG_MAX),
                fallback: FALLBACK_CATEGORY,
                domain,
            },
        },
    )
    return {
        primary: FALLBACK_CATEGORY,
        secondary: undefined,
        confidence: OUT_OF_VOCABULARY_CONFIDENCE,
    }
}

function parseResponse(
    raw: string,
    domain: string,
): Omit<Classification, 'cached'> {
    let parsed: unknown
    try {
        parsed = JSON.parse(raw)
    } catch {
        parsed = firstJsonObject(raw)
    }
    const result = classificationSchema.safeParse(parsed)
    if (!result.success) {
        for (const issue of result.error.issues) {
            const label =
                issue.code === 'custom'
                    ? issue.params?.outOfVocabularyPrimary
                    : undefined
            if (typeof label === 'string') {
                return degradeOutOfVocabularyPrimary(label, domain)
            }
        }
        throw new Error(
            result.error.issues[0]?.message ??
                'invalid classification response',
        )
    }
    return result.data
}

/**
 * `admitModelCall` runs only on a cache MISS, immediately before the paid
 * model call, and may throw to refuse it (the route passes
 * classifyCartModelBudget's admitClassifyModelCall). The eval harness omits
 * it — evals must measure the model, not the budget.
 *
 * `model` is for the eval harness only: the proxy refuses paid Claude on test
 * keys, so CI runs the same prompt on the free pin in OPENROUTER_MODEL.
 */
export async function classifyCart(
    signals: CartSignals,
    admitModelCall?: () => Promise<void>,
    model: string = CART_CATEGORY_MODEL,
): Promise<Classification> {
    const key = cacheKey(signals)
    const hit = cache.get(key)
    if (hit) return { ...hit, cached: true }

    await admitModelCall?.()

    const messages = buildMessages(signals)
    let raw: string
    try {
        raw = await chat(messages, {
            model,
            responseFormat: 'json_object',
            // Hidden thinking counts against max_tokens: at 120 a reasoning
            // model spent it all before the JSON ("empty response" on ~95% of
            // live calls, F-017, 2026-07-11). Haiku 5.5 used at most 37 tokens
            // at `low` on the eval carts but up to 433 at higher effort, so
            // 1,500 leaves room; unused tokens cost nothing. Change this only
            // through an eval-gated run (evals/README.md §Codify).
            maxTokens: 1500,
            // Ignored for Claude Haiku 5.5, which takes no temperature (the
            // proxy leaves it out); kept for the free pin the CI eval runs on.
            temperature: 0,
            // Haiku 5.5 thinks before it answers; `low` scored the same as
            // `medium` on the eval carts with a shorter tail.
            // The eval's free model takes 14 to 19 s at `low` and 1 to 5 s at
            // `none`; the deadline below is 7 s.
            reasoningEffort: model.startsWith(ANTHROPIC_PIN) ? 'low' : 'none',
            timeoutMs: CLASSIFY_TIMEOUT_MS,
            onlyProvider: model.startsWith(ANTHROPIC_PIN)
                ? 'anthropic'
                : undefined,
            // No paid-fallback headers: the 7 s abort is under MIN_PAID_PATH_DEADLINE_SECONDS (20 s) and the route is guest-reachable.
        })
    } catch (e) {
        if (e instanceof OpenRouterError) throw e
        // openrouter.ts aborts the fetch at timeoutMs: flag it so the route
        // reports a slow upstream as a warning (CARAMEL-3E, T-10497).
        if (e instanceof Error && e.name === 'AbortError') {
            throw new OpenRouterError(
                `classify timed out after ${CLASSIFY_TIMEOUT_MS} ms`,
                undefined,
                { timedOut: true, cause: e },
            )
        }
        throw new OpenRouterError(
            `classify failed: ${(e as Error).message}`,
            undefined,
            { cause: e },
        )
    }
    const value = parseResponse(raw, signals.domain)
    cache.set(key, value)
    return { ...value, cached: false }
}
