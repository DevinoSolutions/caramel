import InstallCallout from '@/components/growth/InstallCallout'
import SourceRefList, { SourceList } from '@/components/seo/SourceRefs'
import { BASE_URL } from '@/lib/env.client'
import { faqPageJsonLd, jsonLdString } from '@/lib/jsonLd'
import { ogCardMeta } from '@/lib/og/ogCards'
import {
    COMPARED_EXTENSIONS,
    COMPARISON_CHECKED_ON,
    COMPARISON_FAQ,
    COMPARISON_PATH,
    COMPARISON_PICKS,
    COMPARISON_SUMMARY,
    HONEY_TIMELINE,
    comparisonSourceOrder,
    formatComparisonDate,
    type ComparisonSourceId,
} from '@/lib/seo/extensionComparison'
import { FIREFOX_GUIDE_PATH } from '@/lib/seo/firefoxExtensionGuide'
import { COMPARISON_BODY, GUIDE_BODY } from '@/lib/seo/guidePageCopy'
import { HONEY_GUIDE_PATH } from '@/lib/seo/honeyExtensionGuide'
import type { Metadata } from 'next'
import Link from 'next/link'

// The coupon-extension comparison (why it exists, and its claim-integrity
// rules: src/lib/seo/extensionComparison.ts). A server component with no
// catalog read, so it prerenders: every table cell, answer and source is in
// the HTML an answer engine fetches. The FAQPage JSON-LD is built from the
// same COMPARISON_FAQ array as the visible questions.

/** A plain table cell; on narrow screens a block under its column's name.
 *  Every size here means "up to this width" (styles/globals.css). */
const STACKED_CELL =
    'px-4 py-3 lg:mt-3 lg:block lg:p-0 lg:before:block lg:before:text-xs lg:before:text-gray-500 lg:before:content-[attr(data-label)] dark:lg:before:text-gray-400'

const origin = BASE_URL.replace(/\/+$/, '')
const canonical = `${origin}${COMPARISON_PATH}`
const checkedOn = formatComparisonDate(COMPARISON_CHECKED_ON)
const year = COMPARISON_CHECKED_ON.getUTCFullYear()

const title = `Best Coupon Extensions ${year}: Honey vs SimplyCodes | Caramel`
const description = `Honey, Capital One Shopping, SimplyCodes, Rakuten, Coupert and Caramel compared on price, business model, rewards and browsers. Checked ${checkedOn}.`
const card = ogCardMeta('compare__coupon-extensions')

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

const sourceOrder = comparisonSourceOrder()

function PageSourceRefs({ ids }: { ids: ReadonlyArray<ComparisonSourceId> }) {
    return <SourceRefList ids={ids} order={sourceOrder} />
}

const sectionHeading =
    'mb-4 text-2xl font-bold tracking-tight text-gray-900 dark:text-white'
const bodyText = 'leading-relaxed text-gray-700 dark:text-gray-300'

