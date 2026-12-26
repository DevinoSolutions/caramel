import { withRoute } from '@/lib/api/withRoute'
import {
    LAST_REAL_TRIES_MAX_BODY_BYTES,
    LastRealTriesBodySchema,
    applyLastRealTries,
} from '@/lib/catalog/lastRealTries'
import { NextResponse } from 'next/server'

// POST /api/ingest/last-real-tries — when codes the catalog already holds were
// last really tried in the shop, pushed by the coupons pipeline
// (scripts/backfill_last_real_try_push.py there; server to server).
//
// Cross-repo contract (consumed verbatim by caramel-coupons):
//   body   { rows: [{ id: string, site: string, code: string,
//                     at: ISO datetime with offset, result: 'works' | 'refused' }] }
//          1..LAST_REAL_TRIES_MAX_ROWS rows.
//   200    { ok: true, received, changed, unchanged, otherCoupon, notFound }
//   401 without the bearer; 422 on a bad body.
//
// Sets two columns and nothing else (lib/catalog/lastRealTries.ts). Same bearer
// + no-CORS posture as POST /api/ingest/catalog.
export const POST = withRoute(
    {
        method: 'POST',
        routeName: 'ingest/last-real-tries',
        apiKey: 'ingest',
        body: LastRealTriesBodySchema,
        maxBodyBytes: LAST_REAL_TRIES_MAX_BODY_BYTES,
    },
    async ({ body }) => {
        const result = await applyLastRealTries(body)
        return NextResponse.json({ ok: true, ...result })
    },
)
