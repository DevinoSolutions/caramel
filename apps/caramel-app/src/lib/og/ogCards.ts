// Which link-preview card each public page shares, and the URL it is served
// from. The card itself is drawn by ONE component (OgCard.tsx).
//
// Every page's metadata takes its og:image, twitter:image and card tag from
// ogCardMeta() or storeOgCardMeta(); tests/unit/og-cards.test.tsx fails when a
// page does not, when a page other than the home page uses the home card, and
// when a card breaks the limits in OgCard.tsx.
//
// The same list is registered in the shared card registry
// (github.com/DevinoSolutions/og-cards, apps/caramel/cards.json), whose
// `check.mjs --live caramel` compares each page's tag and alt text with it.
// Change a card's words here and there together.
//
// WHAT A CARD MAY SAY: the page's own subject as a headline (under 30
// characters draws largest) and at most one support line of 40 characters:
// one true hook or datum, never a label and never the headline again. Any
// number on a card is one the page itself shows.
import {
    AGENT_GUIDES,
    APP_NAME,
    type AgentId,
} from '@/lib/agentSetup/agentSetup.config'
import type { StoreCouponFacts } from '@/lib/couponsRepo'
import { BASE_URL } from '@/lib/env.client'
import {
    COMPARED_EXTENSIONS,
    COMPARISON_CHECKED_ON,
} from '@/lib/seo/extensionComparison'
import {
    DIRECTORY_LETTERS,
    directoryLetterLabel,
    type DirectoryLetter,
} from '@/lib/seo/storeDirectory'
import { storeDisplayName } from '@/lib/seo/storeMetadata'
import {
    OG_CARD,
    OG_SPEC_VERSION,
    ogCardIcon,
    type OgCardContent,
    type OgIcon,
} from './OgCard'
import type { BrandIconName } from './ogIcons'
import { STORE_MARKS } from './storeMarks.generated'

const origin = BASE_URL.replace(/\/+$/, '')

/** This app's id in the card registry. */
const OG_APP_ID = 'caramel'

export const HOME_OG_CARD_ID = 'home'
/** The coupons section card: also what a store card falls back to. */
export const COUPONS_OG_CARD_ID = 'coupons'

/** Where the cards are served: /og/<slug>.png and /og/coupons/<store>.png. */
const OG_CARD_PATH = '/og'

// Caramel has no plans at all: it is free, with nothing to upgrade to
// (src/lib/marketing/pricingContent.ts: "completely free and always will be",
// "$0 Forever"; the pricing page: "no premium tier"). So the hook says that,
// not the registry's "Free forever plan available", which implies paid plans.
const FREE_HOOK = 'Free forever, no paid tier'

const comparisonYear = COMPARISON_CHECKED_ON.getUTCFullYear()
const NAMED_IN_COMPARISON = new Set(['Caramel', 'Honey', 'Rakuten'])
const otherComparedExtensions = COMPARED_EXTENSIONS.filter(
    extension => !NAMED_IN_COMPARISON.has(extension.name),
).length

const AGENT_MARKS: Record<AgentId, BrandIconName> = {
    'claude-code': 'claude',
    codex: 'codex',
    cursor: 'cursor',
    opencode: 'opencode',
    'github-copilot': 'githubcopilot',
}

const DIRECTORY_SUPPORT = "With each store's live code count"

