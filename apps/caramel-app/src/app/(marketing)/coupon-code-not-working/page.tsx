import InstallCallout from '@/components/growth/InstallCallout'
import { BASE_URL } from '@/lib/env.client'
import { faqPageJsonLd, jsonLdString } from '@/lib/jsonLd'
import { ogCardMeta } from '@/lib/og/ogCards'
import {
    CODE_REFUSED_BODY,
    CODE_REFUSED_CHECKED_ON,
    CODE_REFUSED_FAQ,
    CODE_REFUSED_PATH,
    REFUSAL_REASONS,
    REFUSAL_SOURCES,
} from '@/lib/seo/codeRefusedGuide'
import { COUPON_BADGE_PATH } from '@/lib/seo/couponBadgeGuide'
import { COUPON_SUBMIT_PATH } from '@/lib/seo/couponSubmitGuide'
import { formatComparisonDate } from '@/lib/seo/extensionComparison'
import { GUIDE_BODY } from '@/lib/seo/guidePageCopy'
import { directoryPath } from '@/lib/seo/storeDirectory'
import type { Metadata } from 'next'
import Link from 'next/link'

// What the refusal message at a checkout means (why it is built on the exact
// messages, and where each one comes from: codeRefusedGuide.ts). A server
// component with no catalog read, so it prerenders: every message and answer
// is in the HTML, and the FAQPage JSON-LD is built from the visible questions.

const origin = BASE_URL.replace(/\/+$/, '')
const canonical = `${origin}${CODE_REFUSED_PATH}`
const checkedOn = formatComparisonDate(CODE_REFUSED_CHECKED_ON)

const title = 'Coupon Code Not Working? What the Message Means | Caramel'
const description =
    'Find the exact message your checkout shows when it refuses a promo code, what it means and what to change: minimum spend, sale items, expired or used codes.'
const card = ogCardMeta('coupon-code-not-working')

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
        { '@type': 'ListItem', position: 2, name: 'Coupon code not working' },
    ],
}

const sectionHeading =
    'mb-4 text-2xl font-bold tracking-tight text-gray-900 dark:text-white'
const bodyText = 'leading-relaxed text-gray-700 dark:text-gray-300'
const inlineLink = 'font-semibold text-caramel hover:underline'
const strong = 'font-semibold text-gray-900 dark:text-white'

export default function CouponCodeNotWorkingPage() {
    return (
        <main className="dark:bg-darkBg relative min-h-screen px-6 pb-24 pt-32 lg:px-8">
            <article className="mx-auto max-w-4xl">
                <header className="pb-10">
                    <h1 className="mb-4 text-4xl font-extrabold tracking-tight text-gray-900 md:text-3xl dark:text-white">
                        {CODE_REFUSED_BODY.heading}
                    </h1>
                    <p className={`${bodyText} text-lg`}>
                        {CODE_REFUSED_BODY.summary}
                    </p>
                </header>

                <nav aria-labelledby="refused-jump-heading" className="pb-12">
                    <h2 id="refused-jump-heading" className={sectionHeading}>
                        {CODE_REFUSED_BODY.jumpHeading}
                    </h2>
                    <ul className="grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-1">
                        {REFUSAL_REASONS.map(reason => (
                            <li key={reason.id}>
                                <a
                                    href={`#${reason.id}`}
                                    className={inlineLink}
                                >
                                    {reason.heading}
                                </a>
                            </li>
                        ))}
                    </ul>
                </nav>

                {REFUSAL_REASONS.map(reason => (
                    <section
                        key={reason.id}
                        id={reason.id}
                        aria-labelledby={`${reason.id}-heading`}
                        className="scroll-mt-28 pb-10"
                    >
                        <h2
                            id={`${reason.id}-heading`}
                            className={sectionHeading}
                        >
                            {reason.heading}
                        </h2>
                        <p className={`${strong} mb-2 text-sm`}>
                            {CODE_REFUSED_BODY.messagesLabel}
                        </p>
                        <ul className="border-caramel/30 mb-4 space-y-2 border-l-2 pl-4">
                            {reason.messages.map(message => (
                                <li key={message.text} className={bodyText}>
                                    <q>{message.text}</q>{' '}
                                    <span className="text-sm text-gray-500 dark:text-gray-400">
                                        {REFUSAL_SOURCES[message.source].system}
                                    </span>
                                </li>
                            ))}
                        </ul>
                        <p className={`${bodyText} mb-2`}>
                            <span className={strong}>
                                {CODE_REFUSED_BODY.meaningLabel}:
                            </span>{' '}
                            {reason.meaning}
                        </p>
                        <p className={bodyText}>
                            <span className={strong}>
                                {CODE_REFUSED_BODY.todoLabel}:
                            </span>{' '}
                            {reason.todo}
                        </p>
                    </section>
                ))}

                <div className="pb-12">
                    <InstallCallout
                        placement="code_refused_guide"
                        lead={CODE_REFUSED_BODY.installLead}
                        body={GUIDE_BODY.installBody}
                    />
                </div>

                <section
                    aria-labelledby="refused-faq-heading"
                    className="pb-12"
                >
                    <h2 id="refused-faq-heading" className={sectionHeading}>
                        {CODE_REFUSED_BODY.faqHeading}
                    </h2>
                    <div className="space-y-6">
                        {CODE_REFUSED_FAQ.map(item => (
                            <div key={item.question}>
                                <h3 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                                    {item.question}
                                </h3>
                                <p className={bodyText}>{item.answer}</p>
                            </div>
                        ))}
                    </div>
                    <p className={`${bodyText} mt-6`}>
                        {CODE_REFUSED_BODY.onwardBefore}
                        <Link href={directoryPath()} className={inlineLink}>
                            {CODE_REFUSED_BODY.directoryLink}
                        </Link>
                        {CODE_REFUSED_BODY.onwardBetween}
                        <Link href={COUPON_SUBMIT_PATH} className={inlineLink}>
                            {CODE_REFUSED_BODY.submitLink}
                        </Link>
                        {CODE_REFUSED_BODY.onwardAfter}
                        {CODE_REFUSED_BODY.badgeBefore}
                        <Link href={COUPON_BADGE_PATH} className={inlineLink}>
                            {CODE_REFUSED_BODY.badgeLink}
                        </Link>
                        {CODE_REFUSED_BODY.badgeAfter}
                    </p>
                </section>

                <section aria-labelledby="refused-sources-heading">
                    <h2 id="refused-sources-heading" className={sectionHeading}>
                        {GUIDE_BODY.sourcesHeading}
                    </h2>
                    <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
                        {GUIDE_BODY.checkedOn}{' '}
                        <time dateTime={CODE_REFUSED_CHECKED_ON.toISOString()}>
                            {checkedOn}
                        </time>
                        {CODE_REFUSED_BODY.sourceNote}
                    </p>
                    <ul className="list-disc space-y-2 pl-6 text-sm text-gray-700 dark:text-gray-300">
                        {Object.values(REFUSAL_SOURCES).map(source => (
                            <li key={source.url}>
                                {source.system}:{' '}
                                <a
                                    href={source.url}
                                    className="text-caramel font-medium hover:underline"
                                >
                                    {source.title}
                                </a>
                            </li>
                        ))}
                    </ul>
                </section>
            </article>
            <script
                type="application/ld+json"
                suppressHydrationWarning
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(faqPageJsonLd(CODE_REFUSED_FAQ)),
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
