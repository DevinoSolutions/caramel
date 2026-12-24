// src/lib/env.ts
//
// Single source of truth for server-side environment variables. Eagerly
// parsed and validated at import time (see src/instrumentation.ts) so a
// misconfigured deploy fails fast at boot with a named-variable error
// instead of failing deep inside a request handler.
//
// Only DATABASE_URL is hard-required, plus at least one auth secret
// (BETTER_AUTH_SECRET or JWT_SECRET, enforced by the .refine() below) — the
// vars proven present in every real boot context (prod Dokploy + CI e2e — see
// apps/caramel-app/scripts/ci-env.ts). Everything else is optional/defaulted so
// `next dev`/`next build` never brick on a feature the current environment
// simply doesn't configure (social login, extension OAuth, email, the
// coupons-bridge sync, ...).
import {
    isValidFallbackAfterSeconds,
    isValidFallbackKey,
    isValidFallbackModel,
} from '@/lib/proxy-fallback-headers'
import { isValidWallClockPeriodMinutes } from '@/lib/wallClockSchedule'
import 'server-only'
import { z } from 'zod'

/** The Devino proxy: every model call goes here, never to OpenRouter directly. */
export const DEFAULT_OPENROUTER_API_URL = 'https://proxyai.devino.ca/v1'

/** True when `url` is openrouter.ai itself or one of its subdomains. */
function namesOpenRouterDirectly(url: string): boolean {
    let host: string
    try {
        host = new URL(url).hostname.toLowerCase()
    } catch {
        return false
    }
    return host === 'openrouter.ai' || host.endsWith('.openrouter.ai')
}

