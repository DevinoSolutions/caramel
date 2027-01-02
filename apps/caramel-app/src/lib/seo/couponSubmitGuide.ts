// The content of /submit-coupon-code: how a signed-in shopper adds a coupon
// code they know to a store's page on Caramel, what the form accepts, what the
// listing looks like afterwards and what happens to the account link.
//
// WHY THIS PAGE: "how do I submit a coupon code?" is a question a shopper asks
// about a coupon site. The one place Caramel answers it today is a single FAQ
// answer on /faq; no page covers the form, the code format, the daily limit or
// what Unverified means for a code you added. /coupon-mcp-server mentions the
// submit tool in one sentence (it does not link here yet).
//
// WHERE EACH CLAIM COMES FROM (rule for each edit): tests/unit/
// couponSubmitGuide.test.tsx reads the sources below, calls the real functions
// where it can, and fails when the page drifts from them.
// - The form, its labels and its messages: src/components/coupons/AddCodeForm.tsx;
//   it is offered on a store page only for a known store:
//   src/app/(marketing)/coupons/[store]/page.tsx (knownStore, AddCodeForm).
// - The code format, the card-number refusal and the daily cap (a number):
//   src/lib/shopperCoupons.ts (SHOPPER_CODE_PATTERN, looksLikeCardNumber,
//   normalizeShopperCode, SHOPPER_DAILY_SUBMISSION_CAP).
// - The route and its refusals: src/app/api/coupons/submit/route.ts.
// - What is stored, "already listed", the rolling 24 hours and the known-store
//   gate: submitShopperCoupon in src/lib/couponsRepo.ts.
// - Unverified, the Verified display for 24 hours, the ranking:
//   src/lib/coupons.ts (STATUS_META, couponBadge, WORKED_VERIFIED_WINDOW_HOURS)
//   and src/lib/couponsRepo.ts (proofTierSql, storeRankingOrderSql).
// - Download, delete my data and delete account: src/app/profile/sections/
//   DataPrivacySection.tsx, unlinkCodesSubmittedByUser in couponsRepo.ts and
//   prisma/schema.prisma (Coupon.submittedBy, onDelete: SetNull).
// - The extension setting: apps/caramel-extension/entrypoints/popup/views/
//   SettingsView.tsx; the consent proof the route asks for:
//   src/app/api/coupons/submit/route.ts.
// - The AI-app tool: src/lib/mcp/tools/coupons.ts (submit_coupon) and the
//   permission group name in src/lib/mcp/oauthConfig.ts.
// Written on 30 December 2026 from reading the source, plus one read of a live
// store page's markup. A signed-in session was not used and nothing was
// submitted, so what the page says about the form is what the source does when
// a signed-in account submits, not something observed.

import { WORKED_VERIFIED_WINDOW_HOURS } from '@/lib/coupons'
import { TIER_CONSENT_ROWS } from '@/lib/mcp/oauthConfig'
import { SHOPPER_DAILY_SUBMISSION_CAP } from '@/lib/shopperCoupons'

export const COUPON_SUBMIT_PATH = '/submit-coupon-code'

/** The day the page was written from the source (see the note at the top). */
export const COUPON_SUBMIT_CHECKED_ON = new Date('2026-12-30T00:00:00Z')

/** Each number the page states. The test ties each one to its source. */
export const COUPON_SUBMIT_NUMBERS = {
    /** Shortest code the form accepts (characters). */
    codeMin: 3,
    /** Longest code the form accepts (characters). */
    codeMax: 40,
    /** New codes one account can add in a rolling 24 hours. */
    dailyLimit: SHOPPER_DAILY_SUBMISSION_CAP,
    /** Hours a shopper's reported success keeps an Unverified code shown as Verified. */
    verifiedWindowHours: WORKED_VERIFIED_WINDOW_HOURS,
} as const

const N = COUPON_SUBMIT_NUMBERS

/** The permission group of the MCP server that lets an app make changes. */
const CHANGES_GROUP = TIER_CONSENT_ROWS[1]?.label ?? ''

export type CouponSubmitSection = {
    id: string
    heading: string
    paragraphs: readonly string[]
}

