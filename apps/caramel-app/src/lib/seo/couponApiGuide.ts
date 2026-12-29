// The content of /coupon-api: how a developer reads Caramel's public coupon
// catalog over HTTP.
//
// WHY THIS PAGE: a developer (or an AI assistant answering one) asks "is there
// a coupon code API?" and wants the URL, the parameters, the shape of the
// answer and the limits before writing a line. /agent-setup is about onboarding
// an AI coding agent and /docs is a hub; neither lists the parameters.
//
// WHERE EACH CLAIM COMES FROM (rule for every edit): the numbers and conditions
// below restate the route code, and tests/unit/couponApiGuide.test.tsx reads
// that code and fails when they drift.
// - GET /api/coupons: src/app/api/coupons/route.ts (parameters, caps, 400, the
//   not-a-merchant answer, the Cache-Control header). No `auth`, `origin` or
//   `cors` option is passed to withRoute, so there is no key, no origin gate and
//   no CORS header (src/lib/api/withRoute.ts, cors defaults to 'none').
// - GET /api/coupons/stores: src/app/api/coupons/stores/route.ts.
// - How `site` is read: src/lib/storeDomain.ts resolveStoreDomain().
// - The checkout hosts that answer an empty list: src/lib/notAMerchantSites.ts.
// - The request limit and the 429 answer: src/lib/rateLimit.ts (LIMITS.read,
//   BURST, checkRateLimit).
// - The fields: src/lib/couponsDb.ts CouponListRowSchema plus the overlay in
//   src/lib/couponSignals.ts (CouponSignalOverlay).
// - The order of the list: src/lib/couponsRepo.ts storeRankingOrderSql().
// - "No SDK": src/lib/agentSetup/agentSetup.config.ts and the docs hub.
// Checked against the live API on 28 December 2026.

import { BASE_URL } from '@/lib/env.client'
import { NOT_A_MERCHANT_SITES } from '@/lib/notAMerchantSites'

const origin = BASE_URL.replace(/\/+$/, '')

export const COUPON_API_PATH = '/coupon-api'

/** The day the page was last checked against the live API and the route code. */
export const COUPON_API_CHECKED_ON = new Date('2026-12-28T00:00:00Z')

/** Every number the page states. The test ties each to the route code. */
export const COUPON_API_NUMBERS = {
    /** /api/coupons `limit` when none is given. */
    defaultLimit: 10,
    /** /api/coupons `limit` ceiling. */
    maxLimit: 50,
    /** /api/coupons `page` ceiling. */
    maxPage: 500,
    /** /api/coupons `search` characters read. */
    searchCharacters: 100,
    /** /api/coupons `key_words` characters read. */
    keyWordsCharacters: 200,
    /** /api/coupons/stores `limit` when none is given. */
    storesDefaultLimit: 20,
    /** /api/coupons/stores `limit` ceiling. */
    storesMaxLimit: 50,
    /** Requests per minute per client IP on a public read route. */
    requestsPerMinute: 120,
    /** Burst limit: this many requests ... */
    burstRequests: 20,
    /** ... in this many seconds. */
    burstSeconds: 2,
    /** The `s-maxage` the coupons route sets, in seconds. */
    cacheSeconds: 60,
    /** The `s-maxage` the stores route sets, in seconds. */
    storesCacheSeconds: 120,
} as const

const N = COUPON_API_NUMBERS

export const COUPON_API_URLS = {
    coupons: `${origin}/api/coupons`,
    stores: `${origin}/api/coupons/stores`,
    store: `${origin}/api/coupons?site=nike.com&limit=5`,
    search: `${origin}/api/coupons?search=shipping&limit=5`,
    lookup: `${origin}/api/coupons/stores?q=nik&limit=5`,
    mcp: `${origin}/api/mcp`,
} as const

/** The checkout hosts that answer an empty list, as written in the code. */
export const COUPON_API_NOT_A_MERCHANT: readonly string[] = [
    ...NOT_A_MERCHANT_SITES,
]

export type CouponApiSection = {
    id: string
    heading: string
    paragraphs: readonly string[]
    /** A shell command or JSON body shown under the paragraphs. */
    code?: string
}