const serverObjectSchema = z.object({
    // ---- Required (fail-fast) ------------------------------------------
    DATABASE_URL: z.string().min(1, { error: 'DATABASE_URL is required' }),
    // At least one of these two is required — enforced by the .refine()
    // below (kept optional here so either one alone satisfies the schema).
    BETTER_AUTH_SECRET: z.string().min(1).optional(),
    JWT_SECRET: z.string().min(1).optional(),

    // ---- Optional / defaulted -------------------------------------------
    // OPTIONAL bridge-sync input (W4-D3). When set, the out-of-repo coupons
    // bridge job uses it to pull rows from the external, Python-owned
    // caramel_coupons Postgres into the app's OWN catalog (DATABASE_URL);
    // absent → the app just serves its own migrated + seeded catalog and no
    // bridge sync runs (logged once at boot — see instrumentation.ts). The old
    // "required → local degraded mode when unreachable" contract is retired:
    // the catalog lives in DATABASE_URL now. Leave it FULLY UNSET to serve the
    // app-owned catalog; `.min(1)` means a set-but-EMPTY value fails fast as
    // the misconfiguration it is, never accepted as a valid connection string.
    COUPONS_DATABASE_URL: z.string().min(1).optional(),
    BETTER_AUTH_URL: z.string().min(1).optional(),
    BCRYPT_SALT_ROUNDS: z.coerce.number().int().positive().default(10),
    // Catalog freshness window read by GET /api/health/db's checkCatalog
    // (hours, not ms — an ops-facing knob should be set in a unit a human
    // reaches for). Staleness alone never fails the health check; this only
    // tunes when `details.stale` flips true. Default (48h) matches the
    // previously-hardcoded CATALOG_STALE_THRESHOLD_MS.
    CATALOG_MAX_AGE_HOURS: z.coerce.number().int().positive().default(48),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    // Sign in with Apple. APPLE_CLIENT_ID is the Services ID; leaving it unset
    // keeps Apple disabled. When it IS set, the next three are REQUIRED (the
    // superRefine below fails the boot, naming each missing one): the app signs
    // its own ES256 client-secret JWT from them at runtime
    // (src/lib/auth/appleClientSecret.ts). There is deliberately NO
    // APPLE_CLIENT_SECRET — the static pre-signed JWT that used to live there
    // expired 2026-09-27 (Apple caps these at 6 months) and broke Apple sign-in.
    APPLE_CLIENT_ID: z.string().optional(),
    // Apple Developer team id (the `iss` of the signed secret).
    APPLE_TEAM_ID: z.string().optional(),
    // Id of the Sign in with Apple key (the JWT header `kid`).
    APPLE_KEY_ID: z.string().optional(),
    // Contents of that key's AuthKey_<KEY_ID>.p8 (PKCS#8 PEM). Either real
    // newlines or literal `\n` sequences — Dokploy stores env values unquoted
    // on ONE line, so the one-line form is the deployed shape.
    APPLE_PRIVATE_KEY: z.string().optional(),
    APPLE_REDIRECT_URI: z.string().optional(),
    EXTENSION_OAUTH_STATE_SECRET: z.string().optional(),
    CHROME_EXTENSION_ORIGIN: z.string().optional(),
    FIREFOX_EXTENSION_ORIGIN: z.string().optional(),
    SAFARI_EXTENSION_ORIGIN: z.string().optional(),
    ALLOWED_ORIGINS: z.string().default(''),
    // Server-to-server bearer secret — gates POST /api/coupons/expire and
    // grants the rate-limit trust exemption (src/lib/rateLimit.ts's
    // isTrustedServer). Never shipped to the extension or any other client
    // (F-003 retires the old publicly-shipped extension key, which used to
    // do both jobs from a string baked into the shipped extension).
    COUPONS_ADMIN_SECRET: z.string().optional(),
    // Server-to-server bearer for the coupons pipeline supplier — gates POST
    // /api/ingest/catalog (src/lib/rateLimit.ts's isIngestAuthorized). New in the
    // ownership inversion (the pipeline pushes catalog rows to the app). Optional
    // so a deploy that isn't an ingest target still boots; the route fail-closes
    // (401) when it's unset. Never shipped to any client.
    INGEST_API_KEY: z.string().optional(),
    // DEV-ONLY proof path (T-9413, RUNBOOK "Dev-only proof path"). When set, POST
    // /api/dev-proof/session mints a bearer for a throwaway devproof+<slug>@devino.ca
    // user so a social-only-sign-in app can be walked on an emulator without a real
    // Google/Apple account. Set it ONLY in the DEV deployment's env, NEVER in
    // production: unset, the route answers 404 like a route that does not exist
    // (src/lib/devProof.ts). Trimmed, then min(32): a short or whitespace-only
    // value fails the boot instead of becoming a guessable secret.
    DEV_PROOF_SESSION_SECRET: z.string().trim().min(32).optional(),
    UPKUMA_HEALTH_SECRET: z.string().optional(),
    // ChatGPT apps domain verification: the token the OpenAI platform issues
    // for a submission, served at /.well-known/openai-apps-challenge. Unset
    // (or blank) answers 404 there.
    OPENAI_APPS_CHALLENGE_TOKEN: z.string().optional(),
    // Sendly is the ONLY email transport (src/lib/email.ts); useSend and Resend
    // are retired. The key is optional so a dev/CI boot without email still
    // starts — sendEmail() throws loudly at send time if it is missing.
    SENDLY_API_KEY: z.string().optional(),
    // Leave unset for production (SDK default https://api.sendly.now); only
    // set to aim the SDK at a staging API.
    SENDLY_BASE_URL: z.string().optional(),
    // The BARE sender address (no "Name <...>" form; the display name is
    // SENDLY_FROM_NAME). It also selects which sends the delivery-health check
    // reads: grabcaramel.com shares the Sendly "Devino" project with other
    // Devino apps, so an empty or malformed value must fail the boot here
    // rather than let the health check scan another app's mail.
    SENDLY_FROM_EMAIL: z
        .email({
            error: 'SENDLY_FROM_EMAIL must be a bare email address such as no_reply@grabcaramel.com',
        })
        .default('no_reply@grabcaramel.com'),
    SENDLY_FROM_NAME: z.string().default('Caramel'),
    // Async email-delivery health (src/lib/emailDeliveryHealthMonitor.ts).
    // Unset → ON in production whenever SENDLY_API_KEY is set, OFF elsewhere.
    // 'false' opts a production deploy out; 'true' forces it on in dev/CI.
    // A typo'd value fails the boot instead of silently disabling the check —
    // "it was never running" is exactly the failure this monitor exists to end.
    EMAIL_DELIVERY_HEALTH_ENABLED: z.enum(['true', 'false']).optional(),
    // How often the monitor runs AND how far back each run looks (one window
    // per slot; a missed slot, such as a restart across it, leaves that window
    // unread). Minutes, because an ops knob should be set in the unit a human
    // reaches for. Runs sit on the UTC wall clock
    // (wallClockSchedule.ts), so the period must tile the day: a divisor of 60
    // below an hour (5 minutes at the least), otherwise a whole number of hours
    // dividing 24 (60, 120, 180, 240, 360, 480, 720, 1440). A bad value fails
    // the boot.
    EMAIL_DELIVERY_HEALTH_INTERVAL_MINUTES: z.coerce
        .number()
        .int()
        .positive()
        .refine(isValidWallClockPeriodMinutes, {
            // parseServerEnv prefixes the variable name, so it is not repeated here.
            error: issue =>
                `got ${String(issue.input)}; allowed: a divisor of 60 that is at least 5 (5, 6, 10, 12, 15, 20, 30), or whole hours dividing 24 (60, 120, 180, 240, 360, 480, 720, 1440)`,
        })
        .default(60),
    // Destination inbox(es) for the user support/feedback flow (POST
    // /api/support). Accepts a COMMA-SEPARATED list ("a@x.com,b@y.com" — split
    // by parseRecipientList at the send site) so adding a teammate is a deploy
    // env edit, never a code change; the real recipient list lives in the
    // deploy env, not in this public repo.
    // aladdin@devino.ca, NOT support@unotes.net: the old default was a
    // copy-paste from uNotes and BOUNCES (same defect PR #150 fixed in the
    // sites/suggest route — a real visitor's mail was lost to it).
    // Set-but-EMPTY (`SUPPORT_EMAIL_TO=`) resolves to '' and makes the support
    // route report email status 'skipped' (analytics still captured) rather
    // than mailing a blank recipient.
    // TODO(sendly): when Sendly custom-domain inboxes are ready, point this at
    // a per-app address (support@grabcaramel.com) hosted on Sendly so support
    // requests become MCP-readable with per-app permission delegation, instead
    // of landing in personal mailboxes.
    SUPPORT_EMAIL_TO: z.string().default('aladdin@devino.ca'),
    // Does a `supported` ack MAIL the requester on its own?
    //
    // OFF by default, and the default is the whole point: the ack endpoint is
    // driven by an automated pipeline, so leaving this on would let a machine
    // decide that a stranger gets mail. With it off the app only MARKS the row
    // (`status='supported'`, `notified_at` left NULL) and reports the pending
    // count in the ops notice; the send is an explicit act — POST
    // /api/ingest/site-suggestions/notify.
    //
    // A strict two-value enum, not a truthiness check: `SITE_SUGGESTIONS_AUTO_NOTIFY=yes`
    // must fail at boot with a named variable, never be read as "off" (a silent
    // downgrade) or as "on" (mail nobody asked for).
    SITE_SUGGESTIONS_AUTO_NOTIFY: z.enum(['true', 'false']).default('false'),
    // Global kill switch for shopper-typed codes CAPTURED AT CHECKOUT by the
    // extension (POST /api/coupons/submit with source 'checkout', and the
    // extension's GET /api/extension/features read of it). OFF by default in code;
    // prod stays OFF until a consent-carrying extension build (1.4.9+) is the
    // LIVE version in every store that ships Caramel: capture is opt-in per
    // shopper (owner rule 2026-10-06) and builds 1.4.3-1.4.7 would capture by
    // default with no prompt. This flag is GLOBAL and only the server's half,
    // never consent by itself: the submit route additionally refuses (403
    // consent-required) a checkout submission without the extension's consent
    // proof. It gates ONLY the automatic capture: the website's manual "Add a
    // code" form (source 'manual') works with it off.
    // A strict two-value enum, like SITE_SUGGESTIONS_AUTO_NOTIFY: a typo
    // ('yes') fails boot with this variable's name rather than being read as
    // off (capture silently never ships) or on (capture silently ships).
    // Exposed to the app as a boolean.
    SHOPPER_CODE_CAPTURE_ENABLED: z
        .enum(['true', 'false'])
        .default('false')
        .transform(value => value === 'true'),
    // Served to the extension by GET /api/extension/features. On, the
    // extension may find a store's promo box itself when no config describes
    // it. Same strict two-value enum as SHOPPER_CODE_CAPTURE_ENABLED.
    COUPON_BOX_DISCOVERY_ENABLED: z
        .enum(['true', 'false'])
        .default('false')
        .transform(value => value === 'true'),
    // Served to the extension as `couponBoxSave` by GET
    // /api/extension/features. On, a promo box the extension found and proved
    // on a store with no config may be saved as that store's config through
    // POST /api/extension/coupon-box-save (couponBoxSave.ts). On by default:
    // a saved box only becomes a served config once established accounts
    // agree on it (see the quorum below). 'false' is the kill switch: the
    // route answers 404 and the extension never calls it. Same strict
    // two-value enum as SHOPPER_CODE_CAPTURE_ENABLED.
    COUPON_BOX_SAVE_ENABLED: z
        .enum(['true', 'false'])
        .default('true')
        .transform(value => value === 'true'),
    // The supported-stores feed puts Shopify's current Apply button first on
    // Shopify checkout rows (catalog/shopifyApplyButton.ts). On by default;
    // 'false' is the kill switch: every row is served exactly as stored.
    SHOPIFY_APPLY_BUTTON_ENABLED: z
        .enum(['true', 'false'])
        .default('true')
        .transform(value => value === 'true'),
    // Quarantine + write budget of the same route (T-6221). A saved box is a
    // PROPOSAL until MIN_AGREEING_INSTALLS distinct signed-in users proposed
    // the same box for the same store (couponBoxSave.recordBoxProposal); only
    // then does it become a served store_configs row. Minimum 2 on purpose:
    // 1 would put a single account back in control of what other installs
    // click. Default 2 (T-10535): this counts ESTABLISHED accounts (older than
    // COUPON_TRUST_MIN_ACCOUNT_AGE_DAYS), and each one's proposal counts only
    // when the same user reported a code at that store as `worked` in the
    // minutes before (couponBoxCorroboration.ts).
    // The three caps count NEW proposals in the last 24 hours: per
    // user, per store, and across all callers; over a cap the route answers
    // 429 and nothing is written. Non-negative integers; 0 = refuse every
    // save on that axis. A blank value reads as unset (z.coerce would turn ''
    // into 0 and silently switch saving off); garbage fails boot.
    COUPON_BOX_SAVE_MIN_AGREEING_INSTALLS: z.preprocess(
        v => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.coerce.number().int().min(2).default(2),
    ),
    COUPON_BOX_SAVE_USER_DAILY_CAP: z.preprocess(
        v => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.coerce.number().int().min(0).default(10),
    ),
    COUPON_BOX_SAVE_STORE_DAILY_CAP: z.preprocess(
        v => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.coerce.number().int().min(0).default(20),
    ),
    COUPON_BOX_SAVE_GLOBAL_DAILY_CAP: z.preprocess(
        v => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.coerce.number().int().min(0).default(500),
    ),
    OPENROUTER_API_KEY: z.string().optional(),
    // Base URL of the OpenAI-compatible chat API that openrouter.ts POSTs
    // `${OPENROUTER_API_URL}/chat/completions` to. Unset (or blank) = the
    // Devino proxy (https://proxyai.devino.ca/v1); OPENROUTER_API_KEY must be
    // a proxy key and OPENROUTER_MODEL a proxy pin. 2026-11-18 (T-19010): a
    // blank URL used to mean openrouter.ai, so an env holding a paid sk-or key
    // called OpenRouter behind the proxy's back. A URL on openrouter.ai and an
    // sk-or key in OPENROUTER_API_KEY now fail boot, naming the variable and
    // never its value. Trailing slashes are stripped; a non-URL fails boot.
    OPENROUTER_API_URL: z
        .string()
        .optional()
        .transform(v =>
            (v?.trim() || DEFAULT_OPENROUTER_API_URL).replace(/\/+$/, ''),
        )
        .pipe(z.url()),
    OPENROUTER_MODEL: z.string().default('anthropic/claude-haiku-5-5'),
    // Coupon-box pick (POST /api/extension/coupon-box-pick): when the
    // extension's rules cannot find a store's coupon box, it may send a
    // trimmed page outline and a model picks the box. OFF by default; a strict
    // two-value enum like SHOPPER_CODE_CAPTURE_ENABLED, so a typo fails boot
    // instead of silently reading as on or off. The feature is live only when
    // this is 'true' AND COUPON_BOX_PICK_MODEL names a model; the extension
    // reads the same condition from GET /api/extension/features.
    COUPON_BOX_LLM_ENABLED: z
        .enum(['true', 'false'])
        .default('false')
        .transform(value => value === 'true'),
    // The model id the coupon-box pick sends to OPENROUTER_API_URL (same base
    // and key as the cart classifier). No default on purpose: the pick is
    // eval-gated per model (evals/couponBoxPick.eval.ts), so an unset or
    // blank value keeps the feature off rather than guessing a model.
    COUPON_BOX_PICK_MODEL: z
        .string()
        .optional()
        .transform(v => v?.trim() || undefined),
    // A FREE model the Devino proxy may answer the pick with when the pinned
    // model is slow, down or answers blank, before it pays (sent as
    // X-ORF-Free-Second-Model; the proxy ignores a paid id, a tier name or the
    // pin itself). Optional: unset sends nothing. Eval-gate it like the pin.
    COUPON_BOX_PICK_SECOND_MODEL: z
        .string()
        .optional()
        .transform(v => v?.trim() || undefined),
    // Per-day ceiling on UNCACHED coupon-box model calls, process-wide
    // (couponBoxPickBudget.ts). Non-negative integer; 0 = no model calls at
    // all (the soft kill switch, RUNBOOK.md); unset = 2000. Garbage fails boot.
    // A blank value reads as unset: z.coerce would turn '' into 0 and silently
    // switch the feature off.
    COUPON_BOX_PICK_DAILY_CAP: z.preprocess(
        v => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.coerce.number().int().min(0).default(2000),
    ),
    // Coupon trust signals (T-6222 / T-6227): who may move a code's "Verified" /
    // "failing" state. All three read a blank value as unset (z.coerce would turn
    // '' into 0 and silently switch a guard off); garbage fails boot.
    //  - COUPON_TRUST_MIN_ACCOUNT_AGE_DAYS: an account younger than this counts
    //    as an anonymous network toward a failure quorum, and may not stamp
    //    "worked" on a code somebody else listed (accountReputation.ts).
    //    0 = every account is established (the guard off).
    //  - COUPON_REPORT_MAX_PER_COUPON_PER_HOUR: most worked reports, and most
    //    failed reports, counted PER COUPON per hour whoever sends them
    //    (couponReportVelocity.ts). Over it a report is accepted and not counted.
    //  - COUPON_REPORT_MAX_LOW_TRUST_PER_COUPON_PER_HOUR: the same cap for the
    //    LOW-TRUST reporters alone (anonymous networks, young accounts), a
    //    separate smaller bucket so a swarm of them cannot use up the hourly
    //    slots established accounts report into.
    //  - COUPON_WORKED_STAMPS_PER_USER_PER_DAY: most "worked" attributions one
    //    account may stamp in a rolling 24h, through the checkout capture
    //    (checkoutWorkedStamp.ts) AND through POST /api/coupons/<id>/report
    //    {worked}, new rows and already-listed codes alike. Past it an
    //    established account's report counts as low-trust (accepted, no stamp).
    COUPON_TRUST_MIN_ACCOUNT_AGE_DAYS: z.preprocess(
        v => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.coerce.number().int().min(0).default(7),
    ),
    COUPON_REPORT_MAX_PER_COUPON_PER_HOUR: z.preprocess(
        v => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.coerce.number().int().positive().default(10),
    ),
    COUPON_REPORT_MAX_LOW_TRUST_PER_COUPON_PER_HOUR: z.preprocess(
        v => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.coerce.number().int().positive().default(5),
    ),
    COUPON_WORKED_STAMPS_PER_USER_PER_DAY: z.preprocess(
        v => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.coerce.number().int().positive().default(30),
    ),
    // Paid fallback through the Devino proxy (src/lib/proxy-fallback-headers.ts):
    // the app's OWN OpenRouter org key, sent as X-ORF-Fallback-Key only to
    // https://proxyai.devino.ca and only by the coupon-box pick, the one
    // caller (src/lib/proxy-fallback-env.ts). The wait before it goes
    // paid is at most 12 s. Unset = no header, behaviour
    // unchanged. Blank is fine; a malformed value refuses boot here (the
    // message names the variable, never the value) because a key with a
    // newline would otherwise make every LLM call throw. Server-only; CI,
    // evals and e2e never set these (vitest.eval.config.ts and
    // playwright.config.ts blank them).
    OPENROUTER_FALLBACK_API_KEY: z
        .string()
        .optional()
        .refine(isValidFallbackKey, {
            error: 'OPENROUTER_FALLBACK_API_KEY must be blank or an OpenRouter sk-or-v1-... key',
        }),
    OPENROUTER_FALLBACK_MODEL: z
        .string()
        .optional()
        .refine(isValidFallbackModel, {
            error: 'OPENROUTER_FALLBACK_MODEL must be blank or an OpenRouter model id like vendor/model',
        }),
    OPENROUTER_FALLBACK_AFTER_SECONDS: z
        .string()
        .optional()
        .refine(isValidFallbackAfterSeconds, {
            error: 'OPENROUTER_FALLBACK_AFTER_SECONDS must be blank or a plain number of seconds in (0, 12]',
        }),
    API_ENCRYPTION_ENABLED: z.string().optional(),
    // Which PostHog project this deploy's SERVER-side captures target (the
    // feedback+observability foundation). 'production' → the real project;
    // 'e2e' → the shared E2E test project (synthetic Playwright traffic, kept
    // isolated by this very dataset switch); 'disabled' → no capture at all.
    // Defaults to 'disabled' so a deploy that doesn't configure PostHog silently
    // no-ops instead of erroring. Must AGREE with the client's
    // NEXT_PUBLIC_POSTHOG_DATASET when both are explicitly set (parseServerEnv
    // fail-fasts on a mismatch).
    POSTHOG_DATASET: z
        .enum(['production', 'e2e', 'disabled'])
        .default('disabled'),
    // Browser URL of THIS deploy's PostHog project UI, project id included
    // (e.g. "https://posthog.example.com/project/123"). Used ONLY to build the
    // operator-facing deep link in support emails (the support_request_submitted
    // event filtered by feedback_id — src/lib/analytics/posthogLinks.ts).
    // Distinct from NEXT_PUBLIC_POSTHOG_HOST, which is the ingestion endpoint
    // and carries no project id — the reason the email previously had no link.
    // Unset → support emails simply carry no PostHog link. The real value lives
    // in the deploy env, not in this public repo.
    POSTHOG_PROJECT_UI_URL: z.string().optional(),
    // Account deletion also deletes the user's PostHog person and events
    // (src/lib/analytics/posthogPersonDeletion.ts). That is PostHog's PRIVATE
    // API: it needs a personal API key with the "person:write" scope and the
    // numeric id of the project the dataset above captures into. Both are
    // OPTIONAL on purpose, so a deploy without them still boots and deletes
    // accounts; the deletion then reports analytics_deletion=failed to Sentry
    // instead of staying silent. The key is a secret: deploy env only.
    POSTHOG_PERSONAL_API_KEY: z.string().optional(),
    POSTHOG_PROJECT_ID: z.string().optional(),
})

