import InstallCallout from '@/components/growth/InstallCallout'
import { AGENT_SETUP_PATH } from '@/lib/agentSetup/agentSetup.config'
import { BASE_URL } from '@/lib/env.client'
import { faqPageJsonLd, jsonLdString } from '@/lib/jsonLd'
import { ogCardMeta } from '@/lib/og/ogCards'
import { COUPON_API_PATH } from '@/lib/seo/couponApiGuide'
import {
    COUPON_MCP_BODY,
    COUPON_MCP_CHECKED_ON,
    COUPON_MCP_FAQ,
    COUPON_MCP_GROUPS,
    COUPON_MCP_PATH,
    COUPON_MCP_SECTIONS,
    COUPON_MCP_TOOLS,
} from '@/lib/seo/couponMcpGuide'
import { formatComparisonDate } from '@/lib/seo/extensionComparison'
import { GUIDE_BODY } from '@/lib/seo/guidePageCopy'
import type { Metadata } from 'next'
import Link from 'next/link'

// Caramel's remote MCP server, for someone who wants to connect an AI app and
// know what it can do (content and its sources: couponMcpGuide.ts). A server
// component with no catalog read, so it prerenders: every section and answer is
// in the HTML, and the FAQPage JSON-LD is built from the visible questions.

const origin = BASE_URL.replace(/\/+$/, '')
const canonical = `${origin}${COUPON_MCP_PATH}`
const checkedOn = formatComparisonDate(COUPON_MCP_CHECKED_ON)

const title = 'Coupon Code MCP Server for Claude and ChatGPT | Caramel'
const description =
    "Connect Caramel's remote MCP server to Claude or ChatGPT to search coupon codes with trust labels. It needs a Caramel account, and you choose the permissions."
const card = ogCardMeta('coupon-mcp-server')

export const metadata: Metadata = {
    title,
    description,
    alternates: { canonical },
    robots: { index: true, follow: true },
    openGraph: {
        type: 'article',
        url: canonical,
        title,
        description,
        locale: 'en_US',
        siteName: 'Caramel',
        images: card.openGraph,
    },
    twitter: {
        card: 'summary_large_image',
        site: '@CaramelOfficial',
        title,
        description,
        images: card.twitter,
    },
    other: card.other,
}

const breadcrumbData = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: origin },
        { '@type': 'ListItem', position: 2, name: 'Coupon MCP server' },
    ],
}

const sectionHeading =
    'mb-4 text-2xl font-bold tracking-tight text-gray-900 dark:text-white'
const bodyText = 'leading-relaxed text-gray-700 dark:text-gray-300'
const inlineLink = 'font-semibold text-caramel hover:underline'
const codeBlock =
    'bg-darkBg mb-4 overflow-x-auto whitespace-pre-wrap break-words rounded-xl px-4 py-3 text-sm text-gray-100 ring-1 ring-white/10'
const cell =
    'border-b border-gray-200 px-3 py-2 align-top text-sm dark:border-white/10'