export const COUPON_API_BODY = {
    heading: 'Coupon code API: look up promo codes by store',
    summary: `Send a GET request to ${origin}/api/coupons?site=nike.com and Caramel's public API answers with that store's coupon codes as JSON. It is read-only, takes no API key and no account, and is limited to ${N.requestsPerMinute} requests a minute per client IP address. Any code can fail, so read the signals that come with each one.`,
    jumpHeading: 'On this page',
    checkedNote:
        ', against the live API and the code of its routes. The limits and caps on this page are the ones that code sets today; the four-hour max-age is the one value that comes from outside it.',
    parametersHeading: 'Parameters of /api/coupons',
    parametersLabels: { name: 'Parameter', meaning: 'What it does' },
    fieldsHeading: 'What each coupon carries',
    fieldsLabels: { name: 'Field', meaning: 'What it holds' },
    installLead: 'Want the codes tried at checkout for you?',
    installBody:
        'Caramel finds and applies coupon codes at checkout. No account, open source.',
    faqHeading: 'Questions developers ask',
    onwardBefore: 'Building with an AI coding agent? See ',
    agentLink: 'how to set up Caramel for your agent',
    onwardBetween: ', or read where the codes come from on the ',
    sourcesLink: 'sources page',
    onwardAfter: '. To connect an AI app to your account, see the ',
    mcpLink: 'coupon MCP server guide',
    onwardEnd: '.',
} as const

export const COUPON_API_SECTIONS: readonly CouponApiSection[] = [
    {
        id: 'one-store',
        heading: 'Get the coupon codes for one store',
        paragraphs: [
            `Call GET /api/coupons with the site parameter set to the store's domain. A bare domain, a www host or a full page address all work: Caramel reduces the value to its registrable domain, so www.nike.com and https://www.nike.com/men both ask for nike.com. The list is made of codes filed under that domain or one of its subdomains.`,
            `A value that does not resolve to a store domain, such as a bare suffix like co.uk, gets HTTP 400 with {"error":"Invalid site parameter"}.`,
            `${COUPON_API_NOT_A_MERCHANT.join(' and ')} answer with an empty list: they are checkout hosts, and codes filed under them belong to many unrelated stores.`,
        ],
        code: `curl -s "${COUPON_API_URLS.store}"`,
    },
    {
        id: 'search',
        heading: 'Search the catalog without a store',
        paragraphs: [
            `Use the search parameter instead of site to look across the whole catalog. The text is matched, ignoring case, anywhere in a coupon's store domain, title, description or code, and only its first ${N.searchCharacters} characters are read. When both site and search are given, a coupon has to match both.`,
        ],
        code: `curl -s "${COUPON_API_URLS.search}"`,
    },
    {
        id: 'find-domain',
        heading: "Find a store's domain from its name",
        paragraphs: [
            `Call GET /api/coupons/stores with q set to part of a name or domain. It answers {"sites":[...]}: the store domains that contain the text and have visible coupons, in alphabetical order. The limit parameter is ${N.storesDefaultLimit} by default and at most ${N.storesMaxLimit}. Pass one of the domains to site above.`,
        ],
        code: `curl -s "${COUPON_API_URLS.lookup}"`,
    },
    {
        id: 'limits',
        heading: 'Rate limits, errors, caching and browsers',
        paragraphs: [
            `Both endpoints are public read routes, limited per client IP address to ${N.requestsPerMinute} requests a minute, and also to ${N.burstRequests} requests per ${N.burstSeconds}-second window. Both windows are fixed: they start at a client's first request. The count is per client IP address across Caramel's public read endpoints, not per endpoint. Past either limit the answer is HTTP 429 with a Retry-After header and a JSON body, {"error":"Too many requests. Please slow down.","retryAfter":<seconds>}. Wait that many seconds before the next call. A failure on Caramel's side answers HTTP 500 with {"error":"..."}; retry later.`,
            `The coupons route sets Cache-Control: public, s-maxage=${N.cacheSeconds}, stale-while-revalidate=${N.cacheSeconds}, so a shared cache can serve an answer up to a minute old, and a stale one for a further minute while it refreshes. The store lookup sets s-maxage=${N.storesCacheSeconds}. As of 28 December 2026 the coupons answer also arrives with max-age=14400 added in front of the app, so a client with an HTTP cache, a browser for example, may reuse an answer for up to four hours. Expect answers that are minutes to hours old. Ask once per question and keep the answer.`,
            `The endpoints send no CORS headers to other sites, so a page on another origin cannot read the answer with fetch in the browser. Call the API from a server, a script or a command line.`,
        ],
    },
    {
        id: 'trust',
        heading: 'What a returned code does and does not tell you',
        paragraphs: [
            `Codes are found by Caramel's pipeline and reported on by real shoppers, and any of them can fail. The list comes back in Caramel's own order: codes with proof lead, and codes that shoppers report failing sink below the rest. Before you show a code, read lastWorkedAt, lastFailedAt and recentlyFailing: they say what Caramel has seen, not what the store will accept today.`,
        ],
    },
    {
        id: 'other-ways',
        heading: 'No SDK: other ways in',
        paragraphs: [
            `There is no SDK; plain HTTP requests are the way in. The endpoints have no version number, so read fields defensively. An AI coding agent can install a Caramel coupon skill that calls this API. For a signed-in user's own account (saved stores, savings, settings), Caramel runs a remote MCP server at ${COUPON_API_URLS.mcp}, which asks the user to sign in. The browser extension is what tries codes at checkout.`,
        ],
    },
]

