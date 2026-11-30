// Link-preview (Open Graph) cards: the repo check.
//
// A shared link's preview is shown about 520px wide. It has to say what THAT
// page is, in type that survives the downscale. This file fails when:
//   1. a public page does not declare its own card (only the home page may
//      use the home card), or
//   2. any card carries text under the floors in src/lib/og/OgCard.tsx.
import {
    OG_CARD,
    OG_HEADLINE_RANGE,
    OgCard,
    headlineFontSize,
    type OgCardContent,
} from '@/lib/og/OgCard'
import {
    COUPONS_OG_CARD_ID,
    HOME_OG_CARD_ID,
    OG_CARDS,
    ogCardImages,
    ogCardUrl,
    storeOgCardContent,
    storeOgCardImages,
} from '@/lib/og/ogCards'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isValidElement, type ReactNode } from 'react'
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

// Store cards are drawn per request, so the floors are checked on the shapes
// a catalog produces: a plain store, a UK store, a long brand, a domain label
// with no spaces, one code, thousands of codes, no codes.
const STORE_CARDS: ReadonlyArray<OgCardContent> = [
    {
        base: 'wrangler.com',
        total: 2,
        facts: { bestPercentOff: 20 },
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
    { base: 'nike.com', total: 0, facts: NO_FACTS, uk: false },
].map(storeOgCardContent)

type DrawnText = { role: string | undefined; fontSize: number; text: string }

/** Every element of a card that draws text, with the size it is drawn at. */
function drawnText(node: ReactNode, inherited?: number): DrawnText[] {
    if (Array.isArray(node)) {
        return node.flatMap(child => drawnText(child as ReactNode, inherited))
    }
    if (!isValidElement(node)) return []
    const props = node.props as {
        style?: { fontSize?: number }
        children?: ReactNode
        'data-og-role'?: string
    }
    const fontSize = props.style?.fontSize ?? inherited
    const ownText = [props.children]
        .flat()
        .filter(child => typeof child === 'string' || typeof child === 'number')
        .join('')
    const own =
        ownText.length > 0
            ? [
                  {
                      role: props['data-og-role'],
                      // Text with no size anywhere above it is a floor breach.
                      fontSize: fontSize ?? 0,
                      text: ownText,
                  },
              ]
            : []
    return [...own, ...drawnText(props.children, fontSize)]
}

function logoHeights(node: ReactNode): number[] {
    if (Array.isArray(node)) {
        return node.flatMap(child => logoHeights(child as ReactNode))
    }
    if (!isValidElement(node)) return []
    const props = node.props as { height?: number; children?: ReactNode }
    const own = node.type === 'svg' ? [Number(props.height)] : []
    return [...own, ...logoHeights(props.children)]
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

describe('link-preview card sizes', () => {
    const cards: ReadonlyArray<readonly [string, OgCardContent]> = [
        ...OG_CARDS.entries(),
        ...STORE_CARDS.map(card => [`store: ${card.headline}`, card] as const),
    ]

    it('the constants themselves respect the brief', () => {
        expect(OG_CARD.width).toBe(1200)
        expect(OG_CARD.height).toBe(630)
        expect(OG_HEADLINE_RANGE.floor).toBeGreaterThanOrEqual(64)
        expect(OG_HEADLINE_RANGE.ceiling).toBeLessThanOrEqual(88)
        expect(OG_CARD.headlineMaxLines).toBeLessThanOrEqual(3)
        expect(OG_CARD.supportFloor).toBeGreaterThanOrEqual(36)
        expect(OG_CARD.textFloor).toBeGreaterThanOrEqual(28)
        expect(OG_CARD.logoCeiling).toBeLessThanOrEqual(56)
    })

    it.each(cards)('%s stays above the floors', (_id, content) => {
        const card = OgCard(content)
        const texts = drawnText(card)

        const headline = texts.filter(text => text.role === 'headline')
        expect(headline.map(text => text.text)).toEqual([content.headline])
        expect(headline[0].fontSize).toBeGreaterThanOrEqual(
            OG_HEADLINE_RANGE.floor,
        )
        expect(headline[0].fontSize).toBeLessThanOrEqual(
            OG_HEADLINE_RANGE.ceiling,
        )

        // At most ONE support line, and it is the content's.
        const support = texts.filter(text => text.role === 'support')
        expect(support.map(text => text.text)).toEqual(
            content.support ? [content.support] : [],
        )
        for (const line of support) {
            expect(line.fontSize).toBeGreaterThanOrEqual(OG_CARD.supportFloor)
        }

        // Nothing else but the app name (in drawing order), and nothing small.
        expect(texts.map(text => text.role)).toEqual([
            'brand',
            'headline',
            ...(content.support ? ['support'] : []),
        ])
        for (const text of texts) {
            expect(
                text.fontSize,
                `"${text.text}" is drawn at ${text.fontSize}px`,
            ).toBeGreaterThanOrEqual(OG_CARD.textFloor)
        }

        const logos = logoHeights(card)
        expect(logos).toHaveLength(1)
        expect(logos[0]).toBeLessThanOrEqual(OG_CARD.logoCeiling)
    })

    it('a short headline is drawn at the ceiling and a long one never under the floor', () => {
        expect(headlineFontSize('Sign in to Caramel')).toBe(
            OG_HEADLINE_RANGE.ceiling,
        )
        expect(headlineFontSize('word '.repeat(80))).toBe(
            OG_HEADLINE_RANGE.floor,
        )
    })

    it('copy written for a card is short enough to fit without an ellipsis', () => {
        // The line clamp is for store names nobody chose.
        for (const [id, content] of OG_CARDS) {
            expect(content.headline.length, id).toBeLessThanOrEqual(72)
            expect(content.support?.length ?? 0, id).toBeLessThanOrEqual(46)
        }
    })
})

describe('link-preview card words', () => {
    it('no card repeats another, and none carries the site suffix', () => {
        const headlines = [...OG_CARDS.values()].map(card => card.headline)
        expect(new Set(headlines).size).toBe(headlines.length)
        for (const headline of headlines) {
            expect(headline).not.toMatch(/\|\s*Caramel|[—–-]\s*Caramel$/)
        }
    })

    it('a store card states only what the page lists', () => {
        expect(
            storeOgCardContent({
                base: 'wrangler.com',
                total: 2,
                facts: { bestPercentOff: 20 },
                uk: false,
            }),
        ).toEqual({
            headline: 'Wrangler Promo Codes & Coupons',
            support: '2 codes, up to 20% off',
        })
        expect(
            storeOgCardContent({
                base: 'boots.co.uk',
                total: 1,
                facts: NO_FACTS,
                uk: true,
            }),
        ).toEqual({
            headline: 'Boots Discount Codes & Vouchers',
            support: '1 code listed',
        })
        // No codes: no number, and no claim that there are any.
        expect(
            storeOgCardContent({
                base: 'nike.com',
                total: 0,
                facts: NO_FACTS,
                uk: false,
            }),
        ).toEqual({ headline: 'Nike Coupons & Promo Codes' })
    })

    it('a card URL is a 1200x630 PNG under /og, versioned by its content', () => {
        const images = ogCardImages('pricing')
        expect(images.openGraph).toHaveLength(1)
        expect(images.openGraph[0]).toMatchObject({ width: 1200, height: 630 })
        expect(images.openGraph[0].url).toMatch(/\/og\/pricing\.png\?v=\w+$/)
        expect(images.openGraph[0].alt).toContain('Is Caramel free?')
        expect(images.twitter[0].url).toBe(images.openGraph[0].url)

        const store = storeOgCardImages({
            base: 'wrangler.com',
            total: 2,
            facts: { bestPercentOff: 20 },
            uk: false,
        })
        expect(store.openGraph[0].url).toMatch(
            /\/og\/coupons\/wrangler\.com\.png\?v=2-20$/,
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
        const usesCard = /\b(ogCardImages|storeOgCardImages)\(/.test(source)
        expect(
            usesCard,
            `${route} shares the home card: give it one in src/lib/og/ogCards.ts ` +
                `and pass ogCardImages(...) to its openGraph and twitter images`,
        ).toBe(true)
        expect(source).toMatch(/images:\s*card\.openGraph/)
        expect(source).toMatch(/images:\s*card\.twitter/)
        expect(source).toContain("card: 'summary_large_image'")
        expect(source).not.toContain('HOME_OG_CARD_ID')

        // A literal id must name a card that exists and is not the home card.
        for (const match of source.matchAll(/ogCardImages\('([^']+)'\)/g)) {
            expect(OG_CARDS.has(match[1]), `${route}: "${match[1]}"`).toBe(true)
            expect(match[1]).not.toBe(HOME_OG_CARD_ID)
        }
    })

    it('no two pages share a literal card id', () => {
        const ids = pages.flatMap(page =>
            [...page.source.matchAll(/ogCardImages\('([^']+)'\)/g)].map(
                match => match[1],
            ),
        )
        expect(new Set(ids).size).toBe(ids.length)
    })

    it('only the root layout uses the home card, and the home page inherits it', () => {
        const layout = fs.readFileSync(path.join(APP_DIR, 'layout.tsx'), 'utf8')
        expect(layout).toContain('ogCardImages(HOME_OG_CARD_ID)')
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
            'http://x/og/coupons/wrangler.com.png?v=2-20',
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
            'http://x/og/coupons/wrangler.com.png?v=5-20',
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
            'http://x/og/coupons/wrangler.com.png?v=2-20',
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
