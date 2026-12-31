import InstallCallout from '@/components/growth/InstallCallout'
import SourceRefList, { SourceList } from '@/components/seo/SourceRefs'
import { BASE_URL } from '@/lib/env.client'
import { faqPageJsonLd, jsonLdString } from '@/lib/jsonLd'
import { ogCardMeta } from '@/lib/og/ogCards'
import {
    COMPARISON_CHECKED_ON,
    COMPARISON_PATH,
    HONEY_TIMELINE,
    formatComparisonDate,
    type ComparisonSourceId,
} from '@/lib/seo/extensionComparison'
import { FIREFOX_GUIDE_PATH } from '@/lib/seo/firefoxExtensionGuide'
import { GUIDE_BODY, HONEY_GUIDE_BODY } from '@/lib/seo/guidePageCopy'
import {
    CARAMEL_ROW,
    HONEY_GUIDE_FAQ,
    HONEY_GUIDE_PATH,
    HONEY_GUIDE_SUMMARY,
    HONEY_GUIDE_SUMMARY_SOURCES,
    HONEY_ROW,
    HONEY_VS_CARAMEL,
    honeyGuideSourceOrder,
} from '@/lib/seo/honeyExtensionGuide'
import type { Metadata } from 'next'
import Link from 'next/link'

// The Honey extension, explained (why it exists, and why it states nothing
// about Honey that /compare/coupon-extensions does not: honeyExtensionGuide.ts).
// A server component with no catalog read, so it prerenders: every answer and
// source is in the HTML an answer engine fetches, and the FAQPage JSON-LD is
// built from the same HONEY_GUIDE_FAQ array as the visible questions.

const origin = BASE_URL.replace(/\/+$/, '')
const canonical = `${origin}${HONEY_GUIDE_PATH}`
const checkedOn = formatComparisonDate(COMPARISON_CHECKED_ON)
const year = COMPARISON_CHECKED_ON.getUTCFullYear()

const title = `Honey Extension in ${year}: What Changed and the Controversy Explained | Caramel`
const description = `What PayPal's Honey extension does, how it makes money, the affiliate-link controversy and lawsuit, and how Caramel differs. Every claim sourced.`
const card = ogCardMeta('honey-extension')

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

const sourceOrder = honeyGuideSourceOrder()

function PageSourceRefs({ ids }: { ids: ReadonlyArray<ComparisonSourceId> }) {
    return <SourceRefList ids={ids} order={sourceOrder} />
}

const sectionHeading =
    'mb-4 text-2xl font-bold tracking-tight text-gray-900 dark:text-white'
const bodyText = 'leading-relaxed text-gray-700 dark:text-gray-300'
const inlineLink = 'font-semibold text-caramel hover:underline'