export const COUPON_API_PARAMETERS: ReadonlyArray<{
    name: string
    meaning: string
}> = [
    {
        name: 'site',
        meaning:
            'A store domain, a www host or a page address. It is reduced to the registrable domain. A value that is not a store domain gets HTTP 400.',
    },
    {
        name: 'search',
        meaning: `Text matched, ignoring case, against store domain, title, description and code. Only the first ${N.searchCharacters} characters are read.`,
    },
    {
        name: 'type',
        meaning:
            "A discount type, compared ignoring case with each coupon's discount_type. all, or no value, keeps every type.",
    },
    {
        name: 'key_words',
        meaning: `Words separated by commas. A coupon is kept when its description contains at least one of them. Only the first ${N.keyWordsCharacters} characters are read.`,
    },
    {
        name: 'page',
        meaning: `The page number, from 1. A number above ${N.maxPage} is read as ${N.maxPage}.`,
    },
    {
        name: 'limit',
        meaning: `Coupons per page: ${N.defaultLimit} when absent, at most ${N.maxLimit}.`,
    },
]

export const COUPON_API_ENVELOPE =
    'The answer is an object with coupons (the list), page, limit, total (every coupon that matches, not only this page) and hasMore (true when more pages follow).'

export const COUPON_API_FIELDS: ReadonlyArray<{
    name: string
    meaning: string
}> = [
    {
        name: 'id, code, site, title, description',
        meaning: 'The code and its text, as strings.',
    },
    {
        name: 'discount_type, discount_amount',
        meaning:
            'The kind of discount in capital letters, and its amount; either can be null.',
    },
    {
        name: 'expiry, expired',
        meaning:
            'The expiry as display text, or null. Treat it as opaque: a coupon with no known expiry can carry a dash ("-") instead of null, and the text may not parse as a date. expired is false on every coupon the list returns, because expired codes are left out.',
    },
    {
        name: 'rating, timesUsed',
        meaning: 'Two numbers Caramel keeps for the code.',
    },
    {
        name: 'status, verificationMessage',
        meaning: "Where the code stands in Caramel's verification.",
    },
    {
        name: 'newCustomersOnly',
        meaning:
            'true when the code is marked for new customers only; false when it is not marked, which includes when that is unknown.',
    },
    {
        name: 'minimumOrder, minimumOrderCurrency',
        meaning:
            'The minimum spend Caramel has proof of and its currency; null when it has none.',
    },
    {
        name: 'lastWorkedAt, lastFailedAt',
        meaning:
            'When a try of the code last worked and last failed, as ISO dates; null when Caramel holds no record.',
    },
    {
        name: 'failCount, failWeight',
        meaning:
            'How many failed tries Caramel counted, and the weight it gives them.',
    },
    {
        name: 'keepsFailing, recentlyFailing, recentlyRefused',
        meaning:
            'Booleans for the codes Caramel ranks lower because tries failed or were refused.',
    },
]

export const COUPON_API_FAQ: ReadonlyArray<{
    question: string
    answer: string
}> = [
    {
        question: 'Does the Caramel coupon API need an API key?',
        answer: `It needs no API key and no sign-in: the coupon endpoints only count requests per client IP address, at ${N.requestsPerMinute} a minute.`,
    },
    {
        question: 'How many requests can I make?',
        answer: `${N.requestsPerMinute} a minute per client IP address, and ${N.burstRequests} requests per ${N.burstSeconds}-second window (fixed windows, not sliding ones). After that the API answers HTTP 429 with a Retry-After header that says how many seconds to wait.`,
    },
    {
        question: 'Can I call it from JavaScript on my own website?',
        answer: 'Not from the browser: the endpoints send no CORS headers to other sites, so the browser blocks your page from reading the answer. Call it from your server and pass the result on.',
    },
    {
        question:
            'How do I get the codes for a store when I only know its name?',
        answer: `Ask /api/coupons/stores?q=<part of the name> for matching store domains, then pass the domain you want to /api/coupons as site. A list of ${N.storesDefaultLimit} domains comes back unless you set limit, up to ${N.storesMaxLimit}.`,
    },
    {
        question: 'Do the codes work?',
        answer: 'Not every one, and the API does not promise that any of them does. Each coupon carries lastWorkedAt, lastFailedAt and recentlyFailing so you can show the ones Caramel has seen work first and hide the ones shoppers keep reporting as failing.',
    },
    {
        question: 'Is there an SDK?',
        answer: 'No. Plain HTTP requests are the way in. A Caramel skill for AI coding agents wraps the same endpoints.',
    },
]
