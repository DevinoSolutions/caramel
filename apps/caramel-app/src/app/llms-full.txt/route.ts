import {
    CHROME_WEB_STORE_URL,
    DISCORD_INVITE_URL,
    EDGE_ADDONS_URL,
    FIREFOX_ADDONS_URL,
    GITHUB_REPO_URL,
    SAFARI_APP_STORE_URL,
} from '@/lib/brandLinks'
import { BASE_URL } from '@/lib/env.client'
import { faqItems } from '@/lib/faqItems'
import { DOCS_PATH } from '@/lib/marketing/docsContent'
import { HOW_CARAMEL_TRIES } from '@/lib/marketing/howCaramelPicks'
import {
    CODE_REFUSED_BODY,
    CODE_REFUSED_FAQ,
    CODE_REFUSED_PATH,
    REFUSAL_REASONS,
    REFUSAL_SOURCES,
} from '@/lib/seo/codeRefusedGuide'
import {
    COUPON_API_BODY,
    COUPON_API_ENVELOPE,
    COUPON_API_FAQ,
    COUPON_API_FIELDS,
    COUPON_API_PARAMETERS,
    COUPON_API_PATH,
    COUPON_API_SECTIONS,
} from '@/lib/seo/couponApiGuide'
import {
    COUPON_BADGE_BODY,
    COUPON_BADGE_FAQ,
    COUPON_BADGE_LABELS,
    COUPON_BADGE_PATH,
    COUPON_BADGE_SECTIONS,
} from '@/lib/seo/couponBadgeGuide'
import {
    COUPON_MCP_BODY,
    COUPON_MCP_FAQ,
    COUPON_MCP_GROUPS,
    COUPON_MCP_PATH,
    COUPON_MCP_SECTIONS,
    COUPON_MCP_TOOLS,
} from '@/lib/seo/couponMcpGuide'
import {
    COUPON_SAVINGS_BODY,
    COUPON_SAVINGS_FAQ,
    COUPON_SAVINGS_PATH,
    COUPON_SAVINGS_PLACES,
    COUPON_SAVINGS_SECTIONS,
} from '@/lib/seo/couponSavingsGuide'
import {
    COUPON_SUBMIT_BODY,
    COUPON_SUBMIT_CHECKS,
    COUPON_SUBMIT_FAQ,
    COUPON_SUBMIT_PATH,
    COUPON_SUBMIT_SECTIONS,
} from '@/lib/seo/couponSubmitGuide'
import {
    COMPARED_EXTENSIONS,
    COMPARISON_CHECKED_ON,
    COMPARISON_FAQ,
    COMPARISON_PATH,
    COMPARISON_SOURCES,
    COMPARISON_SUMMARY,
    HONEY_TIMELINE,
    comparisonSourceOrder,
    formatComparisonDate,
} from '@/lib/seo/extensionComparison'
import {
    FIREFOX_GUIDE_BODY,
    FIREFOX_GUIDE_FAQ,
    FIREFOX_GUIDE_PATH,
    FIREFOX_GUIDE_SECTIONS,
} from '@/lib/seo/firefoxExtensionGuide'
import {
    HONEY_GUIDE_FAQ,
    HONEY_GUIDE_PATH,
    HONEY_GUIDE_SUMMARY,
} from '@/lib/seo/honeyExtensionGuide'
import {
    STORE_REQUEST_BODY,
    STORE_REQUEST_CHECKS,
    STORE_REQUEST_FAQ,
    STORE_REQUEST_PATH,
    STORE_REQUEST_SECTIONS,
} from '@/lib/seo/storeRequestGuide'

// The long-form companion of /llms.txt (same family as robots.ts and
// sitemap.ts: a static public text asset, deliberately NOT a `withRoute`
// handler — no request input, no auth, no DB). llms.txt is the index card;
// this is the one document an answer engine can ingest instead of crawling
// the site. Every fact here is sourced from a module that ALREADY feeds a
// visible surface — brandLinks.ts (footer, hero buttons, JSON-LD sameAs) and
// faqItems.ts (the landing FAQ + its FAQPage JSON-LD) and
// extensionComparison.ts (the /compare/coupon-extensions page) — so this file
// can never state something the site itself does not.
const origin = BASE_URL.replace(/\/+$/, '')

