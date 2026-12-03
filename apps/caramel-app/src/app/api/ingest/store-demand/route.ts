import { withRoute } from '@/lib/api/withRoute'
import { listStoreDemand, StoreDemandQuerySchema } from '@/lib/storeDemand'
import { NextResponse } from 'next/server'

// GET /api/ingest/store-demand?days=<1-90>&limit=<1-5000>
//
// The coupons pipeline's READ door onto shopper demand: which stores
// shoppers ran Caramel on recently, so verification can prove those stores'
// codes first. Same bearer and posture as the other ingest doors (INGEST_API_KEY
// via withRoute's apiKey:'ingest', fail-closed when unset; server-to-server, no
// CORS, no rate limit).
//
// Cross-repo contract (consumed by caramel-coupons):
//   200 { stores: [{ site, shoppers, failed, worked }] }, busiest first.
//   Aggregates only: no reporter, user or coupon ids. 401 without the bearer;
//   422 on a bad query.
export const GET = withRoute(
    {
        method: 'GET',
        routeName: 'ingest/store-demand',
        apiKey: 'ingest',
    },
    async ({ req }) => {
        const params = new URL(req.url).searchParams
        const parsed = StoreDemandQuerySchema.safeParse({
            days: params.get('days') ?? undefined,
            limit: params.get('limit') ?? undefined,
        })
        if (!parsed.success) {
            return NextResponse.json(
                { error: 'Invalid query' },
                { status: 422 },
            )
        }
        const stores = await listStoreDemand(parsed.data)
        return NextResponse.json({ stores })
    },
)