export const COUPON_SUBMIT_BODY = {
    heading: 'Submit a coupon code: add one to a store on Caramel',
    summary: `To submit a coupon code to Caramel, sign in, open the store's page on grabcaramel.com, such as /coupons/nike.com, type the code under the Know a code for heading (for nike.com it reads Know a code for nike.com?) and press Add code. The code is listed for that store as Unverified. The form accepts ${N.codeMin} to ${N.codeMax} characters: letters, digits, hyphens or underscores, starting with a letter or digit. One account can add ${N.dailyLimit} new codes in a rolling 24 hours.`,
    jumpHeading: 'On this page',
    placesHeading: 'What the form checks',
    placesLabels: { name: 'Check', meaning: 'What happens' },
    faqHeading: 'Questions about submitting a code',
    installLead: 'Want codes tried at checkout for you?',
    installBody: 'Caramel tests coupon codes at checkout. Open source.',
    onwardBefore: 'A code refused at checkout? Read ',
    refusedLink: 'what the checkout message means',
    onwardBetween:
        '. To see how Caramel adds up what its codes saved you, read the ',
    savingsLink: 'coupon savings tracker guide',
    onwardAfter: '.',
    badgeBefore: ' To read what the labels on a code mean, see ',
    badgeLink: 'what Verified means on a coupon code',
    badgeAfter: '.',
    checkedNote:
        ", from how Caramel's website and extension work as of that date.",
} as const

/** The messages the form shows. The test finds each one in the form's source. */
export const COUPON_SUBMIT_MESSAGES = {
    added: 'Thanks! Added as Unverified — reload to see it in the list.',
    alreadyListed:
        'That code is already listed for this store. Thanks for checking!',
    invalid: "That doesn't look like a coupon code.",
    notAStore: "We can't add codes for this store yet.",
    dailyLimit: `You've shared ${N.dailyLimit} codes today. Try again tomorrow.`,
    rateLimited: 'Too many attempts. Wait a moment and try again.',
    failed: "Couldn't add that code. Try again.",
} as const

const M = COUPON_SUBMIT_MESSAGES

export const COUPON_SUBMIT_CHECKS: ReadonlyArray<{
    name: string
    meaning: string
}> = [
    {
        name: 'You are signed in',
        meaning:
            'A signed-in account sees the field. A visitor who is not signed in sees a Sign in to share a code link in its place.',
    },
    {
        name: 'The store is one Caramel knows',
        meaning: `The field is on the pages of stores that already have a coupon from Caramel's sources or a store setup. For another domain the page offers a store request form and no code field. A refused store gets: ${M.notAStore}`,
    },
    {
        name: 'The shape of the code',
        meaning: `${N.codeMin} to ${N.codeMax} characters, starting with a letter or a digit, then letters, digits, hyphens or underscores. Spaces and other punctuation are refused. Spaces around the code are trimmed, and capitals are kept as typed. A refused shape gets: ${M.invalid}`,
    },
    {
        name: 'Not a card number',
        meaning: `A code that is only digits and 8 or more long, or 16 or more characters holding 12 or more digits, is refused as looking like a payment or gift card number. A real code of that shape is refused too, and gets the same message: ${M.invalid}`,
    },
    {
        name: 'Not already listed',
        meaning: `The same code in a different capitalization, if the store's page already shows it, is not added again. The form says: ${M.alreadyListed} It does not count toward the limit.`,
    },
    {
        name: 'Your daily limit',
        meaning: `${N.dailyLimit} new codes in a rolling 24 hours. The count includes codes added from the extension. At the limit the form says: ${M.dailyLimit}`,
    },
]

