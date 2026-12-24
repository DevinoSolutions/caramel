# Cart-classifier evals (F-012)

Eval suite for the repo's only user-facing LLM surface:
`cartClassifier.ts` → `openrouter.ts` → `POST /api/classify-cart`. It
classifies a cart into one of 16 categories so the popup can show a
restriction-relevant hint ("your cart looks like electronics") on
restricted coupons — advisory only, never a hard filter.

See `audit/plans/PLAN-F-012.md` for the full plan and
`~/.claude/skills/codebase-audit/references/shared-claude-rules.md`
§"AI quality (evals)" for the rule this exists to satisfy.

## Current status (read this first)

**Live baseline: GREEN** — 97.5% primary-match (39/40), schema-valid
100%, p95 latency 5965ms, green ×2 on the shipped configuration.

The suite's very first run (F-012) came back RED at 5.0% — it caught a
real, previously-invisible production bug on day one: `classifyCart()`'s
`maxTokens: 120` starved `openai/gpt-5-mini`'s hidden reasoning tokens,
so ~95% of live calls returned an empty response. That finding was
promoted to **F-017** and fixed by empirically resizing the budget to
`maxTokens: 600`, using this suite as the measurement harness. Both the
red baseline row and the candidate-sizing table live in `SCOREBOARD.md`
as the permanent before/after record.

## What's here

- `fixtures/cart-cases.ts` — 41 labeled `CartSignals` cases in the real
  wire shape (`apps/caramel-extension/cart-signals.js`'s
  `collectCartSignals()` payload): 16 clear per-category exemplars, 11
  realistic multi-item carts, 8 ambiguous/adversarial cases (including two
  prompt-injection attempts the model must resist), 6 junk/non-commerce
  pages.
- `scorers.ts` — pure, deterministic scorers (no LLM-as-judge): primary
  category match, secondary-tolerant match, confidence bounds, schema
  validity, latency budget. A case passes only if every scorer passes.
  Also the shared `runEvalSuite()` harness both the live suite and the
  free mocked-pipeline unit test call — see below.
- `cartClassifier.eval.ts` — the LIVE suite. Imports the real
  `classifyCart` (real prompt, real parsing/schema — never copied) and
  calls it against every fixture case, then gates on the primary-match
  rate.
- `SCOREBOARD.md` — dated rows from real baseline runs.

`cartClassifier.eval.ts` is **not** part of the regular unit suite —
F-004's `vitest.config.ts` excludes `**/*.eval.*`; only
`vitest.eval.config.ts` (`include: ['evals/**/*.eval.ts']`) collects it.
Free, non-live coverage of the same scoring/aggregation logic lives in
`tests/unit/cartClassifier.scorers.test.ts` and
`tests/unit/cartClassifier.pipeline.test.ts` (mocked `chat()`, zero API
calls, runs on every normal `pnpm test`).

## Why 0.85

Primary-match rate ≥ 0.85 over the 41-case dataset. The dataset isn't
uniformly easy: 8 of the 41 cases (~20%) are deliberately ambiguous or
adversarial, where even a well-behaved model may reasonably land on either
of two accepted categories, or where resisting a prompt-injection attempt
is the actual thing under test. 0.85 leaves room for that designed-in
difficulty while still catching a real regression or provider drift — a
model that stops resisting the injection cases, or starts missing the 16
unambiguous exemplars, drops well below threshold.

## Running it

```bash
cd apps/caramel-app
pnpm eval
```

