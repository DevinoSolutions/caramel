// THE link-preview (Open Graph) card: the one component every card on the
// site is drawn with, and the one place its type sizes are decided.
//
// A preview is shown about 520px wide in a chat or a feed, well under half its
// 1200px canvas, so the floors below are what stays readable there. They are
// constants on purpose: tests/unit/og-cards.test.tsx renders every card and
// fails on any text or logo outside them.
import type { ReactElement } from 'react'

export const OG_CARD = {
    width: 1200,
    height: 630,
    /** The page's own headline: the largest size that fits `headlineMaxLines`. */
    headlineSizes: [88, 80, 72, 64],
    headlineMaxLines: 3,
    /** The single support line or datum under the headline. */
    supportSize: 40,
    supportFloor: 36,
    /** The app name beside the logo. */
    brandSize: 34,
    /** Nothing on a card is smaller than this. */
    textFloor: 28,
    logoSize: 56,
    logoCeiling: 56,
    padding: 72,
} as const

const HEADLINE_FLOOR = Math.min(...OG_CARD.headlineSizes)
const HEADLINE_CEILING = Math.max(...OG_CARD.headlineSizes)
export const OG_HEADLINE_RANGE = {
    floor: HEADLINE_FLOOR,
    ceiling: HEADLINE_CEILING,
} as const

const COLORS = {
    background: '#171210',
    headline: '#ffffff',
    support: '#ff9a62',
    caramel: '#ea6925',
} as const

export const OG_FONT_FAMILY = 'Poppins'

export type OgCardContent = {
    /** Written for the card: what this page is, no " | Caramel" suffix. */
    headline: string
    /** At most one line: a real datum from the page, or one plain sentence. */
    support?: string
}

// Advance widths of Poppins Bold as a fraction of the font size, by character
// class. Rounded up, so the estimate wraps slightly early, never late.
function advanceOf(character: string): number {
    if (character === ' ') return 0.28
    if ("iIjl.,:;'!|".includes(character)) return 0.32
    if ('mwMW%&@'.includes(character)) return 0.95
    if ('ftr-()/'.includes(character)) return 0.45
    if (character >= 'A' && character <= 'Z') return 0.74
    if (character >= '0' && character <= '9') return 0.68
    return 0.64
}

function widthOf(text: string, fontSize: number): number {
    let total = 0
    for (const character of text) total += advanceOf(character)
    return total * fontSize
}

/** Lines a greedy word wrap needs for `text` at `fontSize` in `maxWidth`. */
function linesNeeded(text: string, fontSize: number, maxWidth: number): number {
    const space = widthOf(' ', fontSize)
    let lines = 1
    let used = 0
    for (const word of text.split(/\s+/).filter(Boolean)) {
        const wordWidth = widthOf(word, fontSize)
        if (used > 0 && used + space + wordWidth > maxWidth) {
            lines += 1
            used = 0
        }
        // A single word wider than the line breaks across lines.
        if (wordWidth > maxWidth) {
            lines += Math.ceil(wordWidth / maxWidth) - 1
            used = wordWidth % maxWidth
        } else {
            used += (used > 0 ? space : 0) + wordWidth
        }
    }
    return lines
}

/**
 * The headline's font size: the largest step that fits the line budget. A
 * headline too long for the smallest step stays at the floor and is cut with
 * an ellipsis by the card's line clamp.
 */
export function headlineFontSize(headline: string): number {
    const maxWidth = OG_CARD.width - OG_CARD.padding * 2
    return (
        OG_CARD.headlineSizes.find(
            size =>
                linesNeeded(headline, size, maxWidth) <=
                OG_CARD.headlineMaxLines,
        ) ?? HEADLINE_FLOOR
    )
}

// The Caramel mark (public/caramel.svg), inlined: the renderer draws vector
// paths but cannot fetch a file from the site it is running inside.
const LOGO_PATH =
    'M69.29,94.72c-.22,3.23-.19,7.15-.17,10.94.03,5.25.59,10.19.71,11.31.6,5.63,1.45,9.1,2.64,13.3,3.63,12.8,12.45,17.89,24.46,15.19,20.44-4.6,32.65-18.86,39.68-39.07,1.18-3.37,1.96-6.9,3.11-10.28,1.3-3.82,3.42-6.95,7.52-7.56,5.52-.81,9.21,2.85,8.12,8.67-4.8,25.71-15.21,47.8-38.35,59.63-18.62,9.52-37.98,11.07-56.55-.77-10.5-6.7-16.25-17.58-19.17-29.93-5.23-22.08-4.93-44.07,3.16-65.4,5.45-14.37,14.07-26.06,28.05-31.79,13.03-5.34,31.17-4.19,39.48,7.89,4.14,6.02,6.86,12.75,7.24,20.31.23,4.63-2.18,8.37-5.39,9.03-2.94.6-6.11-2.04-7.61-6.44-.74-2.16-1.28-4.41-2.04-6.56-3.06-8.6-9.39-10.88-16.26-5.48-8.45,6.65-12.74,16.45-15.32,26.82-1.37,5.5-2.59,9.61-3.32,20.18Z'

export function OgCard({ headline, support }: OgCardContent): ReactElement {
    return (
        <div
            style={{
                width: OG_CARD.width,
                height: OG_CARD.height,
                display: 'flex',
                flexDirection: 'column',
                backgroundColor: COLORS.background,
                borderBottom: `16px solid ${COLORS.caramel}`,
                padding: OG_CARD.padding,
                paddingTop: 56,
                paddingBottom: 48,
                fontFamily: OG_FONT_FAMILY,
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center' }}>
                <svg
                    width={OG_CARD.logoSize}
                    height={OG_CARD.logoSize}
                    viewBox="0 0 192 192"
                >
                    <rect
                        width="192"
                        height="192"
                        rx="44"
                        fill={COLORS.caramel}
                    />
                    <path d={LOGO_PATH} fill="#ffffff" />
                </svg>
                <div
                    data-og-role="brand"
                    style={{
                        display: 'flex',
                        marginLeft: 18,
                        fontSize: OG_CARD.brandSize,
                        color: COLORS.headline,
                    }}
                >
                    Caramel
                </div>
            </div>
            <div
                style={{
                    display: 'flex',
                    flexDirection: 'column',
                    flexGrow: 1,
                    justifyContent: 'center',
                }}
            >
                <div
                    data-og-role="headline"
                    style={{
                        display: 'block',
                        fontSize: headlineFontSize(headline),
                        lineHeight: 1.12,
                        letterSpacing: '-0.02em',
                        color: COLORS.headline,
                        lineClamp: OG_CARD.headlineMaxLines,
                        wordBreak: 'break-word',
                    }}
                >
                    {headline}
                </div>
                {support ? (
                    <div
                        data-og-role="support"
                        style={{
                            display: 'block',
                            marginTop: 28,
                            fontSize: OG_CARD.supportSize,
                            lineHeight: 1.2,
                            color: COLORS.support,
                            lineClamp: 1,
                        }}
                    >
                        {support}
                    </div>
                ) : null}
            </div>
        </div>
    )
}
