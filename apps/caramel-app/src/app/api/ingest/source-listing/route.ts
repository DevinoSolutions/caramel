import { withRoute } from '@/lib/api/withRoute'
import {
    SOURCE_LISTING_MAX_BODY_BYTES,
    SourceListingBodySchema,
    applySourceListing,
} from '@/lib/catalog/sourceListing'
import { NextResponse } from 'next/server'

// POST /api/ingest/source-listing — which catalog codes the coupon sites still
// list, pushed by the coupons pipeline (a trusted supplier, server to server).
//
// Cross-repo contract (consumed verbatim by caramel-coupons):
//   body   { rows: [{ id: string, droppedSince: ISO datetime | null }] }
//          1..SOURCE_LISTING_MAX_ROWS rows; `droppedSince` is the last time any
//          coupon site listed the code, sent only once its store was scraped
//          again without it; null = listed (again).
//   200    { ok: true, received, changed }
//   401 without the bearer; 422 on a bad body.
//
// UPDATE-ONLY (lib/catalog/sourceListing.ts): an unknown id is ignored, never
// inserted. Same bearer + no-CORS posture as POST /api/ingest/catalog.
export const POST = withRoute(
    {
        method: 'POST',
        routeName: 'ingest/source-listing',
        apiKey: 'ingest',
        body: SourceListingBodySchema,
        maxBodyBytes: SOURCE_LISTING_MAX_BODY_BYTES,
    },
    async ({ body }) => {
        const result = await applySourceListing(body)
        return NextResponse.json({ ok: true, ...result })
    },
)