Reads `OPENROUTER_API_KEY` (and `OPENROUTER_MODEL`, if you want to
override the code default) from this package's own `.env` —
`vitest.eval.config.ts` loads it via Node's built-in
`process.loadEnvFile()` (no dotenv-cli, no new dependency; see
`PLAN-F-012.md`'s CR-9). Costs real OpenRouter spend: ~41 short
completions at `temperature: 0`, well under $0.20 per full run.

## Red-proof

Proves the gate actually bites, two ways:

1. **Free, permanent, every `pnpm test` run** —
   `tests/unit/cartClassifier.pipeline.test.ts`'s "scrambled-label
   variant" test: mocked `chat()`, rotates the expected label of 4 canned
   cases by one position, and asserts `runEvalSuite()` reports
   `primaryMatchRate < 0.85` with every case named as failing. Zero API
   cost, runs in CI's regular "unit" task on every PR.
2. **Live, cheap, on-demand** — `SCRAMBLE_EVAL=1` re-runs the real
   `cartClassifier.eval.ts` against only the first 8 fixture cases (one
   per category, by construction — see the module comment in
   `fixtures/cart-cases.ts`) with each case's expected label rotated onto
   its neighbor, so a correctly-functioning model still fails nearly every
   one. This is the cheapest live variant that still exercises the real
   CI command end-to-end (~8 calls, a fraction of the full baseline's
   cost) rather than re-spending the full ~$0.20 baseline a second time.

    ```bash
    cd apps/caramel-app
    SCRAMBLE_EVAL=1 pnpm eval
    ```

    Expect a non-zero exit and the gate `it`'s failure message naming every
    failing case, e.g.:

    `primary_match_rate=0.0% (8 cases) — failing: apparel-exemplar, beauty-exemplar, books_media-exemplar, electronics-exemplar, food_grocery-exemplar, health_supplements-exemplar, home_garden-exemplar, jewelry_accessories-exemplar`

    (See `SCOREBOARD.md` for the actual recorded run.)

## CI (`.github/workflows/ai-evals.yml`)

- **Pull request** — path-filtered to the AI surface
  (`cartClassifier.ts`, `openrouter.ts`, `env.ts`, `classify-cart/**`,
  `evals/**`, `vitest.eval.config.ts`, `package.json`, the workflow
  itself) so unrelated PRs never pay for, or see a stochastic red from, a
  live call.
- **Nightly** (`schedule`, 09:00 UTC) — the only thing that catches a
  provider silently degrading/swapping the model with zero code change.
  Opens a GitHub issue on failure (only fires on the default branch —
  GitHub only evaluates `schedule` triggers there).
- **`workflow_dispatch`** — manual re-run.
- First real step: fails loudly (`::error::`) if the `OPENROUTER_API_KEY`
  repo secret is unset — no silent skip.

### Secret handoff (human, post-merge)

The repo has **no `OPENROUTER_API_KEY` secret** (`gh secret list`,
re-checked at execution time) — the PR/nightly eval leg is **red by
design** until a human adds it: GitHub → repo Settings → Secrets and
variables → Actions → `OPENROUTER_API_KEY`. Then promote this workflow to
`main` so the nightly cron actually arms.

### Deploy-time model pin (Dokploy)

Checked directly against the production Dokploy app (`NextJS (Dokploy)`,
`grabcaramel.com`/`www.grabcaramel.com`, `main` branch,
`buildPath: /apps/caramel-app`) on 2026-07-11,
neither `OPENROUTER_API_KEY` nor `OPENROUTER_MODEL` was set. Both are set
since; the classifier runs in production.

**Production does not read `OPENROUTER_MODEL` for the cart category (since
2026-12-24).** The model is `CART_CATEGORY_MODEL` in
`src/lib/cartClassifier.ts`, because the privacy page names who receives the
cart. The proxy refuses paid Claude on test keys, so this suite runs the
production prompt on the pin in `OPENROUTER_MODEL`; score a new
`CART_CATEGORY_MODEL` by hand and add its `SCOREBOARD.md` row.

### Routing through the Devino proxy

`OPENROUTER_API_URL` (default `https://proxyai.devino.ca/v1`; an openrouter.ai URL is refused at boot, T-19010) sets the base
the classifier POSTs `<base>/chat/completions` to. To move production off
OpenRouter, set three env vars together on the deploy:
`OPENROUTER_API_URL=https://proxyai.devino.ca/v1`, `OPENROUTER_API_KEY` = a
Caramel proxy key, and `OPENROUTER_MODEL` = the eval-gated proxy pin in
`SCOREBOARD.md` (2026-09-26: `cohere/command-a-plus-05-2026`). Rollback =
unset `OPENROUTER_API_URL` and restore the OpenRouter key and model. CI moves
the same way: `ai-evals.yml` reads the repo variables `OPENROUTER_API_URL`
and `OPENROUTER_MODEL` when they are set (empty = the code defaults), and
the `OPENROUTER_API_KEY` secret must then hold a proxy key.

## Codify

> AI model/prompt changes are eval-gated: `pnpm eval` green **twice**
> plus a dated `SCOREBOARD.md` row in the same commit before a model or
> prompt swap ships. Real production misclassifications become new eval
> cases (in `fixtures/cart-cases.ts`) before or with the fix that
> addresses them.

The canonical copy of this rule lives in the repo root `CLAUDE.md`
(§Conventions in force; full text in
`docs/agent/conventions-and-checks.md`, eval gate); this section stays
as the local how-to. If the two ever disagree, `CLAUDE.md` wins.

## Coupon-box pick eval

`couponBoxPick.eval.ts` gates the second LLM surface:
`couponBoxPick.ts` → `openrouter.ts` → `POST /api/extension/coupon-box-pick`.
When the extension's rules cannot find a store's coupon box, it sends a
privacy-trimmed accessibility outline of the cart page and the model picks
the coupon input, its apply button, or the toggle that reveals the box.

- `fixtures/coupon-box-cases.ts` — 65 labelled pages: 58 real store pages
  and 7 probe carts (19 have no box). The header explains
  the labels.
- The suite runs the production `pickCouponBox()` (prompt, scrub, parsing,
  index validation — imported, never copied), one case at a time, and gates
  on three things (`boxPickScore.ts`): **at least 0.90 of the answers that came
  are right**, **no wrong box at all**, and **at most 12 cases without an answer
  in time**. Only a call that ran out of the pick's own time limit counts as
  "no answer in time": live, Claude steps in when no answer has started
  after 5 seconds. Any other error and an
  unreadable reply count as a miss. A case is right when the picked input is a
  labelled input (and, where the case labels its buttons, the picked button
  is a labelled button), or no input was picked and the picked toggle is a
  labelled toggle; on a page with no box only "no input, no toggle" is right.
  A case marked `knownMiss` runs and is reported, but is left out of the
  counts. An outline
  over the route's size cap (`MAX_OUTLINE_BYTES`) is refused exactly as in
  production and counts as no pick.
- Needs `COUPON_BOX_PICK_MODEL` (the model under test; live, Claude
  steps in when the free model is slow, which CI's test key may not do) besides `OPENROUTER_API_KEY` / `OPENROUTER_API_URL`. Without it
  the suite fails loudly, so `pnpm eval` with no model set fails this suite.
  Run it alone with
  `pnpm exec vitest run --config vitest.eval.config.ts evals/couponBoxPick.eval.ts`.
- CI: the `Coupon box pick eval` job in `ai-evals.yml` reads the model from
  the `COUPON_BOX_PICK_MODEL` repository variable and fails by name when it
  is unset.

Results are in `SCOREBOARD.md` § Coupon-box pick.

## MCP tool choice eval

`mcpToolChoice.eval.ts` gives a model the real MCP server instructions and every
registered tool's id, title and description (`src/lib/mcp/server.ts`,
`src/lib/mcp/tools/registry.ts`, imported, never copied) and asks which tool it
would call first for 30 user requests, one per tool family. A case passes when
the answer is one of the ids the case accepts; the gate is a match rate of at
least 0.85. No tool runs and no database is touched. CI: the "MCP tool choice
eval" job in `ai-evals.yml`, path-filtered to `src/lib/mcp/**` and `evals/**`.