function ReferenceTable({
    caption,
    labels,
    rows,
}: {
    caption: string
    labels: { name: string; meaning: string }
    rows: ReadonlyArray<{ name: string; meaning: string }>
}) {
    return (
        <table className="w-full border-collapse text-left">
            <caption className="sr-only">{caption}</caption>
            <thead>
                <tr>
                    <th scope="col" className={`${cell} font-semibold`}>
                        {labels.name}
                    </th>
                    <th scope="col" className={`${cell} font-semibold`}>
                        {labels.meaning}
                    </th>
                </tr>
            </thead>
            <tbody>
                {rows.map(row => (
                    <tr key={row.name}>
                        <th
                            scope="row"
                            className={`${cell} font-mono font-medium`}
                        >
                            {row.name}
                        </th>
                        <td className={`${cell} ${bodyText}`}>{row.meaning}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    )
}

export default function CouponMcpServerPage() {
    return (
        <main className="dark:bg-darkBg relative min-h-screen px-6 pb-24 pt-32 lg:px-8">
            <article className="mx-auto max-w-4xl">
                <header className="pb-10">
                    <h1 className="mb-4 text-4xl font-extrabold tracking-tight text-gray-900 md:text-3xl dark:text-white">
                        {COUPON_MCP_BODY.heading}
                    </h1>
                    <p className={`${bodyText} text-lg`}>
                        {COUPON_MCP_BODY.summary}
                    </p>
                </header>

                <nav aria-labelledby="mcp-jump-heading" className="pb-12">
                    <h2 id="mcp-jump-heading" className={sectionHeading}>
                        {COUPON_MCP_BODY.jumpHeading}
                    </h2>
                    <ul className="grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-1">
                        {COUPON_MCP_SECTIONS.map(section => (
                            <li key={section.id}>
                                <a
                                    href={`#${section.id}`}
                                    className={inlineLink}
                                >
                                    {section.heading}
                                </a>
                            </li>
                        ))}
                    </ul>
                </nav>

                {COUPON_MCP_SECTIONS.map(section => (
                    <section
                        key={section.id}
                        id={section.id}
                        aria-labelledby={`${section.id}-heading`}
                        className="scroll-mt-28 pb-10"
                    >
                        <h2
                            id={`${section.id}-heading`}
                            className={sectionHeading}
                        >
                            {section.heading}
                        </h2>
                        {section.paragraphs.map(paragraph => (
                            <p key={paragraph} className={`${bodyText} mb-4`}>
                                {paragraph}
                            </p>
                        ))}
                        {section.code ? (
                            <pre className={codeBlock}>
                                <code>{section.code}</code>
                            </pre>
                        ) : null}
                        {section.id === 'permissions' ? (
                            <div className="pt-4">
                                <h3 className="mb-2 text-lg font-semibold text-gray-900 dark:text-white">
                                    {COUPON_MCP_BODY.groupsHeading}
                                </h3>
                                <ReferenceTable
                                    caption={COUPON_MCP_BODY.groupsHeading}
                                    labels={COUPON_MCP_BODY.groupsLabels}
                                    rows={COUPON_MCP_GROUPS}
                                />
                            </div>
                        ) : null}
                        {section.id === 'look-up-codes' ? (
                            <div className="pt-4">
                                <h3 className="mb-2 text-lg font-semibold text-gray-900 dark:text-white">
                                    {COUPON_MCP_BODY.toolsHeading}
                                </h3>
                                <ReferenceTable
                                    caption={COUPON_MCP_BODY.toolsHeading}
                                    labels={COUPON_MCP_BODY.toolsLabels}
                                    rows={COUPON_MCP_TOOLS}
                                />
                            </div>
                        ) : null}
                    </section>
                ))}

                <div className="pb-12">
                    <InstallCallout
                        placement="coupon_mcp_guide"
                        lead={COUPON_MCP_BODY.installLead}
                        body={COUPON_MCP_BODY.installBody}
                    />
                </div>

                <section aria-labelledby="mcp-faq-heading" className="pb-12">
                    <h2 id="mcp-faq-heading" className={sectionHeading}>
                        {COUPON_MCP_BODY.faqHeading}
                    </h2>
                    <div className="space-y-6">
                        {COUPON_MCP_FAQ.map(item => (
                            <div key={item.question}>
                                <h3 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                                    {item.question}
                                </h3>
                                <p className={bodyText}>{item.answer}</p>
                            </div>
                        ))}
                    </div>
                    <p className={`${bodyText} mt-6`}>
                        {COUPON_MCP_BODY.onwardBefore}
                        <Link href={COUPON_API_PATH} className={inlineLink}>
                            {COUPON_MCP_BODY.apiLink}
                        </Link>
                        {COUPON_MCP_BODY.onwardBetween}
                        <Link href={AGENT_SETUP_PATH} className={inlineLink}>
                            {COUPON_MCP_BODY.agentLink}
                        </Link>
                        {COUPON_MCP_BODY.onwardAfter}
                    </p>
                    <p className="mt-6 text-sm text-gray-600 dark:text-gray-400">
                        {GUIDE_BODY.checkedOn}{' '}
                        <time dateTime={COUPON_MCP_CHECKED_ON.toISOString()}>
                            {checkedOn}
                        </time>
                        {COUPON_MCP_BODY.checkedNote}
                    </p>
                </section>
            </article>
            <script
                type="application/ld+json"
                suppressHydrationWarning
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(faqPageJsonLd(COUPON_MCP_FAQ)),
                }}
            />
            <script
                type="application/ld+json"
                suppressHydrationWarning
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(breadcrumbData),
                }}
            />
        </main>
    )
}
