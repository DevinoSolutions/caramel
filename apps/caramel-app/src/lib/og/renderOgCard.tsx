// Draws a link-preview card (OgCard.tsx) to PNG bytes.
import { ImageResponse } from 'next/og'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import 'server-only'
import { OG_CARD, OG_FONT_FAMILY, OgCard, type OgCardContent } from './OgCard'

// The site's display face (the hero ticket uses the same file). Read once per
// process; the Docker image ships public/ beside the server.
let fontData: Promise<Buffer> | undefined
function loadFont(): Promise<Buffer> {
    fontData ??= readFile(
        path.join(process.cwd(), 'public', 'fonts', 'Poppins-Bold.ttf'),
    )
    return fontData
}

/**
 * The card as PNG bytes. Awaited in full on purpose: ImageResponse renders
 * while its body streams, so a failure there would reach the crawler as a
 * broken picture instead of an error the caller can answer.
 */
export async function renderOgCardPng(
    content: OgCardContent,
): Promise<ArrayBuffer> {
    const image = new ImageResponse(<OgCard {...content} />, {
        width: OG_CARD.width,
        height: OG_CARD.height,
        fonts: [
            {
                name: OG_FONT_FAMILY,
                data: await loadFont(),
                weight: 700,
                style: 'normal',
            },
        ],
    })
    return image.arrayBuffer()
}

export function ogCardPngResponse(
    png: ArrayBuffer,
    cacheControl: string,
): Response {
    return new Response(png, {
        headers: {
            'Content-Type': 'image/png',
            'Cache-Control': cacheControl,
        },
    })
}
