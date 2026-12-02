// THE link-preview (Open Graph) card: the one component every card on the
// site is drawn with, and the one place its sizes are decided.
//
// A preview is shown about 520px wide in a chat or a feed, so the card holds
// three things and nothing else: the brand label, an icon tile, and the page's
// own headline with at most one support line.
//
// The numbers are spec v2 of the shared card registry
// (github.com/DevinoSolutions/og-cards, scripts/rules.mjs), copied here.
// tests/unit/og-cards.test.tsx renders every card and fails on any text, logo
// or tile outside the limits.
import type { ReactElement } from 'react'
import { BRAND_ICONS, GENERAL_ICONS, type GeneralIconName } from './ogIcons'
import {
    POPPINS_EXTRABOLD_ADVANCES,
    POPPINS_EXTRABOLD_MAX_ADVANCE,
} from './poppinsExtraBoldAdvances'
import { STORE_MARKS } from './storeMarks.generated'

export const OG_SPEC_VERSION = 'v2'

export const OG_CARD = {
    width: 1200,
    height: 630,
    paddingX: 64,
    paddingY: 52,
    /** Brand label, top-left. */
    logoSize: 60,
    brandNameSize: 40,
    /** Icon tile, top-right. */
    tile: 148,
    tileRadius: 32,
    /** The "vs" / "+" between two tiles. */
    joinerSize: 44,
    /** The page's own headline: the largest size that fits wins. */
    headlineSizes: [128, 120, 112, 104, 96, 88, 80],
    headlineMaxLines: 3,
    headlineLineHeight: 1.04,
    headlineLetterSpacing: -0.025,
    /** The single support line under the headline. */
    supportSize: 48,
    supportLineHeight: 1.2,
    textGap: 18,
} as const

/** What no card may go under (or, for the logo, over). */
export const OG_LIMITS = {
    headlineFloor: 80,
    supportMin: 44,
    textMin: 40,
    logoMaxHeight: 64,
    tileMin: 132,
} as const

const COLORS = {
    background: '#171210',
    foreground: '#ffffff',
    accent: '#ea6925',
    muted: '#d9c9bf',
    onAccent: '#171210',
} as const

export const OG_FONT_FAMILY = 'Poppins'

type TypeRule = {
    icon: OgIcon | 'brand' | null
    fallback?: OgIcon
    pair?: string
}

// Every card type has a default icon. `brand` means the tile must show the
// other party's own logo; without one the card falls back to a general icon.
// `pair` joins the Caramel logo to that logo.
const TYPES = {
    home: { icon: null },
    pricing: { icon: 'general:tag' },
    docs: { icon: 'general:book-open' },
    integration: { icon: 'brand', fallback: 'general:plug', pair: '+' },
    'agent-setup': { icon: 'brand', fallback: 'general:plug', pair: '+' },
    compare: { icon: 'brand', fallback: 'general:scale', pair: 'vs' },
    about: { icon: 'general:rocket' },
    help: { icon: 'general:circle-help' },
    legal: { icon: 'general:shield' },
    // Programmatic pages: coupons, the store directory, sources.
    data: { icon: 'general:sparkles' },
} as const satisfies Record<string, TypeRule>

export type OgCardType = keyof typeof TYPES
export type OgIcon = `brand:${string}` | `general:${GeneralIconName}`

export type OgCardContent = {
    /** The card's id in the registry: its route, with "/" written "__". */
    slug: string
    type: OgCardType
    /** Written for the card: what this page is, no " | Caramel" suffix. */
    headline: string
    /** At most one line: one true hook or datum from the page. */
    support?: string
    /** Overrides the type's icon: another product's mark, or a general icon. */
    icon?: OgIcon
}

/** The icon a card draws: its own, else its type's, else none (home). */
export function ogCardIcon(content: OgCardContent): OgIcon | null {
    if (content.icon) return content.icon
    const type: TypeRule = TYPES[content.type]
    if (type.icon === 'brand') return type.fallback ?? null
    return type.icon
}

type BrandMark = { name: string; color: string; body: string }

function brandMark(name: string): BrandMark {
    if (name in BRAND_ICONS) {
        return BRAND_ICONS[name as keyof typeof BRAND_ICONS]
    }
    const store = Object.values(STORE_MARKS).find(mark => mark.slug === name)
    if (!store) throw new Error(`No official mark is shipped for "${name}"`)
    return {
        name: store.name,
        color: store.color,
        body: `<path d="${store.path}"/>`,
    }
}

