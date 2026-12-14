// Draws a link-preview card (OgCard.tsx) to PNG bytes.
import { ImageResponse } from 'next/og'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import 'server-only'
import { OG_CARD, OG_FONT_FAMILY, OgCard, type OgCardContent } from './OgCard'

// Poppins, the site's display face (the hero ticket draws with it too). The
// headline is its ExtraBold, the brand label and joiner Bold, the support line
// Medium. Read once per process; the Docker image ships public/ beside the
// server.
const FONT_FILES = [
    { weight: 500, file: 'Poppins-Medium.ttf' },
    { weight: 700, file: 'Poppins-Bold.ttf' },
    { weight: 800, file: 'Poppins-ExtraBold.ttf' },
] as const

type LoadedFont = { weight: 500 | 700 | 800; data: Buffer }

let fonts: Promise<LoadedFont[]> | undefined
function loadFonts(): Promise<LoadedFont[]> {
    fonts ??= Promise.all(
        FONT_FILES.map(async ({ weight, file }) => ({
            weight,
            data: await readFile(
                path.join(process.cwd(), 'public', 'fonts', file),
            ),
        })),
    )
    return fonts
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
        fonts: (await loadFonts()).map(font => ({
            name: OG_FONT_FAMILY,
            data: font.data,
            weight: font.weight,
            style: 'normal' as const,
        })),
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
