// Link-preview (Open Graph) cards: the repo check.
//
// A shared link's preview is shown about 520px wide. It has to say what THAT
// page is, in type that survives the downscale. This file fails when:
//   1. a public page does not declare its own card (only the home page may
//      use the home card), or
//   2. any card breaks the spec v2 limits copied into src/lib/og/OgCard.tsx
//      (headline 80-128px on at most 3 lines, one support line at 48px,
//      nothing under 40px, logo 64px or less, an icon tile on every card but
//      home's).
import {
    OG_CARD,
    OG_LIMITS,
    OgCard,
    layoutHeadline,
    ogCardIcon,
    type OgCardContent,
} from '@/lib/og/OgCard'
import {
    COUPONS_OG_CARD_ID,
    HOME_OG_CARD_ID,
    OG_CARDS,
    ogCardMeta,
    ogCardUrl,
    storeOgCardContent,
    storeOgCardMeta,
} from '@/lib/og/ogCards'
import {
    POPPINS_EXTRABOLD_ADVANCES,
    POPPINS_EXTRABOLD_MAX_ADVANCE,
} from '@/lib/og/poppinsExtraBoldAdvances'
import { STORE_MARKS } from '@/lib/og/storeMarks.generated'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { parse } from 'tldts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const listStoreCoupons = vi.hoisted(() => vi.fn())
const captureException = vi.hoisted(() => vi.fn())
vi.mock('@/lib/couponsRepo', () => ({ listStoreCoupons }))
vi.mock('@sentry/nextjs', () => ({ captureException }))

const APP_ROOT = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../..',
)
const APP_DIR = path.join(APP_ROOT, 'src/app')

const NO_FACTS = { bestPercentOff: null }

// Store cards are drawn per request, so the limits are checked on the shapes
// a catalog produces: a store with an official mark, one without, a UK store,
// a long brand, a domain label with no spaces, one code, thousands, none.
const STORE_CARDS: ReadonlyArray<OgCardContent> = [
    { base: 'nike.com', total: 4, facts: { bestPercentOff: 25 }, uk: false },
    {
        base: 'wrangler.com',
        total: 2,
        facts: { bestPercentOff: 40 },
        uk: false,
    },
    {
        base: 'boots.co.uk',
        total: 14,
        facts: { bestPercentOff: 12.5 },
        uk: true,
    },
    { base: 'baxterofcalifornia.com', total: 1, facts: NO_FACTS, uk: false },
    {
        base: 'the-longest-store-name-anyone-registered-online.com',
        total: 1234,
        facts: { bestPercentOff: 75 },
        uk: false,
    },
    {
        base: 'supercalifragilisticexpialidociousshop.com',
        total: 3,
        facts: NO_FACTS,
        uk: false,
    },
    { base: 'target.com', total: 0, facts: NO_FACTS, uk: false },
].map(storeOgCardContent)

type Drawn = {
    role: string | undefined
    tile: string | undefined
    fontSize: number
    height: number
    text: string
}

type DrawnProps = {
    style?: { fontSize?: number; height?: number }
    children?: ReactNode
    height?: number
    'data-og-role'?: string
    'data-og-tile'?: string
}

/**
 * Every element of a card that carries a role or draws text, with the size it
 * is drawn at. Function components (the tiles, the logo) are called, so the
 * walk sees what the renderer will.
 */
function drawn(node: ReactNode, inherited?: number): Drawn[] {
    if (Array.isArray(node)) {
        return node.flatMap(child => drawn(child as ReactNode, inherited))
    }
    if (!isValidElement(node)) return []
    if (typeof node.type === 'function') {
        const render = node.type as (props: unknown) => ReactElement | null
        return drawn(render(node.props), inherited)
    }
    const props = node.props as DrawnProps
    const fontSize = props.style?.fontSize ?? inherited
    const text = [props.children]
        .flat()
        .filter(child => typeof child === 'string' || typeof child === 'number')
        .join('')
    const role = props['data-og-role']
    const own =
        text.length > 0 || role
            ? [
                  {
                      role,
                      tile: props['data-og-tile'],
                      // Text with no size anywhere above it is a breach.
                      fontSize: fontSize ?? 0,
                      height: Number(props.height ?? props.style?.height ?? 0),
                      text,
                  },
              ]
            : []
    return [...own, ...drawn(props.children, fontSize)]
}

