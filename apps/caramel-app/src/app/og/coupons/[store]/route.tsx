// /og/coupons/<store>.png: the link-preview card of a /coupons/<store> page,
// drawn from the same catalog read as the page (store name, the number of
// codes it lists, the best percent off).
//
// It never answers with an error. A slug that names no store, a catalog read
// that fails and a render that fails all redirect to the prerendered coupons
// section card, so a shared link always carries a readable picture.
import { listStoreCoupons } from '@/lib/couponsRepo'
import {
    COUPONS_OG_CARD_ID,
    ogCardUrl,
    storeOgCardContent,
    storeOgCardVersion,
    type StoreOgCardInput,
} from '@/lib/og/ogCards'
import { ogCardPngResponse, renderOgCardPng } from '@/lib/og/renderOgCard'
import { isUkStoreDomain, resolveStoreDomain } from '@/lib/storeDomain'
import * as Sentry from '@sentry/nextjs'

export const dynamic = 'force-dynamic'

// The page puts the data its card was drawn from in `?v=` (storeOgCardImages),
// so a URL whose `v` matches the catalog shows that data for good. Anything
// else (no `v`, or a count that has moved since) is kept only briefly.
const CACHE_MATCHING_VERSION = 'public, max-age=31536000, immutable'
const CACHE_BRIEFLY = 'public, max-age=300'

type Params = { store: string }

function couponsSectionCard(): Response {
    return new Response(null, {
        status: 302,
        headers: {
            Location: ogCardUrl(COUPONS_OG_CARD_ID),
            'Cache-Control': CACHE_BRIEFLY,
        },
    })
}

export async function GET(
    request: Request,
    { params }: { params: Promise<Params> },
): Promise<Response> {
    const { store } = await params
    const base = resolveStoreDomain(store.replace(/\.png$/i, ''))
    if (!base) return couponsSectionCard()
    try {
        // One row is enough: the card needs the store's aggregate, not its list.
        const { total, facts } = await listStoreCoupons(base, 1)
        const input: StoreOgCardInput = {
            base,
            total,
            facts,
            uk: isUkStoreDomain(base),
        }
        const png = await renderOgCardPng(storeOgCardContent(input))
        const requested = new URL(request.url).searchParams.get('v')
        return ogCardPngResponse(
            png,
            requested === storeOgCardVersion(input)
                ? CACHE_MATCHING_VERSION
                : CACHE_BRIEFLY,
        )
    } catch (error) {
        Sentry.captureException(error, {
            tags: { area: 'ogCard.store' },
            extra: { store: base },
        })
        return couponsSectionCard()
    }
}