export const COUPON_SUBMIT_SECTIONS: readonly CouponSubmitSection[] = [
    {
        id: 'steps',
        heading: 'How to submit a code',
        paragraphs: [
            `Open the store's page on grabcaramel.com. Store pages are at /coupons followed by the store's domain, for example /coupons/nike.com. The store directory at /coupons/stores lists them.`,
            `Sign in. When you are not signed in, the page shows the Know a code for heading with a Sign in to share a code link, which opens the sign-in page with the store's page set as the place to come back to.`,
            `Type the code in the Coupon code field and press Add code. The field takes up to 64 characters, and the form refuses a code outside the ${N.codeMin} to ${N.codeMax} character shape before it asks Caramel.`,
            `Read the message under the form. On success it says: ${M.added} The list does not refresh by itself.`,
            `The field appears once the page has loaded and Caramel knows whether you are signed in, so it can take a moment to show.`,
        ],
    },
    {
        id: 'after',
        heading: 'What happens to the code you add',
        paragraphs: [
            `The code is stored for that store as you typed it, without spaces around it, with the time, your account and the note that it came from the website form. It is listed with the Unverified label. Adding a code on the website does not check it at the store and does not mark it as worked: the form only checks the shape of the code, the store and the limits.`,
            `A store's list puts the codes Caramel's checks proved first, then codes with restrictions, then Unverified codes such as yours. Codes that shoppers' reports mark as failing are moved lower; they are not removed.`,
            `If a shopper's successful use of an Unverified code is reported to Caramel, the code is shown as Verified for the next ${N.verifiedWindowHours} hours. That is a change in how the code is shown, not a change to the code's stored status. A code whose status is Not valid or Expired is not listed on the store's page.`,
            `The label tells readers that nobody has settled whether the store takes the code, and Caramel makes no claim that a code you add is taken.`,
        ],
    },
    {
        id: 'your-data',
        heading: 'Who sees that you added it',
        paragraphs: [
            `The list on a store's page shows the code and does not show who added it.`,
            `Download your data, in the Data & privacy section of your profile, includes the codes you submitted, with the store, the code, its current status, whether it has expired, whether it came from the website or the extension, and the date. All statuses are listed, newest first.`,
            `Delete my data takes your account off the codes you shared. The codes stay in the catalog for other shoppers, no longer linked to you. Deleting your account leaves them in the same state.`,
        ],
    },
    {
        id: 'extension',
        heading: 'Sharing from the extension is a separate setting',
        paragraphs: [
            `The extension has its own setting, Share codes I enter at checkout. Its description says it is off unless you turn it on, that it shares only the code and the store when the store accepts the code, and that it requires sign-in.`,
            `Caramel's website refuses an extension submission that does not carry the consent record the extension keeps when you accept. The form on the store page does not use that setting.`,
        ],
    },
    {
        id: 'ai-apps',
        heading: 'From an AI app',
        paragraphs: [
            `The public coupon API on this site is read-only, so it cannot add a code. An AI app connected through Caramel's MCP server can submit a code with its submit_coupon tool once you grant it the "${CHANGES_GROUP}" group. The tool makes the same submission as the form, with the same shape check, store check and daily limit.`,
        ],
    },
    {
        id: 'missing',
        heading: 'Why the field or your code does not show up',
        paragraphs: [
            `You are not signed in, so the page shows the sign-in link instead of the field.`,
            `The store is not one Caramel knows yet, so the page offers a store request instead of a code field.`,
            `The page has not finished loading. The field appears after the sign-in check.`,
            `The code was already listed, so the form said so and added nothing. Search the store's list for it.`,
            `The code was added but the list on your screen is the one from before. Reload the page; the form does not refresh the list.`,
            `You reached the limit of ${N.dailyLimit} new codes in 24 hours, or made attempts too quickly. The messages are ${M.dailyLimit} and ${M.rateLimited}`,
        ],
    },
]

export const COUPON_SUBMIT_FAQ: ReadonlyArray<{
    question: string
    answer: string
}> = [
    {
        question: 'How do I submit a coupon code to Caramel?',
        answer: `Sign in, open the store's page on grabcaramel.com, type the code in the Coupon code field under the Know a code for heading (for nike.com it reads Know a code for nike.com?) and press Add code. Caramel checks the shape of the code, that the store is one it knows and your daily limit, and then lists the code as Unverified.`,
    },
    {
        question: 'What does Unverified mean on a code I added?',
        answer: `It is the label for a code that Caramel's checks have not settled. Adding a code on the website does not check it at the store and does not mark it as worked. If a shopper's successful use of it is reported, it is shown as Verified for ${N.verifiedWindowHours} hours.`,
    },
    {
        question: 'What kind of code does the form accept?',
        answer: `Between ${N.codeMin} and ${N.codeMax} characters, starting with a letter or a digit and followed by letters, digits, hyphens or underscores. Spaces and other punctuation are refused, and so is a value that looks like a payment or gift card number. Capitals are kept as you typed them.`,
    },
    {
        question: 'How many codes can I add in a day?',
        answer: `${N.dailyLimit} new codes in a rolling 24 hours, counting codes added from the extension too. A code that is already listed for the store is not added again and does not count toward the limit.`,
    },
    {
        question: 'Does deleting my data remove the codes I shared?',
        answer: `No. Delete my data, and deleting your account, take your account off the codes you shared. The codes stay in the catalog for other shoppers, no longer linked to you.`,
    },
    {
        question: 'Can an AI app submit a code for me?',
        answer: `Yes, through Caramel's MCP server: the submit_coupon tool makes the same submission as the form, once you grant the "${CHANGES_GROUP}" group. The public coupon API is read-only and cannot add a code.`,
    },
]
