import { cachedActiveSources } from '@/lib/anonymousReadCaches'
import { consumeAnonymousWriteQuota } from '@/lib/anonymousWriteQuota'
import { handleRouteError } from '@/lib/api/handleRouteError'
import { withRoute } from '@/lib/api/withRoute'
import { nextApiResponse } from '@/lib/apiResponseNext'
import { MAX_SOURCE_REQUESTS_PER_DAY, requestSource } from '@/lib/couponsRepo'
import { sendEmail } from '@/lib/email'
import { SITE_SUGGESTION_OPS_EMAIL } from '@/lib/siteSuggestionNotices'
import { normalizeSuggestedDomain } from '@/lib/siteSuggestions'
import { toSourceMetrics } from '@/lib/sourceMetrics'
import * as Sentry from '@sentry/nextjs'
import { z } from 'zod'

// Strict on presence only (missing/empty `website` -> 422 — the flagged
// PLAN-F-007.md §Breaking change for this route, table row "POST
// strict(website)->422"). Deeper semantic validity (parses as a plausible
// domain, length <= 253) stays the route's own business logic below,
// returning its pre-existing custom 400 "Invalid website." — same split
// as extension/oauth's signed-state check: presence is a body-shape
// concern (the wrapper's job), plausibility is not.
//
// T-6225: `.max(2048)` bounds what an anonymous caller can make the route
// parse (a URL with megabytes of path/userinfo is not a store request); it
// answers 422 like any other shape violation.
const SourceCreateBodySchema = z.object({
    website: z.string().trim().min(1).max(2048),
})

// The page's toast reads `error`, so both go in the body.
const QUOTA_MESSAGE =
    'You have requested a lot of stores. Please try again later.'
const DAILY_CAP_MESSAGE =
    'We have received a lot of store requests today. Please try again tomorrow.'

// Nothing reads the `sources` table on its own, so a person learns of a request
// by mail. Over this many a day the row is still saved, the mail is not sent.
const OPS_MAILS_PER_DAY = 40
// From here on every request reports to Sentry (one issue, same message), so
// somebody looks long before MAX_SOURCE_REQUESTS_PER_DAY refuses a visitor.
const DAILY_CAP_ALARM_AT = MAX_SOURCE_REQUESTS_PER_DAY / 5

/** Tell a person. Returns nothing to the caller: the row is saved either way. */
async function mailOps(host: string): Promise<void> {
    try {
        await sendEmail({
            to: SITE_SUGGESTION_OPS_EMAIL,
            subject: 'Caramel Source Request',
            text: `A visitor asked for a new coupon source on /sources: ${host}`,
        })
    } catch (error) {
        console.error(`[sources] ops email failed for ${host}:`, error)
        Sentry.captureException(error, {
            tags: { operation: 'source_request_email', route: 'sources' },
            extra: { host },
        })
    }
}

export const GET = withRoute(
    { method: 'GET', routeName: 'sources', rateLimit: 'read' },
    async ({ req }) => {
        try {
            // Same mapper the /sources server component uses — see
            // lib/sourceMetrics.ts for why the two must never drift. The rows
            // come through the 5-minute in-process cache (T-6226): the
            // aggregate LEFT JOINs the whole coupons table and Cloudflare
            // reports this path DYNAMIC, so it was a Postgres scan per call.
            const sourcesWithMetrics = toSourceMetrics(
                await cachedActiveSources(),
            )

            return nextApiResponse(req, 200, 'sources', sourcesWithMetrics)
        } catch (error) {
            console.error('Error fetching sources:', error)
            return handleRouteError(error, {
                req,
                message: 'Error fetching sources.',
            })
        }
    },
)

export const POST = withRoute(
    {
        method: 'POST',
        routeName: 'sources',
        rateLimit: 'mutation',
        origin: true,
        body: SourceCreateBodySchema,
    },
    async ({ req, body }) => {
        try {
            // T-6225: the same normalizer /api/sites/suggest uses, so a host
            // that is not a store (no registrable domain under a real public
            // suffix, e.g. `zzz1.xx`) cannot be minted in bulk. What is stored
            // is the lowercased, www-less HOSTNAME, never the typed string
            // (path/query/userinfo are attacker bytes that ops would later
            // read as a store name).
            const host = normalizeSuggestedDomain(body.website)
            if (!host || host.length > 253) {
                return nextApiResponse(req, 400, 'Invalid website.', null)
            }

            // One address cannot use up the daily limit by itself.
            const quota = await consumeAnonymousWriteQuota(req, 'sources')
            if (!quota.allowed) {
                const res = nextApiResponse(
                    req,
                    429,
                    QUOTA_MESSAGE,
                    null,
                    QUOTA_MESSAGE,
                )
                res.headers.set('Retry-After', String(quota.retryAfterSec))
                return res
            }

            const result = await requestSource(host)
            if (result.kind === 'over_daily_cap') {
                Sentry.captureMessage(
                    'Source requests: daily limit reached, visitors are being refused',
                    {
                        level: 'error',
                        tags: { operation: 'source_request_daily_cap' },
                    },
                )
                const res = nextApiResponse(
                    req,
                    429,
                    DAILY_CAP_MESSAGE,
                    null,
                    DAILY_CAP_MESSAGE,
                )
                res.headers.set('Retry-After', '3600')
                return res
            }
            if (result.kind === 'created') {
                if (result.earlierToday + 1 >= DAILY_CAP_ALARM_AT) {
                    Sentry.captureMessage(
                        'Source requests: unusually many today, the daily limit is coming closer',
                        {
                            level: 'warning',
                            tags: { operation: 'source_request_alarm' },
                            extra: {
                                today: result.earlierToday + 1,
                                limit: MAX_SOURCE_REQUESTS_PER_DAY,
                            },
                        },
                    )
                }
                if (result.earlierToday < OPS_MAILS_PER_DAY) await mailOps(host)
            }
            // 'duplicate' answers exactly like 'created': the shopper's intent
            // (the store is on the list) holds either way, and a different
            // answer would let a caller probe which hosts were requested.
            return nextApiResponse(
                req,
                200,
                'Source submission requested successfully!',
            )
        } catch (error) {
            console.error('Error creating source:', error)
            return handleRouteError(error, {
                req,
                message: 'Error creating source.',
            })
        }
    },
)