export default function CompareCouponExtensionsPage() {
    const breadcrumbData = {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: origin },
            {
                '@type': 'ListItem',
                position: 2,
                name: 'Coupon extensions compared',
            },
        ],
    }

    return (
        <main className="dark:bg-darkBg relative min-h-screen px-6 pb-24 pt-32 lg:px-8">
            <article className="mx-auto max-w-5xl">
                <header className="pb-10">
                    <h1 className="mb-4 text-4xl font-extrabold tracking-tight text-gray-900 md:text-3xl dark:text-white">
                        {COMPARISON_BODY.heading}
                    </h1>
                    <p className={`${bodyText} text-lg`}>
                        {COMPARISON_SUMMARY}
                    </p>
                    <p className="mt-4 text-sm text-gray-600 dark:text-gray-400">
                        {GUIDE_BODY.checkedOn}{' '}
                        <time dateTime={COMPARISON_CHECKED_ON.toISOString()}>
                            {checkedOn}
                        </time>
                        {COMPARISON_BODY.sourceNote}
                    </p>
                </header>

                <section
                    aria-labelledby="compare-table-heading"
                    className="pb-12"
                >
                    <h2 id="compare-table-heading" className={sectionHeading}>
                        {COMPARISON_BODY.tableHeading}
                    </h2>
                    {/* On narrow screens each row is a block and every answer carries its
                        column's name: as a table that slides sideways, a phone
                        showed one column and a half. The roles are written out
                        because display: block takes a table's own away. */}
                    <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-white/10">
                        <table
                            role="table"
                            className="w-full min-w-[56rem] border-collapse text-left text-sm lg:block lg:min-w-0"
                        >
                            <caption className="sr-only">
                                Coupon extensions compared on price, revenue,
                                rewards, account, browsers, source code and
                                sources, as checked on {checkedOn}
                            </caption>
                            <thead
                                role="rowgroup"
                                className="dark:bg-darkSurface bg-gray-50 text-gray-900 lg:sr-only dark:text-white"
                            >
                                <tr role="row">
                                    <th
                                        role="columnheader"
                                        scope="col"
                                        className="px-4 py-3"
                                    >
                                        {COMPARISON_BODY.tableLabels.name}
                                    </th>
                                    <th
                                        role="columnheader"
                                        scope="col"
                                        className="px-4 py-3"
                                    >
                                        {COMPARISON_BODY.tableLabels.price}
                                    </th>
                                    <th
                                        role="columnheader"
                                        scope="col"
                                        className="px-4 py-3"
                                    >
                                        {COMPARISON_BODY.tableLabels.revenue}
                                    </th>
                                    <th
                                        role="columnheader"
                                        scope="col"
                                        className="px-4 py-3"
                                    >
                                        {COMPARISON_BODY.tableLabels.rewards}
                                    </th>
                                    <th
                                        role="columnheader"
                                        scope="col"
                                        className="px-4 py-3"
                                    >
                                        {COMPARISON_BODY.tableLabels.account}
                                    </th>
                                    <th
                                        role="columnheader"
                                        scope="col"
                                        className="px-4 py-3"
                                    >
                                        {COMPARISON_BODY.tableLabels.browsers}
                                    </th>
                                    <th
                                        role="columnheader"
                                        scope="col"
                                        className="px-4 py-3"
                                    >
                                        {COMPARISON_BODY.tableLabels.sourceCode}
                                    </th>
                                    <th
                                        role="columnheader"
                                        scope="col"
                                        className="px-4 py-3"
                                    >
                                        {GUIDE_BODY.sourcesHeading}
                                    </th>
                                </tr>
                            </thead>
                            <tbody
                                role="rowgroup"
                                className="divide-y divide-gray-200 text-gray-700 lg:block dark:divide-white/10 dark:text-gray-300"
                            >
                                {COMPARED_EXTENSIONS.map(row => (
                                    <tr
                                        key={row.name}
                                        role="row"
                                        className="align-top lg:block lg:p-4"
                                    >
                                        <th
                                            role="rowheader"
                                            scope="row"
                                            className="px-4 py-3 font-semibold text-gray-900 lg:block lg:p-0 lg:text-base dark:text-white"
                                        >
                                            {row.name}
                                            <span className="block text-xs font-normal text-gray-500 dark:text-gray-400">
                                                {row.maker}
                                            </span>
                                        </th>
                                        <td
                                            role="cell"
                                            data-label={
                                                COMPARISON_BODY.tableLabels
                                                    .price
                                            }
                                            className={STACKED_CELL}
                                        >
                                            {row.price}
                                        </td>
                                        <td
                                            role="cell"
                                            data-label={
                                                COMPARISON_BODY.tableLabels
                                                    .revenue
                                            }
                                            className={STACKED_CELL}
                                        >
                                            {row.revenue}
                                        </td>
                                        <td
                                            role="cell"
                                            data-label={
                                                COMPARISON_BODY.tableLabels
                                                    .rewards
                                            }
                                            className={STACKED_CELL}
                                        >
                                            {row.rewards}
                                        </td>
                                        <td
                                            role="cell"
                                            data-label={
                                                COMPARISON_BODY.tableLabels
                                                    .account
                                            }
                                            className={STACKED_CELL}
                                        >
                                            {row.account}
                                        </td>
                                        <td
                                            role="cell"
                                            data-label={
                                                COMPARISON_BODY.tableLabels
                                                    .browsers
                                            }
                                            className={STACKED_CELL}
                                        >
                                            {row.browsers}
                                        </td>
                                        <td
                                            role="cell"
                                            data-label={
                                                COMPARISON_BODY.tableLabels
                                                    .sourceCode
                                            }
                                            className={STACKED_CELL}
                                        >
                                            {row.sourceCode}
                                        </td>
                                        <td
                                            role="cell"
                                            data-label={
                                                GUIDE_BODY.sourcesHeading
                                            }
                                            className={STACKED_CELL}
                                        >
                                            <PageSourceRefs ids={row.sources} />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </section>

                <section
                    aria-labelledby="compare-picks-heading"
                    className="pb-12"
                >
                    <h2 id="compare-picks-heading" className={sectionHeading}>
                        {COMPARISON_BODY.picksHeading}
                    </h2>
                    <dl className="space-y-4">
                        {COMPARISON_PICKS.map(pick => (
                            <div key={pick.need}>
                                <dt className="font-semibold text-gray-900 dark:text-white">
                                    {pick.need}
                                </dt>
                                <dd className={bodyText}>{pick.answer}</dd>
                            </div>
                        ))}
                    </dl>
                    <InstallCallout
                        placement="compare_extensions"
                        lead={COMPARISON_BODY.installLead}
                        body={GUIDE_BODY.installBody}
                    />
                </section>

                <section
                    aria-labelledby="compare-honey-heading"
                    className="pb-12"
                >
                    <h2 id="compare-honey-heading" className={sectionHeading}>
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
                    <p className={`${bodyText} mt-6`}>
                        {COMPARISON_BODY.honeyBefore}
                        <Link
                            href={HONEY_GUIDE_PATH}
                            className="text-caramel font-semibold hover:underline"
                        >
                            {COMPARISON_BODY.honeyLink}
                        </Link>
                        .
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

                <section
                    aria-labelledby="compare-faq-heading"
                    className="pb-12"
                >
                    <h2 id="compare-faq-heading" className={sectionHeading}>
                        {COMPARISON_BODY.faqHeading}
                    </h2>
                    <div className="space-y-6">
                        {COMPARISON_FAQ.map(item => (
                            <div key={item.question}>
                                <h3 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                                    {item.question}
                                </h3>
                                <p className={bodyText}>{item.answer}</p>
                            </div>
                        ))}
                    </div>
                    <p className={`${bodyText} mt-6`}>
                        {COMPARISON_BODY.onwardBefore}
                        <Link
                            href="/faq"
                            className="text-caramel font-semibold hover:underline"
                        >
                            {COMPARISON_BODY.faqLink}
                        </Link>
                        {COMPARISON_BODY.onwardBetween}
                        <Link
                            href="/coupons/stores"
                            className="text-caramel font-semibold hover:underline"
                        >
                            {COMPARISON_BODY.directoryLink}
                        </Link>
                        .
                    </p>
                </section>

                <section aria-labelledby="compare-sources-heading">
                    <h2 id="compare-sources-heading" className={sectionHeading}>
                        {GUIDE_BODY.sourcesHeading}
                    </h2>
                    <SourceList order={sourceOrder} />
                </section>
            </article>
            <script
                type="application/ld+json"
                suppressHydrationWarning
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(faqPageJsonLd(COMPARISON_FAQ)),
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