function estimatedWidth(text: string, fontSize: number): number {
    let units = 0
    for (const character of text) {
        units +=
            (POPPINS_EXTRABOLD_ADVANCES[character] ??
                POPPINS_EXTRABOLD_MAX_ADVANCE) +
            OG_CARD.headlineLetterSpacing * 1000
    }
    return (units / 1000) * fontSize
}

function findPages(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) return findPages(full)
        return entry.name === 'page.tsx' ? [full] : []
    })
}

function appRelative(file: string): string {
    return path.relative(APP_DIR, file).split(path.sep).join('/')
}

// Pages behind a sign-in or a one-time link: never shared, and each one says
// `index: false` itself (asserted below), so none of them needs a card.
const PRIVATE_PAGES: ReadonlySet<string> = new Set([
    '(auth)/forgot-password/page.tsx',
    '(auth)/oauth/consent/page.tsx',
    '(auth)/reset-password/page.tsx',
    'profile/page.tsx',
    'welcome/page.tsx',
])
// The home page inherits the root layout's card: the home card.
const HOME_PAGE = 'page.tsx'

// The registry's pricing rule (og-cards scripts/rules.mjs PRICING_HOOKS): a
// pricing card leads with the one fact that removes the reason not to click.
const PRICING_HOOK = /free forever|free plan|free trial|no credit card|^from /i

