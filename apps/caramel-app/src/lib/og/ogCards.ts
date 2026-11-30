// Which link-preview card each public page shares, and the URL it is served
// from. The card itself is drawn by ONE component (OgCard.tsx).
//
// Every page's metadata takes its og:image / twitter:image from ogCardImages()
// or storeOgCardImages(); tests/unit/og-cards.test.tsx fails when a page does
// not, when a page other than the home page uses the home card, and when a
// card's text falls under the size floors in OgCard.tsx.
//
// WHAT A CARD MAY SAY: the page's own headline, rewritten for the card (no
// " | Caramel" suffix), and at most one support line. Any number on a card is
// one the page itself shows.
import { STORE_LISTINGS } from '@/app/(marketing)/apps/storeListings'
import {
    AGENT_GUIDES,
    APP_NAME,
    type AgentId,
} from '@/lib/agentSetup/agentSetup.config'
import type { StoreCouponFacts } from '@/lib/couponsRepo'
import { BASE_URL } from '@/lib/env.client'
import { faqItems } from '@/lib/faqItems'
import {
    COMPARISON_CHECKED_ON,
    formatComparisonDate,
} from '@/lib/seo/extensionComparison'
import {
    DIRECTORY_LETTERS,
    directoryLetterLabel,
    type DirectoryLetter,
} from '@/lib/seo/storeDirectory'
import { storeHeadline } from '@/lib/seo/storeMetadata'
import { OG_CARD, type OgCardContent } from './OgCard'

const origin = BASE_URL.replace(/\/+$/, '')

export const HOME_OG_CARD_ID = 'home'
/** The coupons section card: also what a store card falls back to. */
export const COUPONS_OG_CARD_ID = 'coupons'

/** Where the cards are served: /og/<id>.png and /og/coupons/<store>.png. */
const OG_CARD_PATH = '/og'

function joinWithAmpersand(items: readonly string[]): string {
    if (items.length < 2) return items.join('')
    return `${items.slice(0, -1).join(', ')} & ${items[items.length - 1]}`
}

// "Microsoft Edge" is "Edge" beside the other three browser names.
const browsers = joinWithAmpersand(
    STORE_LISTINGS.map(listing =>
        listing.browserLabel.replace(/^Microsoft /, ''),
    ),
)
const comparisonYear = COMPARISON_CHECKED_ON.getUTCFullYear()

const PAGE_CARDS = {
    [HOME_OG_CARD_ID]: {
        headline: 'Free coupon extension & trusted Honey alternative',
        support: `For ${browsers}`,
    },
    pricing: {
        headline: 'Is Caramel free? Yes, free forever',
        support: 'Open source. No premium tier, no credit card.',
    },
    [COUPONS_OG_CARD_ID]: {
        headline: 'Coupon codes & promo codes for top stores',
        support: 'Copy a code or apply it at checkout',
    },
    'coupons-stores': {
        headline: 'All stores with coupon codes, A to Z',
        support: 'Pick a letter to browse the stores',
    },
    'supported-stores': {
        headline: '4,000+ supported stores',
        support: 'Where Caramel applies codes at checkout',
    },
    apps: {
        headline: 'Download the Caramel extension',
        support: `For ${browsers}`,
    },
    faq: {
        headline: 'Caramel FAQ: your questions answered',
        support: `${faqItems.length} answers about the free coupon extension`,
    },
    docs: {
        headline: 'Caramel docs: install, privacy, support and agent setup',
    },
    'compare-coupon-extensions': {
        headline: `Best coupon extensions ${comparisonYear}: Honey vs SimplyCodes`,
        support: `Checked ${formatComparisonDate(COMPARISON_CHECKED_ON)}`,
    },
    'honey-extension': {
        headline: `Honey extension in ${comparisonYear}: what changed and the controversy`,
        support: 'Every claim sourced',
    },
    'agent-setup': {
        headline: `Set up ${APP_NAME} for your AI coding agent`,
        support: 'Paste one sentence. No API key needed.',
    },
    sources: {
        headline: 'Where Caramel coupon codes come from',
        support: 'Code count and success rate of each source',
    },
    support: {
        headline: 'Get help with Caramel',
        support: 'Report a problem or request a feature',
    },
    privacy: {
        headline: 'Caramel privacy policy',
        support: 'How Caramel handles your data',
    },
    terms: {
        headline: 'Caramel terms of service',
        support: 'The coupon extension, the site and the apps',
    },
    login: {
        headline: 'Sign in to Caramel',
        support: 'Sync saved coupons across browsers',
    },
    signup: {
        headline: 'Create a free Caramel account',
        support: 'Open source, no ads',
    },
    verify: {
        headline: 'Verify your email for Caramel',
    },
} satisfies Record<string, OgCardContent>

