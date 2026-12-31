// The coupon extension for Firefox, as data. ONE module feeds the page at
// /firefox-coupon-extension, its FAQPage JSON-LD, its Markdown twin and its
// section of /llms-full.txt.
//
// Why it exists: PayPal ended the Honey extension on Firefox on December 30,
// 2026, and no page here answered "what do I use in Firefox now?". The home
// page ranks for "honey alternative", so this page keeps that phrase out of its
// title and h1 (the rule of honeyExtensionGuide.ts) and speaks of Firefox.
//
// CLAIM INTEGRITY: what is said about Honey comes from the two sources cited
// next to it (PayPal's help page, and Honey's own listing on Firefox Add-ons).
// Deliberately NOT claimed: that a copy of Honey already in Firefox stops
// working (neither source says). The Caramel versions are the ones its Firefox
// Add-ons listing gives (read December 31, 2026): 120 on Android is the
// manifest's own strict_min_version, 109 on a computer follows from Manifest V3,
// which Firefox has supported since 109. firefoxExtensionGuide.test.tsx pins both.
import type { ComparisonSourceId } from '@/lib/seo/extensionComparison'

export const FIREFOX_GUIDE_PATH = '/firefox-coupon-extension'

/** When the Honey sources, the manifest and the store listing were last read. */
export const FIREFOX_GUIDE_CHECKED_ON = new Date('2026-12-31T00:00:00Z')

export const FIREFOX_MIN_VERSION = 109
export const FIREFOX_ANDROID_MIN_VERSION = 120

export const FIREFOX_GUIDE_BODY = {
    heading: 'Honey left Firefox. Caramel works there.',
    summaryHoney:
        "PayPal's Honey extension is no longer available on Firefox as of December 30, 2026.",
    summaryCaramel:
        'Caramel is a free, open-source coupon extension for Firefox on your computer and on Android. At checkout it tries up to eight codes on your cart and keeps one that lowers your total.',
    installLabel: 'Add to Firefox, free',
    installNote: `Needs Firefox ${FIREFOX_MIN_VERSION} or newer on a computer, or Firefox ${FIREFOX_ANDROID_MIN_VERSION} or newer on Android. No account needed.`,
    faqHeading: 'Questions about switching',
    onwardBefore: 'Want to weigh it up first? Read ',
    comparisonLink: 'the coupon extensions compared',
    onwardBetween: ', or ',
    honeyLink: 'what changed with the Honey extension',
    onwardAfter: '.',
    sourceNote:
        '. What this page says about Honey comes from the sources below. Caramel is our extension, so check its source code rather than taking our word for it.',
} as const

export const FIREFOX_GUIDE_SUMMARY_SOURCES: ReadonlyArray<ComparisonSourceId> =
    ['honeyHelpFirefox', 'honeyFirefox']

export type FirefoxGuidePoint = {
    text: string
    sources: ReadonlyArray<ComparisonSourceId>
}

export const FIREFOX_GUIDE_SECTIONS: ReadonlyArray<{
    id: string
    heading: string
    points: ReadonlyArray<FirefoxGuidePoint>
}> = [
    {
        id: 'what-changes',
        heading: 'What changes for you',
        points: [
            {
                text: 'PayPal keeps Honey on Chrome, Safari, Edge and Opera.',
                sources: ['honeyHelpFirefox'],
            },
            {
                text: 'PayPal says your Honey rewards, Droplist and settings are not affected. You can still manage them on joinhoney.com, in Firefox too.',
                sources: ['honeyHelpFirefox'],
            },
            {
                text: 'Caramel finds coupon codes and tries them. It has no rewards and no cash back.',
                sources: ['caramelSource'],
            },
        ],
    },
    {
        id: 'what-you-get',
        heading: 'What you get with Caramel',
        points: [
            {
                text: 'It takes no commission. The extension contains no affiliate code, so it never adds or replaces a referral link: whoever sent you to the store keeps the credit.',
                sources: ['caramelSource'],
            },
            {
                text: 'When none of the codes it tried lowers your total, it tells you.',
                sources: ['caramelSource'],
            },
            {
                text: 'It contains no ads and no third-party trackers, and it does not sell browsing data.',
                sources: ['caramelSource'],
            },
            {
                text: 'Anyone can read the code: it is open source under the AGPL-3.0 license.',
                sources: ['caramelSource'],
            },
        ],
    },
]

export const FIREFOX_GUIDE_FAQ: ReadonlyArray<{
    question: string
    answer: string
}> = [
    {
        question: 'Is Honey still available on Firefox?',
        answer: 'No. PayPal says the Honey extension "will no longer be available on Firefox beginning December 30, 2026". Its help page does not say what happens to a copy you already have.',
    },
    {
        question: 'What can I use instead of Honey on Firefox?',
        answer: 'Caramel runs in Firefox, free and without an account. SimplyCodes, Rakuten, Coupert and Capital One Shopping have Firefox extensions too; they differ in how they make money and whether they want an account.',
    },
    {
        question: 'Does Caramel work on my phone?',
        answer: `On Android, yes: in Firefox for Android, version ${FIREFOX_ANDROID_MIN_VERSION} or newer. On an iPhone, Caramel works in Safari.`,
    },
    {
        question: 'Is it free?',
        answer: 'Yes. There is no paid tier, and you do not need an account.',
    },
    {
        question: 'Does Caramel have codes for every store?',
        answer: 'No. It can only try codes it has for the store you are on. You can look your store up on the supported stores page before you install.',
    },
]

/** Every source the page cites, in first-citation order: its footnote numbers. */
export function firefoxGuideSourceOrder(): ComparisonSourceId[] {
    const order: ComparisonSourceId[] = []
    for (const cited of [
        FIREFOX_GUIDE_SUMMARY_SOURCES,
        ...FIREFOX_GUIDE_SECTIONS.flatMap(section =>
            section.points.map(point => point.sources),
        ),
    ]) {
        for (const id of cited) if (!order.includes(id)) order.push(id)
    }
    return order
}