describe('link-preview card sizes', () => {
    const cards: ReadonlyArray<readonly [string, OgCardContent]> = [
        ...OG_CARDS.entries(),
        ...STORE_CARDS.map(card => [`store: ${card.headline}`, card] as const),
    ]

    it('the constants are spec v2 and inside its limits', () => {
        expect(OG_CARD.width).toBe(1200)
        expect(OG_CARD.height).toBe(630)
        expect(OG_CARD.headlineSizes).toEqual([128, 120, 112, 104, 96, 88, 80])
        expect(Math.min(...OG_CARD.headlineSizes)).toBe(OG_LIMITS.headlineFloor)
        expect(OG_LIMITS.headlineFloor).toBeGreaterThanOrEqual(80)
        expect(OG_CARD.headlineMaxLines).toBeLessThanOrEqual(3)
        expect(OG_CARD.supportSize).toBe(48)
        expect(OG_LIMITS.supportMin).toBeGreaterThanOrEqual(44)
        expect(OG_LIMITS.textMin).toBeGreaterThanOrEqual(40)
        expect(OG_CARD.brandNameSize).toBeGreaterThanOrEqual(OG_LIMITS.textMin)
        expect(OG_CARD.joinerSize).toBeGreaterThanOrEqual(OG_LIMITS.textMin)
        expect(OG_CARD.logoSize).toBe(60)
        expect(OG_LIMITS.logoMaxHeight).toBeLessThanOrEqual(64)
        expect(OG_CARD.tile).toBe(148)
        expect(OG_LIMITS.tileMin).toBeGreaterThanOrEqual(132)
    })

    it('the headline is measured with the font it is drawn in', () => {
        expect(POPPINS_EXTRABOLD_ADVANCES.W).toBe(1076)
        expect(POPPINS_EXTRABOLD_ADVANCES[' ']).toBe(191)
        expect(POPPINS_EXTRABOLD_ADVANCES.i).toBeLessThan(
            POPPINS_EXTRABOLD_ADVANCES.m,
        )
        expect(POPPINS_EXTRABOLD_MAX_ADVANCE).toBeGreaterThanOrEqual(
            Math.max(...Object.values(POPPINS_EXTRABOLD_ADVANCES)),
        )
    })

    it.each(cards)('%s stays inside the limits', (_id, content) => {
        const elements = drawn(OgCard(content))
        const textWidth = OG_CARD.width - OG_CARD.paddingX * 2

        // The headline: 1 to 3 lines, one size, 80-128px, each line inside
        // the card.
        const headline = elements.filter(el => el.role === 'headline')
        expect(headline.length).toBeGreaterThanOrEqual(1)
        expect(headline.length).toBeLessThanOrEqual(OG_CARD.headlineMaxLines)
        expect(new Set(headline.map(line => line.fontSize)).size).toBe(1)
        const size = headline[0].fontSize
        expect(OG_CARD.headlineSizes).toContain(size)
        expect(size).toBeGreaterThanOrEqual(OG_LIMITS.headlineFloor)
        for (const line of headline) {
            expect(
                estimatedWidth(line.text, size),
                `"${line.text}" at ${size}px`,
            ).toBeLessThanOrEqual(textWidth)
        }

        // At most ONE support line, and it is the content's.
        const support = elements.filter(el => el.role === 'support')
        expect(support.map(line => line.text)).toEqual(
            content.support ? [content.support] : [],
        )
        for (const line of support) {
            expect(line.fontSize).toBeGreaterThanOrEqual(OG_LIMITS.supportMin)
        }

        // Headline and support fit under the top band.
        const textHeight =
            headline.length * size * OG_CARD.headlineLineHeight +
            (content.support
                ? OG_CARD.textGap +
                  OG_CARD.supportSize * OG_CARD.supportLineHeight
                : 0)
        expect(textHeight).toBeLessThanOrEqual(
            OG_CARD.height - OG_CARD.paddingY * 2 - OG_CARD.tile,
        )

        // No other text but the app name and the joiner, and nothing small.
        const texts = elements.filter(el => el.text.length > 0)
        for (const text of texts) {
            expect(['brand', 'headline', 'support', 'joiner']).toContain(
                text.role,
            )
            expect(
                text.fontSize,
                `"${text.text}" is drawn at ${text.fontSize}px`,
            ).toBeGreaterThanOrEqual(OG_LIMITS.textMin)
        }

        // The brand label's logo, and the icon tile(s).
        const labelLogo = elements.filter(el => el.role === 'logo')[0]
        expect(labelLogo.height).toBeLessThanOrEqual(OG_LIMITS.logoMaxHeight)
        const tiles = elements.filter(el => el.role === 'tile')
        const icon = ogCardIcon(content)
        if (content.type === 'home') {
            expect(icon).toBeNull()
            expect(tiles).toEqual([])
            return
        }
        expect(icon, 'every card but home has an icon').not.toBeNull()
        expect(OG_CARD.tile).toBeGreaterThanOrEqual(OG_LIMITS.tileMin)
        const paired =
            icon?.startsWith('brand:') &&
            ['agent-setup', 'integration', 'compare'].includes(content.type)
        expect(tiles.map(tile => tile.tile)).toEqual(
            paired ? ['app', 'brand'] : [icon?.split(':')[0]],
        )
        expect(elements.filter(el => el.role === 'joiner')).toHaveLength(
            paired ? 1 : 0,
        )
    })

    it('a short headline is drawn at the top size and a long one at the floor, cut', () => {
        expect(layoutHeadline('Caramel FAQ', true)).toEqual({
            fontSize: 128,
            lines: ['Caramel FAQ'],
        })
        const long = layoutHeadline('word '.repeat(80), true)
        expect(long.fontSize).toBe(OG_LIMITS.headlineFloor)
        expect(long.lines).toHaveLength(OG_CARD.headlineMaxLines)
        expect(long.lines[long.lines.length - 1]).toMatch(/…$/)
    })

    it('headline lines are balanced: the widest line is as narrow as it can be', () => {
        // Greedy wrapping would leave "Stores starting with" over a lone "A".
        expect(layoutHeadline('Stores starting with A', true).lines).toEqual([
            'Stores',
            'starting with A',
        ])
    })
})