const PAGE_CARDS = {
    [HOME_OG_CARD_ID]: {
        type: 'home',
        headline: 'The trusted Honey alternative',
        support: FREE_HOOK,
    },
    pricing: {
        type: 'pricing',
        headline: 'Is Caramel free? Yes',
        support: FREE_HOOK,
    },
    [COUPONS_OG_CARD_ID]: {
        type: 'data',
        headline: 'Coupon codes for 4,000+ stores',
        support: 'Copy a code or apply it at checkout',
    },
    coupons__stores: {
        type: 'data',
        headline: 'Coupon stores, A to Z',
        support: 'Every store with live codes',
    },
    'supported-stores': {
        type: 'data',
        headline: '3,000+ supported stores',
        support: 'Codes applied for you at checkout',
    },
    // The page is the four browser listings; Chrome's is the first a shopper
    // looks for, so its mark stands for them.
    apps: {
        type: 'integration',
        headline: 'Get the Caramel extension',
        support: 'Chrome, Firefox, Edge and Safari',
        icon: 'brand:googlechrome',
    },
    faq: {
        type: 'help',
        headline: 'Caramel FAQ',
        support: 'How codes are found and applied',
    },
    docs: {
        type: 'docs',
        headline: 'Caramel docs',
        support: 'Install, privacy and agent setup',
    },
    'compare__coupon-extensions': {
        type: 'compare',
        headline: `Best coupon extensions ${comparisonYear}`,
        support: `Honey, Rakuten and ${otherComparedExtensions} more, compared`,
        icon: 'brand:honey',
    },
    'honey-extension': {
        type: 'compare',
        headline: `Honey extension in ${comparisonYear}`,
        support: 'What changed, every claim sourced',
        icon: 'brand:honey',
    },
    'firefox-coupon-extension': {
        type: 'compare',
        headline: 'Coupon extension for Firefox',
        support: 'Free, on your computer and Android',
    },
    'syrup-archived': {
        type: 'help',
        headline: 'Does Syrup still work?',
        support: 'What its users can do now',
    },
    'coupon-code-not-working': {
        type: 'help',
        headline: 'Coupon code not working?',
        support: 'What the checkout message means',
    },
    'coupon-api': {
        type: 'docs',
        headline: 'Coupon code API',
        support: 'Public JSON, no API key',
    },
    'coupon-mcp-server': {
        type: 'docs',
        headline: 'Coupon code MCP server',
        support: 'Connect an AI app to Caramel',
    },
    'coupon-savings-tracker': {
        type: 'help',
        headline: 'Coupon savings tracker',
        support: 'See what your codes saved you',
    },
    'submit-coupon-code': {
        type: 'help',
        headline: 'Submit a coupon code',
        support: 'Add one to a store on Caramel',
    },
    'verified-coupon-codes': {
        type: 'help',
        headline: 'What Verified means',
        support: 'The labels on a coupon code',
    },
    'request-a-store': {
        type: 'help',
        headline: 'Request a store',
        support: 'Ask Caramel to support a store',
    },
    // The index of the agent guides names no single agent: general icon.
    'agent-setup': {
        type: 'agent-setup',
        headline: `${APP_NAME} for your AI agent`,
        support: 'Paste one sentence, no API key',
    },
    sources: {
        type: 'data',
        headline: "Where Caramel's codes come from",
        support: 'Code count and success rate by source',
    },
    support: {
        type: 'help',
        headline: 'Get help with Caramel',
        support: 'Our team reads every message',
    },
    privacy: { type: 'legal', headline: 'Privacy Policy' },
    terms: { type: 'legal', headline: 'Terms of Service' },
    login: {
        type: 'about',
        headline: 'Sign in to Caramel',
        support: 'Sync saved coupons across browsers',
        icon: 'general:badge-check',
    },
    signup: {
        type: 'about',
        headline: 'Create a free Caramel account',
        support: 'Open source, no ads',
        icon: 'general:badge-check',
    },
    verify: {
        type: 'about',
        headline: 'Verify your email',
        support: 'Activates your Caramel account',
        icon: 'general:mail',
    },
} satisfies Record<string, Omit<OgCardContent, 'slug'>>

export type PageOgCardId = keyof typeof PAGE_CARDS
export type OgCardId =
    | PageOgCardId
    | `agent-setup__${AgentId}`
    | `coupons__stores__${DirectoryLetter}`

export function agentGuideOgCardId(agent: AgentId): OgCardId {
    return `agent-setup__${agent}`
}

export function directoryLetterOgCardId(letter: DirectoryLetter): OgCardId {
    return `coupons__stores__${letter}`
}

