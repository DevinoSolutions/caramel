// The content of /coupon-mcp-server: how a person or a developer connects an AI
// app to Caramel's remote MCP server and what the app can do with it.
//
// WHY THIS PAGE: "is there an MCP server for coupon codes?" is asked by a
// developer or by someone wiring an assistant up. /docs#mcp is one short
// section of a hub, /agent-setup is about onboarding an AI coding agent through
// the public coupon API, and /coupon-api is the unauthenticated HTTP API. None
// of them lists the tools, the permission groups, the limits or the trust labels.
//
// WHERE EACH CLAIM COMES FROM (rule for each edit): tests/unit/couponMcpGuide
// .test.tsx reads the code below and fails when the page drifts from it.
// - The address, the permission groups and the token lifetimes: the page imports
//   them from src/lib/mcp/oauthConfig.ts (MCP_RESOURCE, TIER_CONSENT_ROWS,
//   MCP_TIERS, ACCESS_TOKEN_TTL_SECONDS, REFRESH_TOKEN_TTL_SECONDS).
// - The 401 challenge for a request without a token, the 256 KiB body cap and
//   the two surfaces (Code Mode, ?tools=directory): src/app/api/mcp/route.ts.
// - The tools, their tiers, argument limits and defaults: src/lib/mcp/tools/
//   coupons.ts, account.ts and connections.ts, listed in registry.ts.
// - The trust labels and their sentences: src/lib/mcp/couponTrust.ts with the
//   status table and the 24-hour window in src/lib/coupons.ts.
// - Code Mode (30 s, 1.5 s CPU, 64 MB): src/lib/mcp/codeMode.ts and cpuBudget.ts.
// - The confirm token (10 minutes, one use): src/lib/mcp/confirmToken.ts.
// - The grant is re-checked on each request: src/lib/mcp/principal.ts.
// - Which groups the consent screen offers and ticks:
//   src/app/(auth)/oauth/consent/page.tsx.
// - Dynamic client registration: src/lib/auth/auth.ts (oauthProvider options).
// Checked on 29 December 2026 against the live discovery documents and the
// code. A signed-in tool call was not made: the page states what the code does.

import { BASE_URL } from '@/lib/env.client'
import {
    ACCESS_TOKEN_TTL_SECONDS,
    MCP_RESOURCE,
    REFRESH_TOKEN_TTL_SECONDS,
    TIER_CONSENT_ROWS,
} from '@/lib/mcp/oauthConfig'

const origin = BASE_URL.replace(/\/+$/, '')

export const COUPON_MCP_PATH = '/coupon-mcp-server'

/** The day the page was last checked against the live site and the code. */
export const COUPON_MCP_CHECKED_ON = new Date('2026-12-29T00:00:00Z')

/** Each number the page states. The test ties each one to the code. */
export const COUPON_MCP_NUMBERS = {
    /** `limit` of search_coupons and get_store_deals when none is given. */
    defaultLimit: 10,
    /** `limit` ceiling of those two tools and of search_stores. */
    maxLimit: 50,
    /** search_coupons `page` ceiling. */
    maxPage: 500,
    /** search_coupons `query` characters. */
    queryCharacters: 100,
    /** search_coupons `keywords`: how many words. */
    maxKeywords: 10,
    /** search_coupons `keywords`: characters in each word. */
    keywordCharacters: 40,
    /** search_stores `limit` when none is given. */
    storesDefaultLimit: 20,
    /** search_stores `query`: shortest text. */
    storesQueryMinimum: 2,
    /** A Code Mode program is stopped after this many seconds. */
    programSeconds: 30,
    /** CPU seconds a program may compute without awaiting a tool call. */
    cpuSeconds: 1.5,
    /** Heap limit of the Code Mode sandbox, in megabytes. */
    sandboxMegabytes: 64,
    /** Largest request body, in bytes (256 KiB). */
    maxBodyBytes: 262144,
    /** How long a confirm token lives, in minutes. */
    confirmMinutes: 10,
} as const

const N = COUPON_MCP_NUMBERS