describe('link-preview card words', () => {
    const cards = [...OG_CARDS.values()]

    it('copy written for a card follows the copy rules', () => {
        for (const card of cards) {
            expect(card.headline.length, card.slug).toBeLessThanOrEqual(56)
            expect(card.headline, card.slug).not.toMatch(/[.|]\s*$| [|—–-] /)
            expect(card.support?.length ?? 0, card.slug).toBeLessThanOrEqual(40)
            expect(card.support ?? '', card.slug).not.toMatch(/[·|•]|\.$/)
            expect(card.support?.toLowerCase(), card.slug).not.toBe(
                card.headline.toLowerCase(),
            )
            // At the floor the copy is too long: shorten it.
            expect(
                layoutHeadline(card.headline, Boolean(card.support)).fontSize,
                card.slug,
            ).toBeGreaterThan(OG_LIMITS.headlineFloor)
        }
    })

    it('no two cards share a headline', () => {
        const headlines = cards.map(card => card.headline)
        expect(new Set(headlines).size).toBe(headlines.length)
    })

    it('the pricing card leads with the one hook, and home repeats it', () => {
        const pricing = OG_CARDS.get('pricing')
        expect(pricing?.support).toMatch(PRICING_HOOK)
        expect(OG_CARDS.get(HOME_OG_CARD_ID)?.support).toBe(pricing?.support)
    })

    it('a page about another product shows the mark of that product', () => {
        expect(
            Object.fromEntries(
                cards
                    .filter(card => card.icon?.startsWith('brand:'))
                    .map(card => [card.slug, card.icon]),
            ),
        ).toEqual({
            apps: 'brand:googlechrome',
            'compare__coupon-extensions': 'brand:honey',
            'honey-extension': 'brand:honey',
            'agent-setup__claude-code': 'brand:claude',
            'agent-setup__codex': 'brand:codex',
            'agent-setup__cursor': 'brand:cursor',
            'agent-setup__opencode': 'brand:opencode',
            'agent-setup__github-copilot': 'brand:githubcopilot',
        })
    })

    it('a store card states only what the page lists', () => {
        expect(
            storeOgCardContent({
                base: 'wrangler.com',
                total: 2,
                facts: { bestPercentOff: 40 },
                uk: false,
            }),
        ).toEqual({
            slug: 'coupons__wrangler.com',
            type: 'data',
            headline: 'Wrangler promo codes',
            support: '2 codes, up to 40% off',
        })
        expect(
            storeOgCardContent({
                base: 'boots.co.uk',
                total: 1,
                facts: NO_FACTS,
                uk: true,
            }),
        ).toMatchObject({
            headline: 'Boots discount codes',
            support: '1 code listed',
        })
        // No codes: no number, and no claim that there are any.
        const empty = storeOgCardContent({
            base: 'wrangler.com',
            total: 0,
            facts: NO_FACTS,
            uk: false,
        })
        expect(empty.headline).toBe('Wrangler coupons')
        expect(empty.support).toBeUndefined()
    })

    it('a store shows an official mark only when one is shipped for its own domain', () => {
        const nike = storeOgCardContent({
            base: 'nike.com',
            total: 4,
            facts: { bestPercentOff: 25 },
            uk: false,
        })
        expect(nike.icon).toBe('brand:nike')
        const wrangler = storeOgCardContent({
            base: 'wrangler.com',
            total: 2,
            facts: NO_FACTS,
            uk: false,
        })
        expect(wrangler.icon).toBeUndefined()
        expect(ogCardIcon(wrangler)).toBe('general:sparkles')

        // The rule of the generator, re-checked on what it wrote: the slug of
        // a mark is the label of the store domain, never a look-alike name.
        const marks = Object.entries(STORE_MARKS)
        expect(marks.length).toBeGreaterThan(50)
        for (const [domain, mark] of marks) {
            expect(parse(domain).domainWithoutSuffix, domain).toBe(mark.slug)
            expect(mark.color, domain).toMatch(/^#[0-9A-F]{6}$/i)
            expect(mark.path.length, domain).toBeGreaterThan(20)
        }
    })

    it('page metadata carries the picture, the alt text and the card tag', () => {
        const meta = ogCardMeta('pricing')
        expect(meta.openGraph).toHaveLength(1)
        expect(meta.openGraph[0]).toMatchObject({ width: 1200, height: 630 })
        expect(meta.openGraph[0].url).toMatch(/\/og\/pricing\.png\?v=\w+$/)
        expect(meta.openGraph[0].alt).toBe(
            'Is Caramel free? Yes. Free forever, no paid tier',
        )
        expect(meta.twitter[0]).toEqual({
            url: meta.openGraph[0].url,
            alt: meta.openGraph[0].alt,
        })
        expect(meta.other).toEqual({
            'devino:og-card': 'v2;caramel;pricing;pricing;general:tag',
        })
        expect(ogCardMeta(HOME_OG_CARD_ID).other['devino:og-card']).toBe(
            'v2;caramel;home;home;none',
        )
        expect(ogCardMeta('agent-setup__cursor').other['devino:og-card']).toBe(
            'v2;caramel;agent-setup__cursor;agent-setup;brand:cursor',
        )
        expect(ogCardMeta('agent-setup').other['devino:og-card']).toBe(
            'v2;caramel;agent-setup;agent-setup;general:plug',
        )

        const store = storeOgCardMeta({
            base: 'nike.com',
            total: 4,
            facts: { bestPercentOff: 25 },
            uk: false,
        })
        expect(store.openGraph[0].url).toMatch(
            /\/og\/coupons\/nike\.com\.png\?v=v2-4-25$/,
        )
        expect(store.openGraph[0].alt).toBe(
            'Nike promo codes. 4 codes, up to 25% off',
        )
        expect(store.other['devino:og-card']).toBe(
            'v2;caramel;coupons__nike.com;data;brand:nike',
        )
    })
})

describe('every public page has its own link-preview card', () => {
    const pages = findPages(APP_DIR).map(file => ({
        route: appRelative(file),
        source: fs.readFileSync(file, 'utf8'),
    }))

    it('finds the pages', () => {
        expect(pages.length).toBeGreaterThan(20)
        expect(pages.map(page => page.route)).toContain(HOME_PAGE)
        for (const route of PRIVATE_PAGES) {
            expect(pages.map(page => page.route)).toContain(route)
        }
    })

    it.each(pages.filter(page => PRIVATE_PAGES.has(page.route)))(
        '$route is private, and says noindex',
        ({ source }) => {
            expect(source).toMatch(/index:\s*false/)
        },
    )

    it.each(
        pages.filter(
            page => !PRIVATE_PAGES.has(page.route) && page.route !== HOME_PAGE,
        ),
    )('$route declares its own card', ({ route, source }) => {
        const usesCard = /\b(ogCardMeta|storeOgCardMeta)\(/.test(source)
        expect(
            usesCard,
            `${route} shares the home card: give it one in src/lib/og/ogCards.ts ` +
                `and pass ogCardMeta(...) to its openGraph and twitter images`,
        ).toBe(true)
        expect(source).toMatch(/images:\s*card\.openGraph/)
        expect(source).toMatch(/images:\s*card\.twitter/)
        expect(source).toContain("card: 'summary_large_image'")
        expect(source).not.toContain('HOME_OG_CARD_ID')

        // A literal id must name a card that exists and is not the home card.
        for (const match of source.matchAll(/ogCardMeta\('([^']+)'\)/g)) {
            expect(OG_CARDS.has(match[1]), `${route}: "${match[1]}"`).toBe(true)
            expect(match[1]).not.toBe(HOME_OG_CARD_ID)
        }
    })

    // Next replaces the root layout's `openGraph` whole, so a page that
    // declares its own loses og:site_name unless it repeats it.
    it('a page that declares openGraph names the site in it', () => {
        const nameless = pages
            .filter(page => page.source.includes('openGraph: {'))
            .filter(
                page => !/siteName: (?:'Caramel'|APP_NAME)/.test(page.source),
            )
            .map(page => page.route)
        expect(nameless).toEqual([])
    })

    it('no two pages share a literal card id', () => {
        const ids = pages.flatMap(page =>
            [...page.source.matchAll(/ogCardMeta\('([^']+)'\)/g)].map(
                match => match[1],
            ),
        )
        expect(new Set(ids).size).toBe(ids.length)
    })

    it('only the root layout uses the home card, and the home page inherits it', () => {
        const layout = fs.readFileSync(path.join(APP_DIR, 'layout.tsx'), 'utf8')
        expect(layout).toContain('ogCardMeta(HOME_OG_CARD_ID)')
        const home = pages.find(page => page.route === HOME_PAGE)
        expect(home?.source).not.toMatch(/openGraph|twitter/)
    })

    it('the old one-size banner is gone from the app', () => {
        const offenders = [
            ...findPages(APP_DIR),
            path.join(APP_DIR, 'layout.tsx'),
        ].filter(file =>
            fs.readFileSync(file, 'utf8').includes('caramel_banner'),
        )
        expect(offenders).toEqual([])
    })
})

function pngSize(png: ArrayBuffer): { width: number; height: number } {
    const view = new DataView(png)
    // 8-byte signature, then the IHDR chunk: length, "IHDR", width, height.
    expect(view.getUint32(0)).toBe(0x89504e47)
    return { width: view.getUint32(16), height: view.getUint32(20) }
}

async function storeCard(url: string, store: string): Promise<Response> {
    const route = await import('@/app/og/coupons/[store]/route')
    return route.GET(new Request(url), {
        params: Promise.resolve({ store }),
    })
}

describe('card routes', () => {
    beforeEach(() => {
        listStoreCoupons.mockReset()
        captureException.mockReset()
    })

    it('/og/<card>.png draws a 1200x630 PNG for a build-time card', async () => {
        const route = await import('@/app/og/[card]/route')
        expect(route.generateStaticParams()).toHaveLength(OG_CARDS.size)
        expect(route.generateStaticParams()).toContainEqual({
            card: 'pricing.png',
        })
        const response = await route.GET(
            new Request('http://x/og/pricing.png'),
            { params: Promise.resolve({ card: 'pricing.png' }) },
        )
        expect(response.headers.get('Content-Type')).toBe('image/png')
        expect(response.headers.get('Cache-Control')).toContain('immutable')
        expect(pngSize(await response.arrayBuffer())).toEqual({
            width: 1200,
            height: 630,
        })
    })

    it('/og/coupons/<store>.png draws the store card from the catalog read', async () => {
        listStoreCoupons.mockResolvedValue({
            total: 2,
            facts: { bestPercentOff: 20 },
        })
        const matching = await storeCard(
            'http://x/og/coupons/wrangler.com.png?v=v2-2-20',
            'wrangler.com.png',
        )
        expect(listStoreCoupons).toHaveBeenCalledWith('wrangler.com', 1)
        expect(matching.status).toBe(200)
        expect(matching.headers.get('Cache-Control')).toContain('immutable')
        expect(pngSize(await matching.arrayBuffer())).toEqual({
            width: 1200,
            height: 630,
        })

        // The count moved since the page was rendered: the picture is right
        // for now, so it is kept only briefly.
        const stale = await storeCard(
            'http://x/og/coupons/wrangler.com.png?v=v2-5-20',
            'wrangler.com.png',
        )
        expect(stale.status).toBe(200)
        expect(stale.headers.get('Cache-Control')).toBe('public, max-age=300')
    })

    it('falls back to the coupons section card, never an error', async () => {
        const notAStore = await storeCard(
            'http://x/og/coupons/co.uk.png',
            'co.uk.png',
        )
        expect(notAStore.status).toBe(302)
        expect(notAStore.headers.get('Location')).toBe(
            ogCardUrl(COUPONS_OG_CARD_ID),
        )
        expect(listStoreCoupons).not.toHaveBeenCalled()

        const failure = new Error('catalog unreachable')
        listStoreCoupons.mockRejectedValue(failure)
        const failed = await storeCard(
            'http://x/og/coupons/wrangler.com.png?v=v2-2-20',
            'wrangler.com.png',
        )
        expect(failed.status).toBe(302)
        expect(failed.headers.get('Location')).toBe(
            ogCardUrl(COUPONS_OG_CARD_ID),
        )
        expect(failed.headers.get('Cache-Control')).toBe('public, max-age=300')
        // Soft for the crawler, loud for us.
        expect(captureException).toHaveBeenCalledWith(
            failure,
            expect.objectContaining({ tags: { area: 'ogCard.store' } }),
        )
    })
})