const APPLE_SIGNING_KEYS = [
    'APPLE_TEAM_ID',
    'APPLE_KEY_ID',
    'APPLE_PRIVATE_KEY',
] as const

const serverSchema = serverObjectSchema
    .refine(data => Boolean(data.BETTER_AUTH_SECRET || data.JWT_SECRET), {
        error: 'At least one of BETTER_AUTH_SECRET or JWT_SECRET must be set',
        path: ['BETTER_AUTH_SECRET'],
    })
    .superRefine((data, ctx) => {
        // T-19010: every model call goes through the Devino proxy. The
        // messages name the variable only; a key or URL never reaches a log.
        if (namesOpenRouterDirectly(data.OPENROUTER_API_URL)) {
            ctx.addIssue({
                code: 'custom',
                path: ['OPENROUTER_API_URL'],
                message:
                    'OPENROUTER_API_URL must not point at OpenRouter directly; use the Devino proxy',
            })
        }
        if (/^\s*sk-or-/.test(data.OPENROUTER_API_KEY ?? '')) {
            ctx.addIssue({
                code: 'custom',
                path: ['OPENROUTER_API_KEY'],
                message:
                    'OPENROUTER_API_KEY holds a direct OpenRouter key; use a Devino proxy key',
            })
        }
    })
    .superRefine((data, ctx) => {
        // Truthiness, not `!== undefined`: .env.example ships APPLE_CLIENT_ID=
        // empty, and an empty value means "Apple disabled" (as it always has).
        if (!data.APPLE_CLIENT_ID) return
        for (const key of APPLE_SIGNING_KEYS) {
            if (!data[key]) {
                ctx.addIssue({
                    code: 'custom',
                    path: [key],
                    message: `${key} is required when APPLE_CLIENT_ID is set (the app signs its own Apple client secret)`,
                })
            }
        }
    })

