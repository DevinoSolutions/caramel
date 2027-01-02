import {
    CHROME_WEB_STORE_URL,
    EDGE_ADDONS_URL,
    FIREFOX_ADDONS_URL,
    GITHUB_REPO_URL,
    SAFARI_APP_STORE_URL,
} from '@/lib/brandLinks'
import { BASE_URL } from '@/lib/env.client'
import { DOCS_PATH } from '@/lib/marketing/docsContent'
import { HOW_CARAMEL_TRIES } from '@/lib/marketing/howCaramelPicks'
import { CODE_REFUSED_PATH } from '@/lib/seo/codeRefusedGuide'
import { COUPON_API_PATH } from '@/lib/seo/couponApiGuide'
import { COUPON_BADGE_PATH } from '@/lib/seo/couponBadgeGuide'
import { COUPON_MCP_PATH } from '@/lib/seo/couponMcpGuide'
import { COUPON_SAVINGS_PATH } from '@/lib/seo/couponSavingsGuide'
import { COUPON_SUBMIT_PATH } from '@/lib/seo/couponSubmitGuide'
import { COMPARISON_PATH } from '@/lib/seo/extensionComparison'
import { FIREFOX_GUIDE_PATH } from '@/lib/seo/firefoxExtensionGuide'
import { HONEY_GUIDE_PATH } from '@/lib/seo/honeyExtensionGuide'
import { STORE_REQUEST_PATH } from '@/lib/seo/storeRequestGuide'
import { SYRUP_GUIDE_PATH } from '@/lib/seo/syrupArchivedGuide'

// Deliberately NOT a `withRoute` handler: withRoute owns the /api surface
// (CORS, rate limits, origin gates, zod bodies). This is a static public text
// asset in the same family as robots.ts and sitemap.ts — no request input, no
// auth, no DB. It lives as a route rather than a public/ file so the origin
// stays a single source of truth (env.client's BASE_URL).
const origin = BASE_URL.replace(/\/+$/, '')

const LLMS_TXT = `# Caramel

> Caramel is a free, open-source, privacy-first browser extension that finds and
> applies coupon codes automatically at checkout. It does not sell browsing data
> and does not overwrite creators' affiliate commissions.

## What it is

- A browser extension for Chrome, Firefox, Edge, and Safari.
- Free to use, with no paid tier and no account required to install.
- Open source under the DevinoSolutions organization: ${GITHUB_REPO_URL}
- Positioned as an alternative to Honey for shoppers who care about privacy and
  about not hijacking creator commissions.

## How it works

1. You shop normally; Caramel detects a supported store's checkout page.
2. It looks up known coupon codes for that store from its own catalog.
3. ${HOW_CARAMEL_TRIES}

## Key pages

- [Home](${origin}/): what Caramel is and how it works.
- [Pricing](${origin}/pricing): the plan structure — Caramel is free.
- [Get the extension](${origin}/apps): official store badges for Chrome,
  Firefox, Edge and Safari, what the installed extension does on each, and
  other Devino apps.
- [FAQ](${origin}/faq): the questions shoppers actually ask, answered.
- [Docs](${origin}${DOCS_PATH}): the documentation hub: install, how codes are
  found and tested, privacy, support and the machine-readable resources.
- [Coupon extensions compared](${origin}${COMPARISON_PATH}): Honey, Capital
  One Shopping, SimplyCodes, Rakuten, Coupert and Caramel side by side (price,
  how each makes money, rewards, accounts, browsers), every claim sourced.
- [The Honey extension, explained](${origin}${HONEY_GUIDE_PATH}): what PayPal
  Honey does, how it makes money, the affiliate-link controversy and
  lawsuit, and how Caramel differs, every claim sourced.
- [Coupon extension for Firefox](${origin}${FIREFOX_GUIDE_PATH}): Caramel in
  Firefox on a computer and on Android, for people who used Honey there, which
  PayPal ended on December 30, 2026.
- [The Syrup extension, archived](${origin}${SYRUP_GUIDE_PATH}): what still
  works in Syrup and what its users can do now.
- [Coupon code not working?](${origin}${CODE_REFUSED_PATH}): what the exact
  message at a Shopify, WooCommerce, PrestaShop or Magento checkout means when
  it refuses a code, and what to change.
- [Coupon code API](${origin}${COUPON_API_PATH}): the public coupon API for
  developers: parameters, response fields, rate limits and errors.
- [Coupon MCP server](${origin}${COUPON_MCP_PATH}): connect an AI app to
  Caramel's MCP server: sign-in, permission groups, the
  lookup tools, trust labels and limits.
- [Coupon savings tracker](${origin}${COUPON_SAVINGS_PATH}): how Caramel adds
  up what its codes saved you, where the total shows and what sync uploads.
- [Submit a coupon code](${origin}${COUPON_SUBMIT_PATH}): add a code you know
  to a store's page: the form's checks, the code format, the daily limit and
  what Unverified means.
- [What Verified means](${origin}${COUPON_BADGE_PATH}): what the Verified,
  Unverified and restriction labels on a coupon code say, and how a code gets
  them.
- [Request a store](${origin}${STORE_REQUEST_PATH}): ask Caramel to support a
  store it does not cover: where the form is, what it checks and saves.
- [Agent setup](${origin}/agent-setup): onboard an AI coding agent; the
  machine-readable instructions are at ${origin}/agent-setup/prompt.md.
- [Coupon API](${origin}/api/coupons): public, read-only JSON; query with
  ?site=<domain> or ?search=<text>; ${origin}/api/coupons/stores?q=<prefix>
  resolves store domains.
- [Coupons](${origin}/coupons): browse the full coupon catalog.
- [Store coupon pages](${origin}/coupons/amazon.com): per-store codes, one page
  per store domain, e.g. /coupons/amazon.com or /coupons/nike.com.
- [Store directory A–Z](${origin}/coupons/stores): every store with live codes, by first letter.
- [Supported stores](${origin}/supported-stores): which stores Caramel holds
  coupon codes for.
- [Sources](${origin}/sources): where Caramel's coupon codes come from, and
  where to request a new source.
- [Privacy policy](${origin}/privacy): what data Caramel does and does not
  collect.

## Install

- Chrome Web Store: ${CHROME_WEB_STORE_URL}
- Firefox Add-ons: ${FIREFOX_ADDONS_URL}
- Microsoft Edge Add-ons: ${EDGE_ADDONS_URL}
- Safari (App Store): ${SAFARI_APP_STORE_URL}

## Optional

- [Full version](${origin}/llms-full.txt): the same facts plus the FAQ
  questions and answers and a privacy summary, in one document.

Public pages with a Markdown alternate Link header have a .md twin (home: /index.md); request Accept: text/markdown to read the same content.
`

export function GET(): Response {
    return new Response(LLMS_TXT, {
        headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
        },
    })
}
