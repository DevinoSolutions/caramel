import InstallCallout from '@/components/growth/InstallCallout'
import { BASE_URL } from '@/lib/env.client'
import { faqPageJsonLd, jsonLdString } from '@/lib/jsonLd'
import { ogCardMeta } from '@/lib/og/ogCards'
import { CODE_REFUSED_PATH } from '@/lib/seo/codeRefusedGuide'
import { COUPON_API_PATH } from '@/lib/seo/couponApiGuide'
import {
    COUPON_BADGE_BODY,
    COUPON_BADGE_CHECKED_ON,
    COUPON_BADGE_FAQ,
    COUPON_BADGE_LABELS,
    COUPON_BADGE_PATH,
    COUPON_BADGE_SECTIONS,
} from '@/lib/seo/couponBadgeGuide'
import { formatComparisonDate } from '@/lib/seo/extensionComparison'
import { GUIDE_BODY } from '@/lib/seo/guidePageCopy'
import type { Metadata } from 'next'
import Link from 'next/link'

// What the Verified, Unverified and restriction labels on a coupon code mean,
// how a code gets them and what the lines under a code say (content and its
// sources: couponBadgeGuide.ts). A server component with no catalog read, so it
// prerenders: every section and answer is in the HTML, and the FAQPage JSON-LD
// is built from the visible questions.

const origin = BASE_URL.replace(/\/+$/, '')
const canonical = `${origin}${COUPON_BADGE_PATH}`
const checkedOn = formatComparisonDate(COUPON_BADGE_CHECKED_ON)

const title = 'What Verified Means on a Caramel Coupon Code'
const description =
    'What Verified, Unverified and Restrictions apply mean on a coupon code: the two ways a code gets Verified, the lines under it and how reports move it.'
const card = ogCardMeta('verified-coupon-codes')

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
        { '@type': 'ListItem', position: 2, name: 'Verified coupon codes' },
    ],
}

const sectionHeading =
    'mb-4 text-2xl font-bold tracking-tight text-gray-900 dark:text-white'
const bodyText = 'leading-relaxed text-gray-700 dark:text-gray-300'
const inlineLink = 'font-semibold text-caramel hover:underline'
const cell =
    'border-b border-gray-200 px-3 py-2 align-top text-sm dark:border-white/10'

function LabelsTable() {
    return (
        <table className="w-full border-collapse text-left">
            <caption className="sr-only">
                {COUPON_BADGE_BODY.labelsHeading}
            </caption>
            <thead>
                <tr>
                    <th scope="col" className={`${cell} font-semibold`}>
                        {COUPON_BADGE_BODY.labelsColumns.name}
                    </th>
                    <th scope="col" className={`${cell} font-semibold`}>
                        {COUPON_BADGE_BODY.labelsColumns.meaning}
                    </th>
                </tr>
            </thead>
            <tbody>
                {COUPON_BADGE_LABELS.map(row => (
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

export default function VerifiedCouponCodesPage() {
    return (
        <main className="dark:bg-darkBg relative min-h-screen px-6 pb-24 pt-32 lg:px-8">
            <article className="mx-auto max-w-4xl">
                <header className="pb-10">
                    <h1 className="mb-4 text-4xl font-extrabold tracking-tight text-gray-900 md:text-3xl dark:text-white">
                        {COUPON_BADGE_BODY.heading}
                    </h1>
                    <p className={`${bodyText} text-lg`}>
                        {COUPON_BADGE_BODY.summary}
                    </p>
                </header>

                <nav aria-labelledby="badge-jump-heading" className="pb-12">
                    <h2 id="badge-jump-heading" className={sectionHeading}>
                        {COUPON_BADGE_BODY.jumpHeading}
                    </h2>
                    <ul className="grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-1">
                        {COUPON_BADGE_SECTIONS.map(section => (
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
                    aria-labelledby="badge-labels-heading"
                    className="pb-10"
                >
                    <h2 id="badge-labels-heading" className={sectionHeading}>
                        {COUPON_BADGE_BODY.labelsHeading}
                    </h2>
                    <LabelsTable />
                </section>

                {COUPON_BADGE_SECTIONS.map(section => (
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
                        placement="coupon_badge_guide"
                        lead={COUPON_BADGE_BODY.installLead}
                        body={COUPON_BADGE_BODY.installBody}
                    />
                </div>

                <section aria-labelledby="badge-faq-heading" className="pb-12">
                    <h2 id="badge-faq-heading" className={sectionHeading}>
                        {COUPON_BADGE_BODY.faqHeading}
                    </h2>
                    <div className="space-y-6">
                        {COUPON_BADGE_FAQ.map(item => (
                            <div key={item.question}>
                                <h3 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                                    {item.question}
                                </h3>
                                <p className={bodyText}>{item.answer}</p>
                            </div>
                        ))}
                    </div>
                    <p className={`${bodyText} mt-6`}>
                        {COUPON_BADGE_BODY.onwardBefore}
                        <Link href={CODE_REFUSED_PATH} className={inlineLink}>
                            {COUPON_BADGE_BODY.refusedLink}
                        </Link>
                        {COUPON_BADGE_BODY.onwardBetween}
                        <Link href={COUPON_API_PATH} className={inlineLink}>
                            {COUPON_BADGE_BODY.apiLink}
                        </Link>
                        {COUPON_BADGE_BODY.onwardAfter}
                    </p>
                    <p className="mt-6 text-sm text-gray-600 dark:text-gray-400">
                        {GUIDE_BODY.checkedOn}{' '}
                        <time dateTime={COUPON_BADGE_CHECKED_ON.toISOString()}>
                            {checkedOn}
                        </time>
                        {COUPON_BADGE_BODY.checkedNote}
                    </p>
                </section>
            </article>
            <script
                type="application/ld+json"
                suppressHydrationWarning
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(faqPageJsonLd(COUPON_BADGE_FAQ)),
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
