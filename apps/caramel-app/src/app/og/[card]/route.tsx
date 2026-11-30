// /og/<card>.png: the link-preview card of every page whose card is fixed at
// build time (src/lib/og/ogCards.ts). Prerendered by `next build`, so serving
// one is a static file read, and the store card route can fall back to the
// coupons card even when rendering is what failed.
import { OG_CARDS } from '@/lib/og/ogCards'
import { ogCardPngResponse, renderOgCardPng } from '@/lib/og/renderOgCard'
import { notFound } from 'next/navigation'

export const dynamic = 'force-static'
export const dynamicParams = false

type Params = { card: string }

export function generateStaticParams(): Params[] {
    return [...OG_CARDS.keys()].map(id => ({ card: `${id}.png` }))
}

export async function GET(
    _request: Request,
    { params }: { params: Promise<Params> },
): Promise<Response> {
    const { card } = await params
    const content = OG_CARDS.get(card.replace(/\.png$/, ''))
    if (!content) notFound()
    // A card's URL carries a hash of its words (ogCardImages), so a URL never
    // changes what it shows.
    return ogCardPngResponse(
        await renderOgCardPng(content),
        'public, max-age=31536000, immutable',
    )
}
