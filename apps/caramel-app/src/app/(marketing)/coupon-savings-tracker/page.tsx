import InstallCallout from '@/components/growth/InstallCallout'
import { BASE_URL } from '@/lib/env.client'
import { faqPageJsonLd, jsonLdString } from '@/lib/jsonLd'
import { DOCS_PATH } from '@/lib/marketing/docsContent'
import { ogCardMeta } from '@/lib/og/ogCards'
import { CODE_REFUSED_PATH } from '@/lib/seo/codeRefusedGuide'
import {
    COUPON_SAVINGS_BODY,
    COUPON_SAVINGS_CHECKED_ON,
    COUPON_SAVINGS_FAQ,
    COUPON_SAVINGS_PATH,
    COUPON_SAVINGS_PLACES,
    COUPON_SAVINGS_SECTIONS,
} from '@/lib/seo/couponSavingsGuide'
import { formatComparisonDate } from '@/lib/seo/extensionComparison'
import { GUIDE_BODY } from '@/lib/seo/guidePageCopy'
import type { Metadata } from 'next'
import Link from 'next/link'

// How Caramel adds up what its codes saved a shopper, where the total is shown
// and what sync uploads (content and its sources: couponSavingsGuide.ts). A
// server component with no catalog read, so it prerenders: every section and
// answer is in the HTML, and the FAQPage JSON-LD is built from the visible
// questions.

const origin = BASE_URL.replace(/\/+$/, '')
const canonical = `${origin}${COUPON_SAVINGS_PATH}`
const checkedOn = formatComparisonDate(COUPON_SAVINGS_CHECKED_ON)

const title = 'Coupon Savings Tracker: See What Your Codes Saved | Caramel'
const description =
    'Caramel adds up what its coupon codes saved you: a total in the extension popup, and on your profile if you sign in and switch on Sync my savings.'
const card = ogCardMeta('coupon-savings-tracker')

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
        { '@type': 'ListItem', position: 2, name: 'Coupon savings tracker' },
    ],
}

const sectionHeading =
    'mb-4 text-2xl font-bold tracking-tight text-gray-900 dark:text-white'
const bodyText = 'leading-relaxed text-gray-700 dark:text-gray-300'
const inlineLink = 'font-semibold text-caramel hover:underline'
const cell =
    'border-b border-gray-200 px-3 py-2 align-top text-sm dark:border-white/10'

function PlacesTable() {
    return (
        <table className="w-full border-collapse text-left">
            <caption className="sr-only">
                {COUPON_SAVINGS_BODY.placesHeading}
            </caption>
            <thead>
                <tr>
                    <th scope="col" className={`${cell} font-semibold`}>
                        {COUPON_SAVINGS_BODY.placesLabels.name}
                    </th>
                    <th scope="col" className={`${cell} font-semibold`}>
                        {COUPON_SAVINGS_BODY.placesLabels.meaning}
                    </th>
                </tr>
            </thead>
            <tbody>
                {COUPON_SAVINGS_PLACES.map(row => (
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

export default function CouponSavingsTrackerPage() {
    return (
        <main className="dark:bg-darkBg relative min-h-screen px-6 pb-24 pt-32 lg:px-8">
            <article className="mx-auto max-w-4xl">
                <header className="pb-10">
                    <h1 className="mb-4 text-4xl font-extrabold tracking-tight text-gray-900 md:text-3xl dark:text-white">
                        {COUPON_SAVINGS_BODY.heading}
                    </h1>
                    <p className={`${bodyText} text-lg`}>
                        {COUPON_SAVINGS_BODY.summary}
                    </p>
                </header>

                <nav aria-labelledby="savings-jump-heading" className="pb-12">
                    <h2 id="savings-jump-heading" className={sectionHeading}>
                        {COUPON_SAVINGS_BODY.jumpHeading}
                    </h2>
                    <ul className="grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-1">
                        {COUPON_SAVINGS_SECTIONS.map(section => (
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
                    aria-labelledby="savings-places-heading"
                    className="pb-10"
                >
                    <h2 id="savings-places-heading" className={sectionHeading}>
                        {COUPON_SAVINGS_BODY.placesHeading}
                    </h2>
                    <PlacesTable />
                </section>

                {COUPON_SAVINGS_SECTIONS.map(section => (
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
                        placement="coupon_savings_guide"
                        lead={COUPON_SAVINGS_BODY.installLead}
                        body={COUPON_SAVINGS_BODY.installBody}
                    />
                </div>

                <section
                    aria-labelledby="savings-faq-heading"
                    className="pb-12"
                >
                    <h2 id="savings-faq-heading" className={sectionHeading}>
                        {COUPON_SAVINGS_BODY.faqHeading}
                    </h2>
                    <div className="space-y-6">
                        {COUPON_SAVINGS_FAQ.map(item => (
                            <div key={item.question}>
                                <h3 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                                    {item.question}
                                </h3>
                                <p className={bodyText}>{item.answer}</p>
                            </div>
                        ))}
                    </div>
                    <p className={`${bodyText} mt-6`}>
                        {COUPON_SAVINGS_BODY.onwardBefore}
                        <Link href={CODE_REFUSED_PATH} className={inlineLink}>
                            {COUPON_SAVINGS_BODY.refusedLink}
                        </Link>
                        {COUPON_SAVINGS_BODY.onwardBetween}
                        <Link href={DOCS_PATH} className={inlineLink}>
                            {COUPON_SAVINGS_BODY.docsLink}
                        </Link>
                        {COUPON_SAVINGS_BODY.onwardAfter}
                    </p>
                    <p className="mt-6 text-sm text-gray-600 dark:text-gray-400">
                        {GUIDE_BODY.checkedOn}{' '}
                        <time
                            dateTime={COUPON_SAVINGS_CHECKED_ON.toISOString()}
                        >
                            {checkedOn}
                        </time>
                        {COUPON_SAVINGS_BODY.checkedNote}
                    </p>
                </section>
            </article>
            <script
                type="application/ld+json"
                suppressHydrationWarning
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(faqPageJsonLd(COUPON_SAVINGS_FAQ)),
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
