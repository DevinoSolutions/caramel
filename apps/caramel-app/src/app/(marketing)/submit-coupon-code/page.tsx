import InstallCallout from '@/components/growth/InstallCallout'
import { BASE_URL } from '@/lib/env.client'
import { faqPageJsonLd, jsonLdString } from '@/lib/jsonLd'
import { ogCardMeta } from '@/lib/og/ogCards'
import { CODE_REFUSED_PATH } from '@/lib/seo/codeRefusedGuide'
import { COUPON_BADGE_PATH } from '@/lib/seo/couponBadgeGuide'
import { COUPON_SAVINGS_PATH } from '@/lib/seo/couponSavingsGuide'
import {
    COUPON_SUBMIT_BODY,
    COUPON_SUBMIT_CHECKED_ON,
    COUPON_SUBMIT_CHECKS,
    COUPON_SUBMIT_FAQ,
    COUPON_SUBMIT_PATH,
    COUPON_SUBMIT_SECTIONS,
} from '@/lib/seo/couponSubmitGuide'
import { formatComparisonDate } from '@/lib/seo/extensionComparison'
import { GUIDE_BODY } from '@/lib/seo/guidePageCopy'
import type { Metadata } from 'next'
import Link from 'next/link'

// How a signed-in shopper adds a coupon code to a store's page on Caramel, what
// the form checks and what the listing looks like (content and its sources:
// couponSubmitGuide.ts). A
// server component with no catalog read, so it prerenders: every section and
// answer is in the HTML, and the FAQPage JSON-LD is built from the visible
// questions.

const origin = BASE_URL.replace(/\/+$/, '')
const canonical = `${origin}${COUPON_SUBMIT_PATH}`
const checkedOn = formatComparisonDate(COUPON_SUBMIT_CHECKED_ON)

const title = 'Submit a Coupon Code: Add One to a Store | Caramel'
const description =
    'Add a coupon code to a store page on Caramel: sign in, type the code and it is listed as Unverified. See the code format, the checks and the daily limit.'
const card = ogCardMeta('submit-coupon-code')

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
        { '@type': 'ListItem', position: 2, name: 'Submit a coupon code' },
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
                {COUPON_SUBMIT_BODY.placesHeading}
            </caption>
            <thead>
                <tr>
                    <th scope="col" className={`${cell} font-semibold`}>
                        {COUPON_SUBMIT_BODY.placesLabels.name}
                    </th>
                    <th scope="col" className={`${cell} font-semibold`}>
                        {COUPON_SUBMIT_BODY.placesLabels.meaning}
                    </th>
                </tr>
            </thead>
            <tbody>
                {COUPON_SUBMIT_CHECKS.map(row => (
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

export default function SubmitCouponCodePage() {
    return (
        <main className="dark:bg-darkBg relative min-h-screen px-6 pb-24 pt-32 lg:px-8">
            <article className="mx-auto max-w-4xl">
                <header className="pb-10">
                    <h1 className="mb-4 text-4xl font-extrabold tracking-tight text-gray-900 md:text-3xl dark:text-white">
                        {COUPON_SUBMIT_BODY.heading}
                    </h1>
                    <p className={`${bodyText} text-lg`}>
                        {COUPON_SUBMIT_BODY.summary}
                    </p>
                </header>

                <nav aria-labelledby="submit-jump-heading" className="pb-12">
                    <h2 id="submit-jump-heading" className={sectionHeading}>
                        {COUPON_SUBMIT_BODY.jumpHeading}
                    </h2>
                    <ul className="grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-1">
                        {COUPON_SUBMIT_SECTIONS.map(section => (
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
                    aria-labelledby="submit-checks-heading"
                    className="pb-10"
                >
                    <h2 id="submit-checks-heading" className={sectionHeading}>
                        {COUPON_SUBMIT_BODY.placesHeading}
                    </h2>
                    <ChecksTable />
                </section>

                {COUPON_SUBMIT_SECTIONS.map(section => (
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
                        placement="coupon_submit_guide"
                        lead={COUPON_SUBMIT_BODY.installLead}
                        body={COUPON_SUBMIT_BODY.installBody}
                    />
                </div>

                <section aria-labelledby="submit-faq-heading" className="pb-12">
                    <h2 id="submit-faq-heading" className={sectionHeading}>
                        {COUPON_SUBMIT_BODY.faqHeading}
                    </h2>
                    <div className="space-y-6">
                        {COUPON_SUBMIT_FAQ.map(item => (
                            <div key={item.question}>
                                <h3 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                                    {item.question}
                                </h3>
                                <p className={bodyText}>{item.answer}</p>
                            </div>
                        ))}
                    </div>
                    <p className={`${bodyText} mt-6`}>
                        {COUPON_SUBMIT_BODY.onwardBefore}
                        <Link href={CODE_REFUSED_PATH} className={inlineLink}>
                            {COUPON_SUBMIT_BODY.refusedLink}
                        </Link>
                        {COUPON_SUBMIT_BODY.onwardBetween}
                        <Link href={COUPON_SAVINGS_PATH} className={inlineLink}>
                            {COUPON_SUBMIT_BODY.savingsLink}
                        </Link>
                        {COUPON_SUBMIT_BODY.onwardAfter}
                        {COUPON_SUBMIT_BODY.badgeBefore}
                        <Link href={COUPON_BADGE_PATH} className={inlineLink}>
                            {COUPON_SUBMIT_BODY.badgeLink}
                        </Link>
                        {COUPON_SUBMIT_BODY.badgeAfter}
                    </p>
                    <p className="mt-6 text-sm text-gray-600 dark:text-gray-400">
                        {GUIDE_BODY.checkedOn}{' '}
                        <time dateTime={COUPON_SUBMIT_CHECKED_ON.toISOString()}>
                            {checkedOn}
                        </time>
                        {COUPON_SUBMIT_BODY.checkedNote}
                    </p>
                </section>
            </article>
            <script
                type="application/ld+json"
                suppressHydrationWarning
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(faqPageJsonLd(COUPON_SUBMIT_FAQ)),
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
