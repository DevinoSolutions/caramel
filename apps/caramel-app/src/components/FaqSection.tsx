import { DISCORD_INVITE_URL } from '@/lib/brandLinks'
import { faqItems } from '@/lib/faqItems'
import { faqPageJsonLd, jsonLdString } from '@/lib/jsonLd'
import { FAQ_COPY } from '@/lib/marketing/faqContent'
import { COMPARISON_PATH } from '@/lib/seo/extensionComparison'
import { FIREFOX_GUIDE_PATH } from '@/lib/seo/firefoxExtensionGuide'
import { HONEY_GUIDE_PATH } from '@/lib/seo/honeyExtensionGuide'
import Link from 'next/link'
import { FaChevronDown, FaDiscord } from 'react-icons/fa'

// Deliberately a SERVER component (no 'use client'): AI answer engines and
// crawlers extract VISIBLE HTML at retrieval time, so every answer below must
// be present in the server-rendered DOM with zero client JS. The accordion is
// native <details>/<summary> — accessible, keyboard-operable, and the collapsed
// answers are still in the DOM. The FAQPage JSON-LD script is generated from
// the SAME array as the visible markup, so the two can never drift. The
// array itself (and its claim-integrity ledger) lives in src/lib/faqItems.ts
// so /llms-full.txt can render the same strings.

const faqStructuredData = faqPageJsonLd(faqItems)

export default function FaqSection(): React.JSX.Element {
    return (
        <section id="faq" className="relative overflow-hidden py-32">
            {/* Background hairlines — same section framing as the siblings. */}
            <div className="absolute inset-0">
                <div className="via-caramel/20 absolute left-0 top-0 h-px w-full bg-gradient-to-r from-transparent to-transparent"></div>
                <div className="via-caramel/20 absolute bottom-0 left-0 h-px w-full bg-gradient-to-r from-transparent to-transparent"></div>
            </div>

            <div className="relative z-10 mx-auto max-w-7xl px-6 lg:px-8">
                <div className="mb-16 text-center">
                    <h2 className="text-caramel mb-8 text-5xl font-extrabold leading-tight tracking-tight lg:text-4xl">
                        {FAQ_COPY.heading}
                    </h2>
                    <p className="mx-auto max-w-3xl text-xl leading-relaxed text-gray-600 lg:text-lg dark:text-gray-300">
                        {FAQ_COPY.summary}
                    </p>
                </div>

                <div className="mx-auto max-w-4xl space-y-4">
                    {faqItems.map(item => (
                        /* Opaque base color (bg-gray-50/darkBg = the page bg the
                           translucent gradient already composited over, so the
                           card looks identical) — without it the fixed Doodles
                           ornament layer (z-[1]) showed THROUGH the low-alpha
                           card gradient and painted "over" the card surface.
                           z-order was never the issue: this z-10 container
                           already beats z-[1]; only opacity stops show-through. */
                        <details
                            key={item.question}
                            className="border-caramel/20 from-caramel/5 to-caramel/5 open:border-caramel/60 hover:border-caramel/60 dark:border-caramel/30 dark:bg-darkBg dark:from-caramel/10 dark:to-caramel/10 group overflow-hidden rounded-2xl border bg-gray-50 bg-gradient-to-br via-orange-50/30 shadow-md transition-colors duration-150 dark:via-orange-900/20"
                        >
                            <summary className="focus-visible:ring-caramel/70 flex cursor-pointer list-none items-center justify-between gap-4 p-6 text-left text-lg font-bold tracking-tight text-gray-800 marker:hidden focus-visible:outline-none focus-visible:ring-2 sm:p-4 sm:text-base dark:text-white [&::-webkit-details-marker]:hidden">
                                {item.question}
                                <FaChevronDown
                                    aria-hidden="true"
                                    className="text-caramel duration-fast shrink-0 transition-transform group-open:rotate-180"
                                />
                            </summary>
                            <p className="motion-faq-answer px-6 pb-6 text-base leading-relaxed text-gray-600 sm:px-4 sm:pb-4 sm:text-sm dark:text-gray-400">
                                {item.answer}
                            </p>
                        </details>
                    ))}
                    <p className="pt-4 text-center text-base text-gray-600 dark:text-gray-400">
                        Weighing Caramel against Honey, SimplyCodes or Rakuten?{' '}
                        <Link
                            href={COMPARISON_PATH}
                            className="text-caramel font-semibold hover:underline"
                        >
                            See the coupon extensions compared
                        </Link>
                        , or read{' '}
                        <Link
                            href={HONEY_GUIDE_PATH}
                            className="text-caramel font-semibold hover:underline"
                        >
                            what changed with the Honey extension
                        </Link>
                        . Using Firefox? See the{' '}
                        <Link
                            href={FIREFOX_GUIDE_PATH}
                            className="text-caramel font-semibold hover:underline"
                        >
                            coupon extension for Firefox
                        </Link>
                        .
                    </p>
                    <p className="text-center text-base text-gray-600 dark:text-gray-400">
                        Still have a question?{' '}
                        <a
                            href={DISCORD_INVITE_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-caramel font-semibold hover:underline"
                        >
                            <FaDiscord
                                aria-hidden="true"
                                className="mr-1.5 inline align-[-0.125em]"
                            />
                            Ask on our Discord
                        </a>{' '}
                        or{' '}
                        <Link
                            href="/support"
                            className="text-caramel font-semibold hover:underline"
                        >
                            contact support
                        </Link>
                        .
                    </p>
                </div>
            </div>

            {/* FAQPage rich-result markup — built from the SAME faqItems array
                as the visible accordion above, so the JSON-LD text always
                mirrors the DOM exactly. NO rating/review markup, ever. */}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(faqStructuredData),
                }}
            />
        </section>
    )
}