export type PageOgCardId = keyof typeof PAGE_CARDS
export type OgCardId =
    | PageOgCardId
    | `agent-setup-${AgentId}`
    | `coupons-stores-${DirectoryLetter}`

export function agentGuideOgCardId(agent: AgentId): OgCardId {
    return `agent-setup-${agent}`
}

export function directoryLetterOgCardId(letter: DirectoryLetter): OgCardId {
    return `coupons-stores-${letter}`
}

/** Every card whose content is fixed at build time, by id. */
export const OG_CARDS: ReadonlyMap<string, OgCardContent> = new Map<
    string,
    OgCardContent
>([
    ...Object.entries(PAGE_CARDS),
    ...AGENT_GUIDES.map(
        guide =>
            [
                agentGuideOgCardId(guide.id),
                {
                    headline: `Set up ${APP_NAME} in ${guide.name}`,
                    support: 'Look up coupon codes before you buy',
                },
            ] as const,
    ),
    ...DIRECTORY_LETTERS.map(
        letter =>
            [
                directoryLetterOgCardId(letter),
                {
                    headline: `Stores starting with ${directoryLetterLabel(letter)}`,
                    support: 'Live coupon codes at each store',
                },
            ] as const,
    ),
])

// FNV-1a. Not a secret: it only changes a card's URL when its words change, so
// a platform that cached the old picture fetches the new one.
function contentVersion(content: OgCardContent): string {
    let hash = 0x811c9dc5
    for (const character of `2|${content.headline}|${content.support ?? ''}`) {
        hash ^= character.codePointAt(0) ?? 0
        hash = Math.imul(hash, 0x01000193)
    }
    return (hash >>> 0).toString(36)
}

function cardAlt(content: OgCardContent): string {
    return content.support
        ? `${content.headline}. ${content.support}`
        : content.headline
}

export type OgCardImages = {
    /** For `openGraph.images`. */
    openGraph: Array<{
        url: string
        width: number
        height: number
        alt: string
    }>
    /** For `twitter.images`. */
    twitter: Array<{ url: string; alt: string }>
}

function imagesFor(url: string, alt: string): OgCardImages {
    return {
        openGraph: [{ url, width: OG_CARD.width, height: OG_CARD.height, alt }],
        twitter: [{ url, alt }],
    }
}

function requireCard(id: string): OgCardContent {
    const content = OG_CARDS.get(id)
    if (!content) throw new Error(`No link-preview card is defined for "${id}"`)
    return content
}

/** The absolute URL a build-time card is served from. */
export function ogCardUrl(id: OgCardId): string {
    const version = contentVersion(requireCard(id))
    return `${origin}${OG_CARD_PATH}/${id}.png?v=${version}`
}

/** The og:image / twitter:image of a page whose card is fixed at build time. */
export function ogCardImages(id: OgCardId): OgCardImages {
    return imagesFor(ogCardUrl(id), cardAlt(requireCard(id)))
}

export type StoreOgCardInput = {
    /** Registrable store domain (resolveStoreDomain). */
    base: string
    /** Active (visible) codes: the count the page lists. */
    total: number
    facts: Pick<StoreCouponFacts, 'bestPercentOff'>
    uk: boolean
}

/** "20" for 20, "12.5" for 12.5: the form the store page's FAQ prints. */
function bestPercentOffLabel(input: StoreOgCardInput): string | null {
    const best = input.facts.bestPercentOff
    return best === null ? null : String(Number(best.toFixed(1)))
}

/**
 * A /coupons/<store> card: the store's name and what the page lists, from the
 * same catalog read as the page. A store with no codes gets no number at all.
 */
export function storeOgCardContent(input: StoreOgCardInput): OgCardContent {
    const headline = storeHeadline(input)
    if (input.total <= 0) return { headline }
    const count = input.total.toLocaleString('en-US')
    const codes = input.total === 1 ? 'code' : 'codes'
    const best = bestPercentOffLabel(input)
    return {
        headline,
        support: best
            ? `${count} ${codes}, up to ${best}% off`
            : `${count} ${codes} listed`,
    }
}

/**
 * The data a store card was drawn from, as its URL's `v`. The route compares
 * it with the catalog: a match is a picture that can be cached for good.
 */
export function storeOgCardVersion(input: StoreOgCardInput): string {
    return `${input.total}-${bestPercentOffLabel(input) ?? 'none'}`
}

/** The og:image / twitter:image of a /coupons/<store> page. */
export function storeOgCardImages(input: StoreOgCardInput): OgCardImages {
    const path = `${OG_CARD_PATH}/coupons/${encodeURIComponent(input.base)}.png`
    return imagesFor(
        `${origin}${path}?v=${storeOgCardVersion(input)}`,
        cardAlt(storeOgCardContent(input)),
    )
}
