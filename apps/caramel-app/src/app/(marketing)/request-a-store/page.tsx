import InstallCallout from '@/components/growth/InstallCallout'
import { BASE_URL } from '@/lib/env.client'
import { faqPageJsonLd, jsonLdString } from '@/lib/jsonLd'
import { ogCardMeta } from '@/lib/og/ogCards'
import { COUPON_SUBMIT_PATH } from '@/lib/seo/couponSubmitGuide'
import { formatComparisonDate } from '@/lib/seo/extensionComparison'
import { GUIDE_BODY } from '@/lib/seo/guidePageCopy'
import {
    STORE_REQUEST_BODY,
    STORE_REQUEST_CHECKED_ON,
    STORE_REQUEST_CHECKS,
    STORE_REQUEST_FAQ,
    STORE_REQUEST_PATH,
    STORE_REQUEST_SECTIONS,
} from '@/lib/seo/storeRequestGuide'
import type { Metadata } from 'next'
import Link from 'next/link'

// How a shopper asks Caramel to support a store it does not cover, what the
// form checks and what is saved (content and its sources: storeRequestGuide.ts).
// A server component with no catalog read, so it prerenders: every section and
// answer is in the HTML, and the FAQPage JSON-LD is built from the visible
// questions.

const origin = BASE_URL.replace(/\/+$/, '')
const canonical = `${origin}${STORE_REQUEST_PATH}`
const checkedOn = formatComparisonDate(STORE_REQUEST_CHECKED_ON)

const title = 'Request a Store on Caramel: How Store Requests Work'
const description =
    'Ask Caramel to add a store: where the Request Support form is, which addresses it accepts, what is saved, the limits and how to take details off a request.'
const card = ogCardMeta('request-a-store')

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
        { '@type': 'ListItem', position: 2, name: 'Request a store' },
    ],
}

const sectionHeading =
    'mb-4 text-2xl font-bold tracking-tight text-gray-900 dark:text-white'
const bodyText = 'leading-relaxed text-gray-700 dark:text-gray-300'
const inlineLink = 'font-semibold text-caramel hover:underline'
const cell =
    'border-b border-gray-200 px-3 py-2 align-top text-sm dark:border-white/10'

function ChecksTable() {
    return (
        <table className="w-full border-collapse text-left">
            <caption className="sr-only">
                {STORE_REQUEST_BODY.checksHeading}
            </caption>
            <thead>
                <tr>
                    <th scope="col" className={`${cell} font-semibold`}>
                        {STORE_REQUEST_BODY.checksLabels.name}
                    </th>
                    <th scope="col" className={`${cell} font-semibold`}>
                        {STORE_REQUEST_BODY.checksLabels.meaning}
                    </th>
                </tr>
            </thead>
            <tbody>
                {STORE_REQUEST_CHECKS.map(row => (
                    <tr key={row.name}>
                        <th scope="row" className={`${cell} font-medium`}>
                            {row.name}
                        </th>
                        <td className={`${cell} ${bodyText}`}>{row.meaning}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    )
}

export default function RequestAStorePage() {
    return (
        <main className="dark:bg-darkBg relative min-h-screen px-6 pb-24 pt-32 lg:px-8">
            <article className="mx-auto max-w-4xl">
                <header className="pb-10">
                    <h1 className="mb-4 text-4xl font-extrabold tracking-tight text-gray-900 md:text-3xl dark:text-white">
                        {STORE_REQUEST_BODY.heading}
                    </h1>
                    <p className={`${bodyText} text-lg`}>
                        {STORE_REQUEST_BODY.summary}
                    </p>
                </header>

                <nav aria-labelledby="request-jump-heading" className="pb-12">
                    <h2 id="request-jump-heading" className={sectionHeading}>
                        {STORE_REQUEST_BODY.jumpHeading}
                    </h2>
                    <ul className="grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-1">
                        {STORE_REQUEST_SECTIONS.map(section => (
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

                <section
                    aria-labelledby="request-checks-heading"
                    className="pb-10"
                >
                    <h2 id="request-checks-heading" className={sectionHeading}>
                        {STORE_REQUEST_BODY.checksHeading}
                    </h2>
                    <ChecksTable />
                </section>

                {STORE_REQUEST_SECTIONS.map(section => (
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
                    </section>
                ))}

                <div className="pb-12">
                    <InstallCallout
                        placement="store_request_guide"
                        lead={STORE_REQUEST_BODY.installLead}
                        body={STORE_REQUEST_BODY.installBody}
                    />
                </div>

                <section
                    aria-labelledby="request-faq-heading"
                    className="pb-12"
                >
                    <h2 id="request-faq-heading" className={sectionHeading}>
                        {STORE_REQUEST_BODY.faqHeading}
                    </h2>
                    <div className="space-y-6">
                        {STORE_REQUEST_FAQ.map(item => (
                            <div key={item.question}>
                                <h3 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                                    {item.question}
                                </h3>
                                <p className={bodyText}>{item.answer}</p>
                            </div>
                        ))}
                    </div>
                    <p className={`${bodyText} mt-6`}>
                        {STORE_REQUEST_BODY.onwardBefore}
                        <Link href={COUPON_SUBMIT_PATH} className={inlineLink}>
                            {STORE_REQUEST_BODY.submitLink}
                        </Link>
                        {STORE_REQUEST_BODY.onwardBetween}
                        <Link href="/supported-stores" className={inlineLink}>
                            {STORE_REQUEST_BODY.storesLink}
                        </Link>
                        {STORE_REQUEST_BODY.onwardAfter}
                    </p>
                    <p className="mt-6 text-sm text-gray-600 dark:text-gray-400">
                        {GUIDE_BODY.checkedOn}{' '}
                        <time dateTime={STORE_REQUEST_CHECKED_ON.toISOString()}>
                            {checkedOn}
                        </time>
                        {STORE_REQUEST_BODY.checkedNote}
                    </p>
                </section>
            </article>
            <script
                type="application/ld+json"
                suppressHydrationWarning
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(faqPageJsonLd(STORE_REQUEST_FAQ)),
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
