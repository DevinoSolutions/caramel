import FirefoxInstallButton from '@/components/growth/FirefoxInstallButton'
import SourceRefList, { SourceList } from '@/components/seo/SourceRefs'
import { BASE_URL } from '@/lib/env.client'
import { faqPageJsonLd, jsonLdString } from '@/lib/jsonLd'
import { ogCardMeta } from '@/lib/og/ogCards'
import {
    COMPARISON_PATH,
    type ComparisonSourceId,
    formatComparisonDate,
} from '@/lib/seo/extensionComparison'
import {
    FIREFOX_GUIDE_BODY,
    FIREFOX_GUIDE_CHECKED_ON,
    FIREFOX_GUIDE_FAQ,
    FIREFOX_GUIDE_PATH,
    FIREFOX_GUIDE_SECTIONS,
    FIREFOX_GUIDE_SUMMARY_SOURCES,
    firefoxGuideSourceOrder,
} from '@/lib/seo/firefoxExtensionGuide'
import { GUIDE_BODY } from '@/lib/seo/guidePageCopy'
import { HONEY_GUIDE_PATH } from '@/lib/seo/honeyExtensionGuide'
import type { Metadata } from 'next'
import Link from 'next/link'

// Caramel for people whose coupon extension left Firefox (content, sources and
// the wording rules: firefoxExtensionGuide.ts). A server component with no
// catalog read, so it prerenders; only the install button is a client part.

const origin = BASE_URL.replace(/\/+$/, '')
const canonical = `${origin}${FIREFOX_GUIDE_PATH}`
const order = firefoxGuideSourceOrder()

const title = 'Coupon Extension for Firefox: A Honey Replacement | Caramel'
const description =
    'Honey ended on Firefox on December 30, 2026. Caramel is a free, open-source coupon extension for Firefox on computer and Android. No account needed.'
const card = ogCardMeta('firefox-coupon-extension')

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
        {
            '@type': 'ListItem',
            position: 2,
            name: 'Coupon extension for Firefox',
        },
    ],
}

const sectionHeading =
    'mb-4 text-2xl font-bold tracking-tight text-gray-900 dark:text-white'
const bodyText = 'leading-relaxed text-gray-700 dark:text-gray-300'
const inlineLink = 'font-semibold text-caramel hover:underline'

function PageSourceRefs({ ids }: { ids: ReadonlyArray<ComparisonSourceId> }) {
    return <SourceRefList ids={ids} order={order} />
}

export default function FirefoxCouponExtensionPage() {
    return (
        <main className="dark:bg-darkBg relative min-h-screen px-6 pb-24 pt-32 lg:px-8">
            <article className="mx-auto max-w-4xl">
                <header className="pb-14">
                    <h1 className="mb-6 text-balance text-5xl font-extrabold tracking-tight text-gray-900 md:text-4xl dark:text-white">
                        {FIREFOX_GUIDE_BODY.heading}
                    </h1>
                    <p className={`${bodyText} text-lg`}>
                        {FIREFOX_GUIDE_BODY.summaryHoney}
                        <PageSourceRefs
                            ids={FIREFOX_GUIDE_SUMMARY_SOURCES}
                        />{' '}
                        {FIREFOX_GUIDE_BODY.summaryCaramel}
                    </p>
                    <FirefoxInstallButton />
                    <p className="mt-4 text-sm text-gray-600 dark:text-gray-400">
                        {FIREFOX_GUIDE_BODY.installNote}
                    </p>
                </header>

                {FIREFOX_GUIDE_SECTIONS.map(section => (
                    <section
                        key={section.id}
                        aria-labelledby={`${section.id}-heading`}
                        className="pb-12"
                    >
                        <h2
                            id={`${section.id}-heading`}
                            className={sectionHeading}
                        >
                            {section.heading}
                        </h2>
                        <ul className="border-caramel/30 space-y-3 border-l-2 pl-6">
                            {section.points.map(point => (
                                <li key={point.text} className={bodyText}>
                                    {point.text}
                                    <PageSourceRefs ids={point.sources} />
                                </li>
                            ))}
                        </ul>
                    </section>
                ))}

                <section
                    aria-labelledby="firefox-faq-heading"
                    className="pb-12"
                >
                    <h2 id="firefox-faq-heading" className={sectionHeading}>
                        {FIREFOX_GUIDE_BODY.faqHeading}
                    </h2>
                    <div className="space-y-6">
                        {FIREFOX_GUIDE_FAQ.map(item => (
                            <div key={item.question}>
                                <h3 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                                    {item.question}
                                </h3>
                                <p className={bodyText}>{item.answer}</p>
                            </div>
                        ))}
                    </div>
                    <p className={`${bodyText} mt-6`}>
                        {FIREFOX_GUIDE_BODY.onwardBefore}
                        <Link href={COMPARISON_PATH} className={inlineLink}>
                            {FIREFOX_GUIDE_BODY.comparisonLink}
                        </Link>
                        {FIREFOX_GUIDE_BODY.onwardBetween}
                        <Link href={HONEY_GUIDE_PATH} className={inlineLink}>
                            {FIREFOX_GUIDE_BODY.honeyLink}
                        </Link>
                        {FIREFOX_GUIDE_BODY.onwardAfter}
                    </p>
                </section>

                <section aria-labelledby="firefox-sources-heading">
                    <h2 id="firefox-sources-heading" className={sectionHeading}>
                        {GUIDE_BODY.sourcesHeading}
                    </h2>
                    <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
                        {GUIDE_BODY.checkedOn}{' '}
                        <time dateTime={FIREFOX_GUIDE_CHECKED_ON.toISOString()}>
                            {formatComparisonDate(FIREFOX_GUIDE_CHECKED_ON)}
                        </time>
                        {FIREFOX_GUIDE_BODY.sourceNote}
                    </p>
                    <SourceList order={order} />
                </section>
            </article>
            <script
                type="application/ld+json"
                suppressHydrationWarning
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(faqPageJsonLd(FIREFOX_GUIDE_FAQ)),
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