function svgDataUri(svg: string): string {
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

// The Caramel mark (public/caramel.svg) with the rounded corners the site
// icons carry: the renderer cannot fetch a file from the site it runs inside.
const LOGO_PATH =
    'M69.29,94.72c-.22,3.23-.19,7.15-.17,10.94.03,5.25.59,10.19.71,11.31.6,5.63,1.45,9.1,2.64,13.3,3.63,12.8,12.45,17.89,24.46,15.19,20.44-4.6,32.65-18.86,39.68-39.07,1.18-3.37,1.96-6.9,3.11-10.28,1.3-3.82,3.42-6.95,7.52-7.56,5.52-.81,9.21,2.85,8.12,8.67-4.8,25.71-15.21,47.8-38.35,59.63-18.62,9.52-37.98,11.07-56.55-.77-10.5-6.7-16.25-17.58-19.17-29.93-5.23-22.08-4.93-44.07,3.16-65.4,5.45-14.37,14.07-26.06,28.05-31.79,13.03-5.34,31.17-4.19,39.48,7.89,4.14,6.02,6.86,12.75,7.24,20.31.23,4.63-2.18,8.37-5.39,9.03-2.94.6-6.11-2.04-7.61-6.44-.74-2.16-1.28-4.41-2.04-6.56-3.06-8.6-9.39-10.88-16.26-5.48-8.45,6.65-12.74,16.45-15.32,26.82-1.37,5.5-2.59,9.61-3.32,20.18Z'
const LOGO_URI = svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 192 192"><rect width="192" height="192" rx="44" fill="${COLORS.accent}"/><path d="${LOGO_PATH}" fill="#fff"/></svg>`,
)

function AppLogo({ size }: { size: number }): ReactElement {
    return (
        <img
            alt=""
            data-og-role="logo"
            src={LOGO_URI}
            width={size}
            height={size}
        />
    )
}

function Tile({
    kind,
    children,
}: {
    kind: 'brand' | 'general' | 'app'
    children: ReactElement
}): ReactElement {
    return (
        <div
            data-og-role="tile"
            data-og-tile={kind}
            style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: OG_CARD.tile,
                height: OG_CARD.tile,
                borderRadius: OG_CARD.tileRadius,
                flexShrink: 0,
                // Another product's logo always sits on white in its own
                // colour, so it reads as that brand.
                backgroundColor:
                    kind === 'brand'
                        ? '#ffffff'
                        : kind === 'general'
                          ? COLORS.accent
                          : 'transparent',
            }}
        >
            {children}
        </div>
    )
}

const ICON_SIZE = Math.round(OG_CARD.tile * 0.6)