export default function HoneyExtensionPage() {
    const breadcrumbData = {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: origin },
            {
                '@type': 'ListItem',
                position: 2,
                name: 'The Honey extension, explained',
            },
        ],
    }

    return (
        <main className="dark:bg-darkBg relative min-h-screen px-6 pb-24 pt-32 lg:px-8">
            <article className="mx-auto max-w-4xl">
                <header className="pb-10">
                    <h1 className="mb-4 text-4xl font-extrabold tracking-tight text-gray-900 md:text-3xl dark:text-white">
                        {HONEY_GUIDE_BODY.heading(year)}
                    </h1>
                    <p className={`${bodyText} text-lg`}>
                        {HONEY_GUIDE_SUMMARY}
                        <PageSourceRefs ids={HONEY_GUIDE_SUMMARY_SOURCES} />
                    </p>
                    <p className="mt-4 text-sm text-gray-600 dark:text-gray-400">
                        {GUIDE_BODY.checkedOn}{' '}
                        <time dateTime={COMPARISON_CHECKED_ON.toISOString()}>
                            {checkedOn}
                        </time>
                        {HONEY_GUIDE_BODY.sourceNote}
                    </p>
                </header>

                <section
                    aria-labelledby="honey-vs-caramel-heading"
                    className="pb-12"
                >
                    <h2
                        id="honey-vs-caramel-heading"
                        className={sectionHeading}
                    >
                        {HONEY_GUIDE_BODY.tableHeading}
                    </h2>
                    {/* On a phone a row is its name, then the two answers side by side
                        under the header: as a table that slides sideways, the
                        Caramel column was off the screen. The roles are written
                        out because display: grid takes a table's own away. */}
                    <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-white/10">
                        <table
                            role="table"
                            className="w-full min-w-[36rem] border-collapse text-left text-sm sm:block sm:min-w-0"
                        >
                            <caption className="sr-only">
                                Honey and Caramel compared on maker, price,
                                revenue, rewards, account, browsers and source
                                code, as checked on {checkedOn}
                            </caption>
                            <thead
                                role="rowgroup"
                                className="dark:bg-darkSurface bg-gray-50 text-gray-900 sm:block dark:text-white"
                            >
                                <tr
                                    role="row"
                                    className="sm:grid sm:grid-cols-2"
                                >
                                    <th
                                        role="columnheader"
                                        scope="col"
                                        className="px-4 py-3 sm:sr-only"
                                    >
                                        <span className="sr-only">
                                            Compared on
                                        </span>
                                    </th>
                                    <th
                                        role="columnheader"
                                        scope="col"
                                        className="px-4 py-3"
                                    >
                                        Honey
                                        <PageSourceRefs
                                            ids={HONEY_ROW.sources}
                                        />
                                    </th>
                                    <th
                                        role="columnheader"
                                        scope="col"
                                        className="px-4 py-3"
                                    >
                                        Caramel
                                        <PageSourceRefs
                                            ids={CARAMEL_ROW.sources}
                                        />
                                    </th>
                                </tr>
                            </thead>
                            <tbody
                                role="rowgroup"
                                className="divide-y divide-gray-200 text-gray-700 sm:block dark:divide-white/10 dark:text-gray-300"
                            >
                                {HONEY_VS_CARAMEL.map(row => (
                                    <tr
                                        key={row.label}
                                        role="row"
                                        className="align-top sm:grid sm:grid-cols-2"
                                    >
                                        <th
                                            role="rowheader"
                                            scope="row"
                                            className="px-4 py-3 font-semibold text-gray-900 sm:col-span-2 sm:pb-0 dark:text-white"
                                        >
                                            {row.label}
                                        </th>
                                        <td
                                            role="cell"
                                            className="min-w-0 break-words px-4 py-3"
                                        >
                                            {row.honey}
                                        </td>
                                        <td
                                            role="cell"
                                            className="min-w-0 break-words px-4 py-3"
                                        >
                                            {row.caramel}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <InstallCallout
                        placement="honey_extension"
                        lead={HONEY_GUIDE_BODY.installLead}
                        body={GUIDE_BODY.installBody}
                    />
                </section>

                <section
                    aria-labelledby="honey-timeline-heading"
                    className="pb-12"
                >
                    <h2 id="honey-timeline-heading" className={sectionHeading}>
                        {GUIDE_BODY.timelineHeading}
                    </h2>
                    <ol className="border-caramel/30 space-y-4 border-l-2 pl-6">
                        {HONEY_TIMELINE.map(event => (
                            <li key={`${event.date}-${event.text}`}>
                                <time
                                    dateTime={event.date}
                                    className="text-caramel block text-sm font-semibold"
                                >
                                    {formatComparisonDate(
                                        new Date(`${event.date}T00:00:00Z`),
                                    )}
                                </time>
                                <p className={bodyText}>
                                    {event.text}
                                    <PageSourceRefs ids={event.sources} />
                                </p>
                            </li>
                        ))}
                    </ol>
                </section>

                <section aria-labelledby="honey-faq-heading" className="pb-12">
                    <h2 id="honey-faq-heading" className={sectionHeading}>
                        {HONEY_GUIDE_BODY.faqHeading}
                    </h2>
                    <div className="space-y-6">
                        {HONEY_GUIDE_FAQ.map(item => (
                            <div key={item.question}>
                                <h3 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                                    {item.question}
                                </h3>
                                <p className={bodyText}>{item.answer}</p>
                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                    {GUIDE_BODY.sourcesHeading}
                                    <PageSourceRefs ids={item.sources} />
                                </p>
                            </div>
                        ))}
                    </div>
                    <p className={`${bodyText} mt-6`}>
                        {HONEY_GUIDE_BODY.onwardBefore}
                        <Link href="/" className={inlineLink}>
                            {HONEY_GUIDE_BODY.homeLink}
                        </Link>
                        {HONEY_GUIDE_BODY.onwardBetween}
                        <Link href={COMPARISON_PATH} className={inlineLink}>
                            {HONEY_GUIDE_BODY.comparisonLink}
                        </Link>
                        {HONEY_GUIDE_BODY.onwardAfter}
                    </p>
                    <p className={`${bodyText} mt-4`}>
                        {GUIDE_BODY.firefoxBefore}
                        <Link
                            href={FIREFOX_GUIDE_PATH}
                            className="text-caramel font-semibold hover:underline"
                        >
                            {GUIDE_BODY.firefoxLink}
                        </Link>
                        .
                    </p>
                </section>

                <section aria-labelledby="honey-sources-heading">
                    <h2 id="honey-sources-heading" className={sectionHeading}>
                        {GUIDE_BODY.sourcesHeading}
                    </h2>
                    <SourceList order={sourceOrder} />
                </section>
            </article>
            <script
                type="application/ld+json"
                suppressHydrationWarning
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(faqPageJsonLd(HONEY_GUIDE_FAQ)),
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