const faqSection = faqItems
    .map(item => `### ${item.question}\n\n${item.answer}`)
    .join('\n\n')

const comparisonTable = COMPARED_EXTENSIONS.map(
    row =>
        `- ${row.name} (${row.maker}). Price: ${row.price}. How it makes money: ${row.revenue}. Rewards: ${row.rewards}. Account, per its own guide: ${row.account}. Browsers: ${row.browsers}. Source code: ${row.sourceCode}.`,
).join('\n')

const honeyTimeline = HONEY_TIMELINE.map(
    event =>
        `- ${formatComparisonDate(new Date(`${event.date}T00:00:00Z`))}: ${event.text}`,
).join('\n')

const comparisonFaq = COMPARISON_FAQ.map(
    item => `### ${item.question}\n\n${item.answer}`,
).join('\n\n')

// Every source the Honey answers cite is already in the comparison's source
// list above (honeyExtensionGuide.ts states nothing extensionComparison.ts
// does not), so this section adds no second list.
const firefoxGuideSections = FIREFOX_GUIDE_SECTIONS.map(
    section =>
        `### ${section.heading}\n\n${section.points.map(point => `- ${point.text}`).join('\n')}`,
).join('\n\n')

const firefoxGuideFaq = FIREFOX_GUIDE_FAQ.map(
    item => `### ${item.question}\n\n${item.answer}`,
).join('\n\n')

const honeyGuideFaq = HONEY_GUIDE_FAQ.map(
    item => `### ${item.question}\n\n${item.answer}`,
).join('\n\n')

const refusalReasons = REFUSAL_REASONS.map(
    reason =>
        `### ${reason.heading}\n\n${reason.messages
            .map(
                message =>
                    `- "${message.text}" (${REFUSAL_SOURCES[message.source].system})`,
            )
            .join('\n')}\n\n${reason.meaning} ${reason.todo}`,
).join('\n\n')

const codeRefusedFaq = CODE_REFUSED_FAQ.map(
    item => `### ${item.question}\n\n${item.answer}`,
).join('\n\n')

const couponApiSections = COUPON_API_SECTIONS.map(
    section =>
        `### ${section.heading}\n\n${section.paragraphs.join('\n\n')}${section.code ? `\n\n${section.code}` : ''}`,
).join('\n\n')

const couponApiParameters = COUPON_API_PARAMETERS.map(
    row => `- ${row.name}: ${row.meaning}`,
).join('\n')

const couponApiFields = COUPON_API_FIELDS.map(
    row => `- ${row.name}: ${row.meaning}`,
).join('\n')

const couponMcpSections = COUPON_MCP_SECTIONS.map(
    section =>
        `### ${section.heading}\n\n${section.paragraphs.join('\n\n')}${section.code ? `\n\n${section.code}` : ''}`,
).join('\n\n')

const couponMcpGroups = COUPON_MCP_GROUPS.map(
    row => `- ${row.name}: ${row.meaning}`,
).join('\n')

const couponMcpTools = COUPON_MCP_TOOLS.map(
    row => `- ${row.name}: ${row.meaning}`,
).join('\n')

const couponMcpFaq = COUPON_MCP_FAQ.map(
    item => `### ${item.question}\n\n${item.answer}`,
).join('\n\n')

const couponSavingsSections = COUPON_SAVINGS_SECTIONS.map(
    section => `### ${section.heading}\n\n${section.paragraphs.join('\n\n')}`,
).join('\n\n')

const couponSavingsPlaces = COUPON_SAVINGS_PLACES.map(
    row => `- ${row.name}: ${row.meaning}`,
).join('\n')

const couponSavingsFaq = COUPON_SAVINGS_FAQ.map(
    item => `### ${item.question}\n\n${item.answer}`,
).join('\n\n')

const couponSubmitSections = COUPON_SUBMIT_SECTIONS.map(
    section => `### ${section.heading}\n\n${section.paragraphs.join('\n\n')}`,
).join('\n\n')

const couponSubmitChecks = COUPON_SUBMIT_CHECKS.map(
    row => `- ${row.name}: ${row.meaning}`,
).join('\n')

const couponSubmitFaq = COUPON_SUBMIT_FAQ.map(
    item => `### ${item.question}\n\n${item.answer}`,
).join('\n\n')