function IconTile({ icon }: { icon: OgIcon }): ReactElement {
    const [kind, name] = icon.split(':') as ['brand' | 'general', string]
    const svg =
        kind === 'brand'
            ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${brandMark(name).color}">${brandMark(name).body}</svg>`
            : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${COLORS.onAccent}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${GENERAL_ICONS[
                  name as GeneralIconName
              ].replace(/currentColor/g, COLORS.onAccent)}</svg>`
    return (
        <Tile kind={kind}>
            {}
            <img
                alt=""
                src={svgDataUri(svg)}
                width={ICON_SIZE}
                height={ICON_SIZE}
            />
        </Tile>
    )
}

function Marks({ content }: { content: OgCardContent }): ReactElement | null {
    const icon = ogCardIcon(content)
    if (!icon) return null
    const type: TypeRule = TYPES[content.type]
    if (!icon.startsWith('brand:') || !type.pair) {
        return <IconTile icon={icon} />
    }
    return (
        <div style={{ display: 'flex', alignItems: 'center' }}>
            <Tile kind="app">
                <AppLogo size={OG_CARD.tile} />
            </Tile>
            <div
                data-og-role="joiner"
                style={{
                    display: 'flex',
                    margin: '0 22px',
                    fontSize: OG_CARD.joinerSize,
                    fontWeight: 700,
                    color: COLORS.muted,
                }}
            >
                {type.pair}
            </div>
            <IconTile icon={icon} />
        </div>
    )
}

const TEXT_WIDTH = OG_CARD.width - OG_CARD.paddingX * 2
// Kerning is not in the advance table, so lines are fitted a little short.
const HEADLINE_FIT_WIDTH = TEXT_WIDTH * 0.985
const ELLIPSIS = '…'

function widthOf(text: string, fontSize: number): number {
    let units = 0
    let characters = 0
    for (const character of text) {
        units +=
            POPPINS_EXTRABOLD_ADVANCES[character] ??
            POPPINS_EXTRABOLD_MAX_ADVANCE
        characters += 1
    }
    return (
        (units / 1000 + characters * OG_CARD.headlineLetterSpacing) * fontSize
    )
}

/** Greedy word wrap. Null when a single word is wider than the line. */
function wrap(
    words: readonly string[],
    fontSize: number,
    maxWidth: number,
): string[] | null {
    const lines: string[] = []
    let line = ''
    for (const word of words) {
        if (widthOf(word, fontSize) > maxWidth) return null
        const candidate = line ? `${line} ${word}` : word
        if (line && widthOf(candidate, fontSize) > maxWidth) {
            lines.push(line)
            line = word
        } else {
            line = candidate
        }
    }
    if (line) lines.push(line)
    return lines
}

/** The same number of lines, broken so that they are as even as they can be. */
function balance(
    words: readonly string[],
    fontSize: number,
    lines: string[],
): string[] {
    let narrow = 0
    let wide = HEADLINE_FIT_WIDTH
    let best = lines
    for (let step = 0; step < 12; step += 1) {
        const width = (narrow + wide) / 2
        const attempt = wrap(words, fontSize, width)
        if (attempt && attempt.length <= lines.length) {
            best = attempt
            wide = width
        } else {
            narrow = width
        }
    }
    return best
}

/** Lines of the headline a card of this height has room for at `fontSize`. */
function lineBudget(fontSize: number, hasSupport: boolean): number {
    const support = hasSupport
        ? OG_CARD.textGap + OG_CARD.supportSize * OG_CARD.supportLineHeight
        : 0
    const room = OG_CARD.height - OG_CARD.paddingY * 2 - OG_CARD.tile - support
    return Math.min(
        OG_CARD.headlineMaxLines,
        Math.floor(room / (fontSize * OG_CARD.headlineLineHeight)),
    )
}

/** A headline too long for the floor: cut to the line budget with an ellipsis. */
function clampAtFloor(headline: string, budget: number): string[] {
    const size = OG_LIMITS.headlineFloor
    const lines: string[] = []
    let line = ''
    for (const character of headline.replace(/\s+/g, ' ').trim()) {
        if (line === '' && character === ' ') continue
        if (widthOf(line + character, size) > HEADLINE_FIT_WIDTH) {
            lines.push(line.trimEnd())
            line = character === ' ' ? '' : character
        } else {
            line += character
        }
    }
    if (line) lines.push(line)
    if (lines.length <= budget) return lines
    let last = lines[budget - 1]
    while (last && widthOf(last + ELLIPSIS, size) > HEADLINE_FIT_WIDTH) {
        last = last.slice(0, -1)
    }
    return [...lines.slice(0, budget - 1), `${last.trimEnd()}${ELLIPSIS}`]
}

export type HeadlineLayout = { fontSize: number; lines: string[] }

/**
 * The headline's size and line breaks: the largest step that fits the line
 * budget, with the lines balanced. A headline too long for the smallest step
 * stays at the floor and is cut with an ellipsis.
 */
export function layoutHeadline(
    headline: string,
    hasSupport: boolean,
): HeadlineLayout {
    const words = headline.split(/\s+/).filter(Boolean)
    for (const fontSize of OG_CARD.headlineSizes) {
        const lines = wrap(words, fontSize, HEADLINE_FIT_WIDTH)
        if (lines && lines.length <= lineBudget(fontSize, hasSupport)) {
            return { fontSize, lines: balance(words, fontSize, lines) }
        }
    }
    return {
        fontSize: OG_LIMITS.headlineFloor,
        lines: clampAtFloor(
            headline,
            lineBudget(OG_LIMITS.headlineFloor, hasSupport),
        ),
    }
}

export function OgCard(content: OgCardContent): ReactElement {
    const { headline, support, type } = content
    const layout = layoutHeadline(headline, Boolean(support))
    // The pricing hook is the reason to click, so it is drawn in the accent.
    const isPricing = type === 'pricing'
    return (
        <div
            style={{
                width: OG_CARD.width,
                height: OG_CARD.height,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                backgroundColor: COLORS.background,
                padding: `${OG_CARD.paddingY}px ${OG_CARD.paddingX}px`,
                fontFamily: OG_FONT_FAMILY,
            }}
        >
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    minHeight: OG_CARD.tile,
                }}
            >
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        height: OG_CARD.logoSize,
                    }}
                >
                    <AppLogo size={OG_CARD.logoSize} />
                    <div
                        data-og-role="brand"
                        style={{
                            display: 'flex',
                            marginLeft: 18,
                            fontSize: OG_CARD.brandNameSize,
                            fontWeight: 700,
                            letterSpacing: '-0.01em',
                            color: COLORS.accent,
                        }}
                    >
                        Caramel
                    </div>
                </div>
                <Marks content={content} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
                {layout.lines.map((line, index) => (
                    <div
                        key={index}
                        data-og-role="headline"
                        style={{
                            display: 'flex',
                            fontSize: layout.fontSize,
                            fontWeight: 800,
                            lineHeight: OG_CARD.headlineLineHeight,
                            letterSpacing: `${OG_CARD.headlineLetterSpacing}em`,
                            color: COLORS.foreground,
                            whiteSpace: 'nowrap',
                        }}
                    >
                        {line}
                    </div>
                ))}
                {support ? (
                    <div
                        data-og-role="support"
                        style={{
                            display: 'block',
                            marginTop: OG_CARD.textGap,
                            fontSize: OG_CARD.supportSize,
                            fontWeight: isPricing ? 700 : 500,
                            lineHeight: OG_CARD.supportLineHeight,
                            color: isPricing ? COLORS.accent : COLORS.muted,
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