export type ServerEnv = z.infer<typeof serverObjectSchema>

/** Every key the server schema validates — used by the .env.example drift test. */
export const SERVER_ENV_KEYS = Object.keys(
    serverObjectSchema.shape,
) as (keyof ServerEnv)[]

/**
 * Pure, side-effect-free parse. Exported so tests can exercise
 * missing/invalid fixtures without mutating `process.env`. The parameter is
 * a plain string-keyed bag (not `NodeJS.ProcessEnv`) so partial test
 * fixtures — which don't carry every ambient var like `NODE_ENV` — satisfy
 * the type; `process.env` itself is structurally assignable to it.
 */
export function parseServerEnv(
    source: Record<string, string | undefined> = process.env,
): ServerEnv {
    const result = serverSchema.safeParse(source)
    if (!result.success) {
        const details = result.error.issues
            .map(
                issue =>
                    `${issue.path.join('.') || '(root)'}: ${issue.message}`,
            )
            .join('; ')
        throw new Error(`Invalid environment configuration — ${details}`)
    }
    const data = result.data

    // ---- Cross-surface PostHog guards (fail-fast at boot) ----------------
    // (a) The server dataset and the client dataset must not silently
    // disagree. Compared on the RAW source (not the defaulted values) so this
    // only fires when BOTH are explicitly set to different datasets — the case
    // that would ship server events to one project and browser events to
    // another.
    const serverDataset = source.POSTHOG_DATASET
    const clientDataset = source.NEXT_PUBLIC_POSTHOG_DATASET
    if (serverDataset && clientDataset && serverDataset !== clientDataset) {
        throw new Error(
            `Invalid environment configuration — POSTHOG_DATASET (${serverDataset}) and NEXT_PUBLIC_POSTHOG_DATASET (${clientDataset}) disagree; both must name the same PostHog dataset.`,
        )
    }
    // (b) The read-only personal API key is a Playwright/CI-only credential
    // (the eval/verification harness uses it to QUERY PostHog). It must NEVER
    // live in an app/server/container env in ANY dataset mode — its presence
    // here is a key-hygiene violation, so boot fails loudly rather than
    // shipping a query-capable key into a running container.
    if (source.POSTHOG_E2E_TEST_PROJECT_QUERY_READ_ONLY_PERSONAL_API_KEY) {
        throw new Error(
            'Invalid environment configuration — POSTHOG_E2E_TEST_PROJECT_QUERY_READ_ONLY_PERSONAL_API_KEY must never be set in an app/server/container env; it is a Playwright/CI-only read key.',
        )
    }

    return data
}

// Eager singleton — importing this module (see instrumentation.ts) throws
// immediately on a broken env instead of waiting for the first request that
// happens to touch the missing variable.
export const env = parseServerEnv()
