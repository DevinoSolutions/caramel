import InstallCallout from '@/components/growth/InstallCallout'
import { BASE_URL } from '@/lib/env.client'
import { jsonLdString } from '@/lib/jsonLd'
import { ogCardMeta } from '@/lib/og/ogCards'
import { formatComparisonDate } from '@/lib/seo/extensionComparison'
import { GUIDE_BODY } from '@/lib/seo/guidePageCopy'
import {
    SYRUP_BODY,
    SYRUP_CHECKED_ON,
    SYRUP_GUIDE_PATH,
    SYRUP_OPTIONS,
    SYRUP_SOURCES,
} from '@/lib/seo/syrupArchivedGuide'
import type { Metadata } from 'next'

const origin = BASE_URL.replace(/\/+$/, '')
const canonical = `${origin}${SYRUP_GUIDE_PATH}`

const title = 'Does the Syrup Extension Still Work? | Caramel'
const description =
    'Syrup was archived in January 2026. The Firefox version still opens, but its codes date from January 2025. What you can do now.'
const card = ogCardMeta('syrup-archived')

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
        { '@type': 'ListItem', position: 2, name: 'Syrup extension' },
    ],
}

const sectionHeading =
    'mb-4 text-2xl font-bold tracking-tight text-gray-900 dark:text-white'
const bodyText = 'leading-relaxed text-gray-700 dark:text-gray-300'
const inlineLink = 'font-semibold text-caramel hover:underline'

export default function SyrupArchivedPage() {
    return (
        <main className="dark:bg-darkBg relative min-h-screen px-6 pb-24 pt-32 lg:px-8">
            <article className="mx-auto max-w-3xl">
                <header className="pb-12">
                    <h1 className="mb-4 text-4xl font-extrabold tracking-tight text-gray-900 md:text-3xl dark:text-white">
                        {SYRUP_BODY.heading}
                    </h1>
                    <p className={`${bodyText} text-lg`}>
                        {SYRUP_BODY.summary}
                    </p>
                </header>

                <section
                    aria-labelledby="syrup-options-heading"
                    className="pb-12"
                >
                    <h2 id="syrup-options-heading" className={sectionHeading}>
                        {SYRUP_BODY.optionsHeading}
                    </h2>
                    <div className="space-y-6">
                        {SYRUP_OPTIONS.map(option => (
                            <div key={option.heading}>
                                <h3 className="mb-1 text-lg font-semibold text-gray-900 dark:text-white">
                                    {option.heading}
                                </h3>
                                <p className={bodyText}>
                                    {option.text}
                                    {option.link && (
                                        <>
                                            {' '}
                                            <a
                                                href={option.link.url}
                                                className={inlineLink}
                                            >
                                                {option.link.label}
                                            </a>
                                        </>
                                    )}
                                </p>
                            </div>
                        ))}
                    </div>
                    <InstallCallout
                        placement="syrup_archived"
                        lead={SYRUP_BODY.installLead}
                        body={GUIDE_BODY.installBody}
                    />
                </section>

                <section aria-labelledby="syrup-sources-heading">
                    <h2 id="syrup-sources-heading" className={sectionHeading}>
                        {GUIDE_BODY.sourcesHeading}
                    </h2>
                    <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
                        {GUIDE_BODY.checkedOn}{' '}
                        <time dateTime={SYRUP_CHECKED_ON.toISOString()}>
                            {formatComparisonDate(SYRUP_CHECKED_ON)}
                        </time>
                        {SYRUP_BODY.sourceNote}
                    </p>
                    <ul className="list-disc space-y-2 pl-6 text-sm text-gray-700 dark:text-gray-300">
                        {SYRUP_SOURCES.map(source => (
                            <li key={source.url}>
                                <a
                                    href={source.url}
                                    className="text-caramel font-medium hover:underline"
                                >
                                    {source.label}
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
                    __html: jsonLdString(breadcrumbData),
                }}
            />
        </main>
    )
}