export const COUPON_MCP_URLS = {
    mcp: MCP_RESOURCE,
    directory: `${MCP_RESOURCE}?tools=directory`,
    serverCard: `${origin}/.well-known/mcp/server-card.json`,
} as const

/** The access-token and refresh-token lifetimes, in days, from the config. */
export const COUPON_MCP_TOKEN_DAYS = {
    access: ACCESS_TOKEN_TTL_SECONDS / 86_400,
    refresh: REFRESH_TOKEN_TTL_SECONDS / 86_400,
} as const

const FIRST_GROUP = TIER_CONSENT_ROWS[0]?.label ?? ''

export type CouponMcpSection = {
    id: string
    heading: string
    paragraphs: readonly string[]
    /** A shell command or program shown under the paragraphs. */
    code?: string
}

export const COUPON_MCP_BODY = {
    heading: 'Coupon code MCP server: search Caramel codes from your AI app',
    summary: `Add Caramel's remote MCP server, ${COUPON_MCP_URLS.mcp}, to Claude, ChatGPT or another AI app that can connect to a remote MCP server, sign in with your Caramel account, and the assistant can search Caramel's coupon codes by store, keyword or discount type. Codes from its store, search and single-code tools carry a trust label that says what Caramel has seen and how much that proves. The server needs a Caramel account and you choose what the app may do.`,
    jumpHeading: 'On this page',
    checkedNote:
        ", against Caramel's live sign-in discovery documents and MCP server card.",
    groupsHeading: 'The permission groups',
    groupsLabels: { name: 'Group on the consent screen', meaning: 'Covers' },
    toolsHeading: 'The lookup tools',
    toolsLabels: { name: 'Tool', meaning: 'What it does' },
    installLead: 'Want the codes tried at checkout for you?',
    installBody: 'Caramel tests coupon codes at checkout. Open source.',
    faqHeading: 'Questions about the Caramel MCP server',
    onwardBefore: 'Need codes without an account? Read the ',
    apiLink: 'coupon code API guide',
    onwardBetween: '. Setting up an AI coding agent? See ',
    agentLink: 'how to set up Caramel for your agent',
    onwardAfter: '.',
} as const