/** Every card whose content is fixed at build time, by slug. */
export const OG_CARDS: ReadonlyMap<string, OgCardContent> = new Map(
    [
        ...Object.entries(PAGE_CARDS).map(([slug, card]): OgCardContent => ({
            slug,
            ...card,
        })),
        ...AGENT_GUIDES.map((guide): OgCardContent => ({
            slug: agentGuideOgCardId(guide.id),
            type: 'agent-setup',
            headline: `Set up ${APP_NAME} in ${guide.name}`,
            support: 'Looks up codes before you buy',
            icon: `brand:${AGENT_MARKS[guide.id]}`,
        })),
        ...DIRECTORY_LETTERS.map((letter): OgCardContent => ({
            slug: directoryLetterOgCardId(letter),
            type: 'data',
            headline: `Stores starting with ${directoryLetterLabel(letter)}`,
            support: DIRECTORY_SUPPORT,
        })),
    ].map(card => [card.slug, card]),
)

// FNV-1a. Not a secret: it only changes a card's URL when the card changes, so
// a platform that cached the old picture fetches the new one.
function contentVersion(content: OgCardContent): string {
    let hash = 0x811c9dc5
    const drawn = `${OG_SPEC_VERSION}|${content.headline}|${content.support ?? ''}|${ogCardIcon(content) ?? ''}`
    for (const character of drawn) {
        hash ^= character.codePointAt(0) ?? 0
        hash = Math.imul(hash, 0x01000193)
    }
    return (hash >>> 0).toString(36)
}

/** og:image:alt: "<headline>. <support>", the form the registry compares. */
function cardAlt(content: OgCardContent): string {
    return content.support
        ? `${content.headline}. ${content.support}`
        : content.headline
}

export type OgCardMeta = {
    /** For `openGraph.images`. */
    openGraph: Array<{
        url: string
        width: number
        height: number
        alt: string
    }>
    /** For `twitter.images`. */
    twitter: Array<{ url: string; alt: string }>
    /** For `other`: the tag that says which registered card the page carries. */
    other: { 'devino:og-card': string }
}

function metaFor(url: string, content: OgCardContent): OgCardMeta {
    const alt = cardAlt(content)
    return {
        openGraph: [{ url, width: OG_CARD.width, height: OG_CARD.height, alt }],
        twitter: [{ url, alt }],
        other: {
            'devino:og-card': [
                OG_SPEC_VERSION,
                OG_APP_ID,
                content.slug,
                content.type,
                ogCardIcon(content) ?? 'none',
            ].join(';'),
        },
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

/** The card metadata of a page whose card is fixed at build time. */
export function ogCardMeta(id: OgCardId): OgCardMeta {
    return metaFor(ogCardUrl(id), requireCard(id))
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

/** The store's official mark, when one is shipped; else the type's icon. */
function storeIcon(base: string): { icon?: OgIcon } {
    const mark = STORE_MARKS[base]
    return mark ? { icon: `brand:${mark.slug}` } : {}
}

/**
 * A /coupons/<store> card: the store's name and what the page lists, from the
 * same catalog read as the page. A store with no codes gets no number, and no
 * claim that it has codes.
 */
export function storeOgCardContent(input: StoreOgCardInput): OgCardContent {
    const { base, total, uk } = input
    const name = storeDisplayName(base)
    const card = {
        slug: `coupons__${base}`,
        type: 'data',
        ...storeIcon(base),
    } as const
    if (total <= 0) {
        return { ...card, headline: `${name} ${uk ? 'vouchers' : 'coupons'}` }
    }
    const count = total.toLocaleString('en-US')
    const codes = total === 1 ? 'code' : 'codes'
    const best = bestPercentOffLabel(input)
    return {
        ...card,
        headline: `${name} ${uk ? 'discount' : 'promo'} codes`,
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
    return `${OG_SPEC_VERSION}-${input.total}-${bestPercentOffLabel(input) ?? 'none'}`
}

/** The card metadata of a /coupons/<store> page. */
export function storeOgCardMeta(input: StoreOgCardInput): OgCardMeta {
    const path = `${OG_CARD_PATH}/coupons/${encodeURIComponent(input.base)}.png`
    return metaFor(
        `${origin}${path}?v=${storeOgCardVersion(input)}`,
        storeOgCardContent(input),
    )
}