const couponBadgeSections = COUPON_BADGE_SECTIONS.map(
    section => `### ${section.heading}\n\n${section.paragraphs.join('\n\n')}`,
).join('\n\n')

const couponBadgeLabels = COUPON_BADGE_LABELS.map(
    row => `- ${row.name}: ${row.meaning}`,
).join('\n')

const couponBadgeFaq = COUPON_BADGE_FAQ.map(
    item => `### ${item.question}\n\n${item.answer}`,
).join('\n\n')

const storeRequestSections = STORE_REQUEST_SECTIONS.map(
    section => `### ${section.heading}\n\n${section.paragraphs.join('\n\n')}`,
).join('\n\n')

const storeRequestChecks = STORE_REQUEST_CHECKS.map(
    row => `- ${row.name}: ${row.meaning}`,
).join('\n')

const storeRequestFaq = STORE_REQUEST_FAQ.map(
    item => `### ${item.question}\n\n${item.answer}`,
).join('\n\n')

const couponApiFaq = COUPON_API_FAQ.map(
    item => `### ${item.question}\n\n${item.answer}`,
).join('\n\n')

const comparisonSources = comparisonSourceOrder()
    .map(id => {
        const source = COMPARISON_SOURCES[id]
        return `- ${source.title}, ${source.publisher}: ${source.url}`
    })
    .join('\n')

