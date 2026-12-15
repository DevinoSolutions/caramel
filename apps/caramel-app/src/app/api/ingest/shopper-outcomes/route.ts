import { withRoute } from '@/lib/api/withRoute'
import {
    readShopperOutcomes,
    ShopperOutcomesQuerySchema,
} from '@/lib/shopperOutcomes'
import { NextResponse } from 'next/server'

// GET /api/ingest/shopper-outcomes?days=7: signed-in shoppers' worked/failed
// report counts for the coupons pipeline's daily email (T-23785). Server key
// only, aggregates only; see src/lib/shopperOutcomes.ts for the source and why.
export const GET = withRoute(
    {
        method: 'GET',
        routeName: 'ingest/shopper-outcomes',
        apiKey: 'ingest',
    },
    async ({ req }) => {
        const parsed = ShopperOutcomesQuerySchema.safeParse({
            days: new URL(req.url).searchParams.get('days') ?? undefined,
        })
        if (!parsed.success) {
            return NextResponse.json(
                { error: 'Invalid query' },
                { status: 422 },
            )
        }
        return NextResponse.json(await readShopperOutcomes(parsed.data))
    },
)