export const COUPON_MCP_SECTIONS: readonly CouponMcpSection[] = [
    {
        id: 'connect',
        heading: 'Connect Caramel to your AI app',
        paragraphs: [
            `Add a remote MCP server (streamable HTTP) with the address ${COUPON_MCP_URLS.mcp}. The first time the app uses it, the app opens Caramel's sign-in and consent screen. Sign in with your Caramel account and choose what the app may do.`,
            `Caramel's sign-in server accepts dynamic client registration, so an app that supports it registers itself: there is no client ID, client secret or API key to copy. In Claude Code, run the command below, then run /mcp inside Claude Code and pick caramel to sign in.`,
            `A request that carries no access token is answered with HTTP 401 and a WWW-Authenticate header that points the app at Caramel's sign-in metadata. That is how an MCP client finds where to sign in.`,
        ],
        code: `claude mcp add --transport http caramel ${COUPON_MCP_URLS.mcp}`,
    },
    {
        id: 'permissions',
        heading: 'Choose what the app may do',
        paragraphs: [
            `Caramel's permission groups are listed below. The consent screen lists the groups the app asked for and you tick the ones to grant. An app that Caramel recognizes starts with the groups it asked for ticked; an app it does not recognize starts with only "${FIRST_GROUP}" ticked, if it asked for it. You can change the ticks either way.`,
            `A tool outside the granted groups is not listed to the app. In a Code Mode program, calling it anyway throws SCOPE_MISSING. To add a group later, reconnect Caramel from the app's connector settings and tick it. The request_scopes tool tells the assistant to ask you for that.`,
        ],
    },
    {
        id: 'look-up-codes',
        heading: 'Look up coupon codes',
        paragraphs: [
            `The "${FIRST_GROUP}" group covers the lookup tools below. search_coupons and get_store_deals take a store as a domain, a web address or the store's name; the name has to match exactly one store Caramel lists, so a domain is surest. The tools that submit or request a store take a domain or web address only.`,
            `Code Mode, which the main address serves, exposes these as external_ functions inside one program. This one asks for five codes of a store and keeps the code and its trust label:`,
        ],
        code: `const deals = await external_get_store_deals({ store: "nike.com", limit: 5 })\nreturn deals.coupons.map(c => ({ code: c.code, trust: c.trust.label }))`,
    },
    {
        id: 'trust',
        heading: 'What the trust label means',
        paragraphs: [
            `The codes that search_coupons, get_store_deals and get_coupon return carry trust: a label and one sentence about what it means, in place of the catalog's raw status. The main labels are Verified, Unverified and Reported not working. A code can also carry Verified with a minimum spend or Verified · may vary. A code the store limits to some products, categories or sellers carries a label such as Restrictions apply, Category-limited or Seller-specific, and is described as one that may not work for all carts.`,
            `Verified means either that Caramel checked that the store takes the code, or that a shopper used it successfully in the last 24 hours. Unverified means that no check has settled whether the store takes it: it may work and it has not been shown to fail. Reported not working means that shoppers recently reported that the code did not work.`,
            `The server's instructions ask the assistant to tell you the label and not to call an unverified code working or broken. A label describes what Caramel has seen; it does not mean the store accepts the code for your cart.`,
        ],
    },
    {
        id: 'two-surfaces',
        heading: 'Code Mode and the directory address',
        paragraphs: [
            `The main address serves search_tools and execute_typescript instead of a tool for each operation. search_tools lists the tools the connection can reach as TypeScript signatures, and execute_typescript runs a short TypeScript program in a sandbox that calls them. A program is stopped after ${N.programSeconds} seconds, or with CPU_BUDGET_EXCEEDED when it computes for more than ${N.cpuSeconds} seconds without awaiting a tool call. The sandbox heap is limited to ${N.sandboxMegabytes} MB, and a request body larger than ${N.maxBodyBytes} bytes is refused with HTTP 413.`,
            `For clients that want each tool listed by name, use ${COUPON_MCP_URLS.directory}. It lists each tool the connection has been granted by name instead of search_tools and execute_typescript.`,
            `The endpoint, the transport and the sign-in metadata are also in one document at ${COUPON_MCP_URLS.serverCard}.`,
        ],
    },
    {
        id: 'changes',
        heading: 'What an app can change, and what asks first',
        paragraphs: [
            `With the "${TIER_CONSENT_ROWS[1]?.label ?? ''}" group an app can submit a code you found (it starts with the Unverified label until shoppers report that it worked, and there is a limit on codes submitted in a day), report whether a code worked or failed, ask Caramel to support a store, ask Caramel to collect codes from a coupon website, save or unsave a store, and change your profile or settings.`,
            `delete_my_data, delete_account and disconnect ask first. The first call is refused with CONFIRMATION_REQUIRED and a confirmToken. The assistant is meant to show you what the call does and repeat the call with the token only after you agree, but the server cannot see whether you agreed. The consent screen's wording "asks each time" describes that two-step call, and it applies to the delete and disconnect actions, not to exporting your data. A token confirms that one call with those exact arguments for that app, lives ${N.confirmMinutes} minutes and works once. A token handed out inside an execute_typescript program is refused inside that same program.`,
        ],
    },
    {
        id: 'disconnect',
        heading: 'See and end a connection',
        paragraphs: [
            `Your connected AI apps are listed under Connected AI apps on your profile, where you can disconnect one. The disconnect tool does the same from the assistant, after the assistant is meant to ask you.`,
            `Caramel checks on each MCP request that the grant behind the access token is still live, and refuses a token issued before a disconnect, so a disconnected app stops on its next call. Access tokens last ${COUPON_MCP_TOKEN_DAYS.access} days and refresh tokens ${COUPON_MCP_TOKEN_DAYS.refresh} days while the grant stays live.`,
        ],
    },
]