const LLMS_FULL_TXT = `# Caramel

> Caramel is a free, open-source, privacy-first browser extension that finds and
> applies coupon codes automatically at checkout. It does not sell browsing data
> and does not overwrite creators' affiliate commissions.

This is the full-length version of ${origin}/llms.txt.

## What Caramel is

- A browser extension for Chrome, Firefox, Microsoft Edge, and Safari.
- Free to use, with no paid tier and no account required to install.
- Open source (AGPL-3.0) under the DevinoSolutions organization:
  ${GITHUB_REPO_URL}
- Built and maintained by Devino Solutions (https://devino.ca) together with
  community contributors.
- Positioned as an alternative to Honey for shoppers who care about privacy and
  about not hijacking creator commissions.

## How it works

1. You shop normally; Caramel detects a supported store's checkout page.
2. It looks up known coupon codes for that store from its own catalog.
3. ${HOW_CARAMEL_TRIES}
4. It reports whether a code worked so the catalog's rankings stay accurate.

## Browsers and install links

- Chrome — Chrome Web Store: ${CHROME_WEB_STORE_URL}
- Firefox — Firefox Add-ons: ${FIREFOX_ADDONS_URL}
- Microsoft Edge — Edge Add-ons: ${EDGE_ADDONS_URL}
- Safari — App Store: ${SAFARI_APP_STORE_URL}

## Frequently asked questions

${faqSection}

## Coupon extensions compared

Checked on ${formatComparisonDate(COMPARISON_CHECKED_ON)}. The page, with
numbered sources: ${origin}${COMPARISON_PATH}

${COMPARISON_SUMMARY}

${comparisonTable}

### What happened with Honey

${honeyTimeline}

${comparisonFaq}

### Sources for this comparison

${comparisonSources}

## The Honey extension, explained

The page, with numbered sources: ${origin}${HONEY_GUIDE_PATH}

${HONEY_GUIDE_SUMMARY}

${honeyGuideFaq}

## ${FIREFOX_GUIDE_BODY.heading}

The page, with numbered sources: ${origin}${FIREFOX_GUIDE_PATH}

${FIREFOX_GUIDE_BODY.summaryHoney} ${FIREFOX_GUIDE_BODY.summaryCaramel}

${FIREFOX_GUIDE_BODY.installNote}

${firefoxGuideSections}

${firefoxGuideFaq}

## ${CODE_REFUSED_BODY.heading}

The page, with its sources: ${origin}${CODE_REFUSED_PATH}

${CODE_REFUSED_BODY.summary}

${refusalReasons}

${codeRefusedFaq}

## ${COUPON_API_BODY.heading}

The page: ${origin}${COUPON_API_PATH}

${COUPON_API_BODY.summary}

${couponApiSections}

### ${COUPON_API_BODY.parametersHeading}

${couponApiParameters}

### ${COUPON_API_BODY.fieldsHeading}

${COUPON_API_ENVELOPE}

${couponApiFields}

${couponApiFaq}

## ${COUPON_MCP_BODY.heading}

The page: ${origin}${COUPON_MCP_PATH}

${COUPON_MCP_BODY.summary}

${couponMcpSections}

### ${COUPON_MCP_BODY.groupsHeading}

${couponMcpGroups}

### ${COUPON_MCP_BODY.toolsHeading}

${couponMcpTools}

${couponMcpFaq}

## ${COUPON_SAVINGS_BODY.heading}

The page: ${origin}${COUPON_SAVINGS_PATH}

${COUPON_SAVINGS_BODY.summary}

### ${COUPON_SAVINGS_BODY.placesHeading}

${couponSavingsPlaces}

${couponSavingsSections}

${couponSavingsFaq}

## ${COUPON_SUBMIT_BODY.heading}

The page: ${origin}${COUPON_SUBMIT_PATH}

${COUPON_SUBMIT_BODY.summary}

### ${COUPON_SUBMIT_BODY.placesHeading}

${couponSubmitChecks}

${couponSubmitSections}

${couponSubmitFaq}

## ${COUPON_BADGE_BODY.heading}

The page: ${origin}${COUPON_BADGE_PATH}

${COUPON_BADGE_BODY.summary}

### ${COUPON_BADGE_BODY.labelsHeading}

${couponBadgeLabels}

${couponBadgeSections}

${couponBadgeFaq}

## ${STORE_REQUEST_BODY.heading}

The page: ${origin}${STORE_REQUEST_PATH}

${STORE_REQUEST_BODY.summary}

### ${STORE_REQUEST_BODY.checksHeading}

${storeRequestChecks}

${storeRequestSections}

${storeRequestFaq}

## Key pages

- [Home](${origin}/): what Caramel is and how it works.
- [Pricing](${origin}/pricing): the plan structure — Caramel is free.
- [Docs](${origin}${DOCS_PATH}): the documentation hub: install, how codes are
  found and tested, privacy, support and the machine-readable resources.
- [Coupon extensions compared](${origin}${COMPARISON_PATH}): Caramel next to
  Honey, Capital One Shopping, SimplyCodes, Rakuten and Coupert.
- [The Honey extension, explained](${origin}${HONEY_GUIDE_PATH}): what PayPal
  Honey does, how it makes money, the controversy and lawsuit, and how Caramel
  differs.
- [Coupon extension for Firefox](${origin}${FIREFOX_GUIDE_PATH}): Caramel in
  Firefox on a computer and on Android, for people who used Honey there, which
  PayPal ended on December 30, 2026.
- [Coupon code not working?](${origin}${CODE_REFUSED_PATH}): what the exact
  message at a checkout means when it refuses a code, and what to change.
- [Coupon code API](${origin}${COUPON_API_PATH}): the public coupon API for
  developers: parameters, response fields, rate limits and errors.
- [Coupon MCP server](${origin}${COUPON_MCP_PATH}): connect an AI app to
  Caramel's MCP server: sign-in, permission groups, lookup tools, trust labels.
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
- [Coupons](${origin}/coupons): browse the full coupon catalog.
- [Store coupon pages](${origin}/coupons/amazon.com): per-store codes, one page
  per store domain, e.g. /coupons/amazon.com or /coupons/nike.com.
- [Supported stores](${origin}/supported-stores): which stores Caramel can
  auto-apply codes on.
- [Sources](${origin}/sources): the transparency page listing where Caramel's
  coupon codes come from.
- [Privacy policy](${origin}/privacy): what data Caramel does and does not
  collect.
- [Support](${origin}/support): contact the team.

## Privacy summary

Caramel never sells personal information and shares it only with the service
providers named in its privacy policy, and ships no ads and no third-party
trackers. The extension talks only to Caramel's own servers: at
checkout on a supported store it fetches coupon codes for that store's domain,
sends page and cart context (page title and item names — never payment
details) so the right category of codes is chosen, and reports whether a code
worked. Settings and the optional sign-in are kept in the browser's extension
storage. The full policy is at ${origin}/privacy.

## Community

- GitHub: ${GITHUB_REPO_URL}
- Discord: ${DISCORD_INVITE_URL}
`

export function GET(): Response {
    return new Response(LLMS_FULL_TXT, {
        headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, max-age=3600',
        },
    })
}