/** The lookup tools, in the order the page lists them. */
export const COUPON_MCP_TOOLS: ReadonlyArray<{
    name: string
    meaning: string
}> = [
    {
        name: 'search_coupons',
        meaning: `Search the catalog by store, text, keywords or discount type. The text can be up to ${N.queryCharacters} characters; up to ${N.maxKeywords} keywords of up to ${N.keywordCharacters} characters each match the description. page runs from 1 to ${N.maxPage}, and limit from 1 to ${N.maxLimit}, ${N.defaultLimit} when not given. A request outside those bounds is refused with a validation error. Codes come back best first.`,
    },
    {
        name: 'get_store_deals',
        meaning: `The codes of one store, ranked as that store's Caramel page ranks them, with the page address and some facts: how many percent-off codes, the best percent-off, how many fixed-amount codes and when the list was last updated. limit runs from 1 to ${N.maxLimit}, ${N.defaultLimit} when not given. When the store has no code, a noCodes answer says what to try next.`,
    },
    {
        name: 'get_coupon',
        meaning:
            'One code by its id, as the other tools return it (digits only): the code, its store, terms, expiry and trust.',
    },
    {
        name: 'search_stores',
        meaning: `Find stores by name or domain (at least ${N.storesQueryMinimum} characters; limit up to ${N.maxLimit}, ${N.storesDefaultLimit} when not given). It answers two lists: the stores Caramel has codes for, and the stores where the Caramel extension can test codes at checkout automatically.`,
    },
    {
        name: 'list_top_stores',
        meaning: 'The stores with the most coupon codes on Caramel.',
    },
    {
        name: 'list_recently_worked_coupons',
        meaning:
            'The codes that shoppers confirmed worked at checkout most recently, across all stores.',
    },
    {
        name: 'get_catalog_overview',
        meaning:
            'The catalog totals (total, active and expired codes) and the discount types search_coupons can filter on.',
    },
    {
        name: 'list_coupon_sources',
        meaning:
            'The websites Caramel collects coupon codes from, with how many codes each one supplies.',
    },
]

/** The permission groups as the consent screen words them. */
export const COUPON_MCP_GROUPS: ReadonlyArray<{
    name: string
    meaning: string
}> = TIER_CONSENT_ROWS.map(row => ({
    name: row.label,
    meaning: row.warning ? `${row.detail} ${row.warning}` : row.detail,
}))

export const COUPON_MCP_FAQ: ReadonlyArray<{
    question: string
    answer: string
}> = [
    {
        question: 'Does the Caramel MCP server need an account?',
        answer: `Yes. A request without an access token is answered with HTTP 401 and a sign-in challenge. The app gets its token when you sign in with a Caramel account on the consent screen. For coupon codes without an account, the public coupon API takes a store domain and answers JSON.`,
    },
    {
        question: 'Is there an API key or a client secret?',
        answer: `No key is issued for the MCP server. An app that supports dynamic client registration registers itself with Caramel's sign-in server and signs in with OAuth; you do not paste a secret.`,
    },
    {
        question: 'Which AI apps can connect?',
        answer: `An app that can add a remote MCP server over streamable HTTP and complete the OAuth sign-in. Caramel's consent screen recognizes Claude and ChatGPT by name, and Claude Code adds the server with one command, shown above.`,
    },
    {
        question: 'How many codes does one call return?',
        answer: `search_coupons and get_store_deals return ${N.defaultLimit} codes when limit is not set and up to ${N.maxLimit} when it is. search_coupons also takes page, up to ${N.maxPage}.`,
    },
    {
        question: 'Does a trust label mean a code works?',
        answer: `No. A label describes what Caramel has seen: a check by Caramel, or a shopper's success in the last 24 hours. The store can still refuse the code for your cart.`,
    },
    {
        question: 'Can the assistant delete my data without asking?',
        answer: `The server refuses the first call and answers CONFIRMATION_REQUIRED with a one-use confirmation token that lives ${N.confirmMinutes} minutes. The assistant is meant to show you what the call does and repeat it only after you agree, but the server cannot see whether you agreed. Delete and account actions also need the matching permission group, so grant those groups only to an app you trust.`,
    },
]
