// The content of /coupon-savings-tracker: how Caramel adds up what its coupon
// codes saved a shopper, where that total is shown and what leaves the device
// when sync is switched on.
//
// WHY THIS PAGE: "how do I see how much I saved with coupons?" is a question a
// shopper asks about a coupon extension. No existing page answers it: /docs
// and /apps only mention in one clause that a signed-in shopper can sync their
// savings, and /faq, /pricing and /coupons say nothing about the savings total.
//
// WHERE EACH CLAIM COMES FROM (rule for each edit): tests/unit/
// couponSavingsGuide.test.tsx reads the sources below and fails when the page
// drifts from them.
// - A saving is recorded only when it is measured and above zero, as the drop in
//   the cart total: apps/caramel-extension/coupon-runner.js (bestSave, the call
//   to caramelRecordSaving) and caramel-base.js (caramelRecordSaving).
// - The device list, its cap (CARAMEL_SAVINGS_MAX), whose savings a signed-in
//   or signed-out browser shows, and which entries are dropped first:
//   caramel-base.js (caramelGetSavings, _caramelTrimSavings).
// - The popup total, one amount per currency joined with a plus sign:
//   popup-core.js (formatSavingsTotal) and
//   entrypoints/popup/components/SavingsBanner.tsx.
// - Sync: off until switched on (prisma/schema.prisma savingsSyncEnabled
//   default false; caramel-base.js syncSavings default false), starts from the
//   switch (syncPending is frozen when a saving is recorded), the fields
//   uploaded (caramel-base.js _caramelSyncSavingsOnce), the account refusing an
//   upload with HTTP 403 (src/app/api/account/savings/route.ts).
// - The profile section: src/app/profile/sections/SavingsSection.tsx, with the
//   25-event cap RECENT_EVENTS_LIMIT in src/lib/profile/types.ts and the
//   per-currency grouping in src/app/api/account/overview/route.ts.
// - Download and delete: src/app/profile/sections/DataPrivacySection.tsx,
//   src/app/api/account/export/route.ts and
//   src/app/api/account/data/delete/route.ts.
// Checked on 30 December 2026 against the live site's routes; a signed-in
// session was not used, so what the page says about the profile is what the
// application does when a signed-in account has savings.

import { RECENT_EVENTS_LIMIT } from '@/lib/profile/types'

export const COUPON_SAVINGS_PATH = '/coupon-savings-tracker'

/** The day the page was last checked against the live site and the source. */
export const COUPON_SAVINGS_CHECKED_ON = new Date('2026-12-30T00:00:00Z')

/** Each number the page states. The test ties each one to its source. */
export const COUPON_SAVINGS_NUMBERS = {
    /** Savings the extension keeps on a device, newest first. */
    deviceHistory: 50,
    /** Most recent savings the profile can list (the server's cap). */
    profileRecent: RECENT_EVENTS_LIMIT,
    /** Rows the profile shows before the Show all button. */
    profileFirstRows: 5,
} as const

const N = COUPON_SAVINGS_NUMBERS

export type CouponSavingsSection = {
    id: string
    heading: string
    paragraphs: readonly string[]
}

export const COUPON_SAVINGS_BODY = {
    heading: 'Coupon savings tracker: see how much your codes saved you',
    summary: `Caramel adds up what its coupon codes saved you. Each time it applies a code and measures the cart total going down, the extension keeps the amount on your device and the popup shows a running total per currency. If you sign in and switch on Sync my savings, new savings are also kept on your Caramel account, and the Your savings section of your profile shows the total, the number of stores and your most recent savings. Sync is off until you switch it on.`,
    jumpHeading: 'On this page',
    placesHeading: 'Where your savings are kept',
    placesLabels: { name: 'Place', meaning: 'What it holds' },
    faqHeading: 'Questions about the savings total',
    installLead: 'Want codes tried at checkout for you?',
    installBody: 'Caramel tests coupon codes at checkout. Open source.',
    onwardBefore: 'A code refused at checkout? Read ',
    refusedLink: 'what the checkout message means',
    onwardBetween: '. Wondering how the codes are found? See the ',
    docsLink: 'Caramel docs',
    onwardAfter: '.',
    checkedNote: ", against Caramel's extension and website as they are today.",
} as const

export const COUPON_SAVINGS_PLACES: ReadonlyArray<{
    name: string
    meaning: string
}> = [
    {
        name: 'The extension popup',
        meaning: `A running total of the savings kept in this browser, at most the ${N.deviceHistory} most recent. They are kept whether or not you are signed in.`,
    },
    {
        name: 'Your savings on your profile',
        meaning: `The total, the number of stores and up to ${N.profileRecent} recent savings, counted from the savings uploaded to your account. It needs a sign-in and Sync my savings switched on.`,
    },
    {
        name: 'Download my data',
        meaning:
            'A JSON file from the Data & privacy section of your profile. It includes your synced savings.',
    },
]

export const COUPON_SAVINGS_SECTIONS: readonly CouponSavingsSection[] = [
    {
        id: 'what-counts',
        heading: 'What counts as a saving',
        paragraphs: [
            `Caramel records a saving only when a code made the cart total go down by an amount it could measure. It reads the amounts in the cart before it tries codes and the total once a code is applied, and the saving is the drop measured from the smallest earlier amount that is still at or above the new total. If the store takes the code back, nothing is recorded. An amount of zero is not recorded, and neither is a code that was applied but whose effect could not be measured.`,
            `The amount is rounded to two decimals, in the currency of the symbol it read on the page. A plain dollar sign is recorded as US dollars, so a store that prices in Canadian or Australian dollars is recorded in US dollars. It is Caramel's own reading of the page while the code is applied, not a figure from the store's receipt or order confirmation.`,
        ],
    },
    {
        id: 'popup',
        heading: 'See your total in the extension popup',
        paragraphs: [
            `Once there is a saving to add up, the popup shows You've saved followed by the total. Savings in different currencies are not added together: each currency has its own amount, joined with a plus sign.`,
            `The popup adds up the list kept in this browser. That list holds the ${N.deviceHistory} most recent savings. When it is over that size, savings already copied to your account, or refused by it, are removed first, oldest first, and if that is still not enough the oldest remaining ones are dropped. So the popup total covers at most the ${N.deviceHistory} most recent savings in this browser.`,
            `Savings recorded while you are signed in belong to that account, and another account in the same browser does not see them. Savings recorded while nobody is signed in are shown to whoever uses the browser.`,
        ],
    },
    {
        id: 'sync',
        heading: 'Keep your savings on your Caramel account',
        paragraphs: [
            `Sync is off until you switch it on. The Sync my savings switch is in the extension's settings when you are signed in, and in the Your savings section of your profile.`,
            `For each saving, the upload carries the store, the coupon code (empty for an automatic discount), the amount and currency, the time, the catalog coupon the code came from when Caramel knew it, and a random id so that a repeated upload of the same saving is ignored. The upload has no field for what you bought, your cart or your order details.`,
            `Sync starts from the moment the extension knows it is on: when you switch it on in the popup, or the next time you open the popup after switching it on in your profile. A saving recorded before that, while sync was off or while you were signed out, stays on the device and is not uploaded later.`,
            `The account has the last word: Caramel's website refuses an upload when the account's sync setting is off, and the extension then switches its own copy of the setting off and keeps those savings on the device. The switch belongs to the account, not to one browser: when you open the popup while signed in, the extension updates its own copy of the setting from your account. Uploads run in the background after a saving is recorded and when you open the popup with sync on. A failed upload stays queued for the next try. If the account refuses one saving as invalid, Caramel keeps it on the device, marks it and does not send it again.`,
        ],
    },
    {
        id: 'profile',
        heading: 'See your savings on your profile',
        paragraphs: [
            `Open grabcaramel.com/profile while signed in, or choose Manage account in the extension's settings, which opens the Your savings section. With sync on and at least one saving uploaded, it shows You've saved with the largest total, the number of stores and the month of your first saving. A total in another currency is listed on its own line, not added to the first.`,
            `Under Recent savings, each row shows the store, the coupon code (or automatic discount when there was none), the date and the amount. Caramel returns up to ${N.profileRecent} of your most recent savings, and the page shows the first ${N.profileFirstRows} until you choose Show all.`,
            `With sync off, the section says new savings stay on your device and, if your account already holds savings, that they are still there. With sync on and nothing uploaded yet, it says there is nothing to show.`,
        ],
    },
    {
        id: 'turn-off-delete',
        heading: 'Turn sync off, download or delete your history',
        paragraphs: [
            `Switching sync off stops new uploads. It does not remove the savings already on your account.`,
            `In the Data & privacy section of your profile, Download my data gives you a JSON file that includes your synced savings. Delete my data removes your synced savings history, together with the stores you follow, your coupon reports and the coupon boxes your extension found, takes your details off the store requests and shared codes you sent, and keeps your account and sign-in. It does not switch sync off, so if you want no new uploads, switch sync off as well.`,
            `The list kept inside the extension is a separate copy on your device. Deleting data on your account removes what is stored on the account, and deleting the account itself removes your savings too.`,
        ],
    },
    {
        id: 'missing',
        heading: 'Why a saving may not show up',
        paragraphs: [
            `The cart total could not be read on that store, or it did not go down, so there was no measured amount to record.`,
            `No code beat what the cart already had, so no saving was recorded.`,
            `Sync was off, or you were signed out, when the saving was recorded. Those savings stay on the device.`,
            `The list in this browser is past ${N.deviceHistory} savings, so older ones dropped off the popup total.`,
        ],
    },
]

export const COUPON_SAVINGS_FAQ: ReadonlyArray<{
    question: string
    answer: string
}> = [
    {
        question: 'How does Caramel work out how much I saved?',
        answer: `It compares the cart total read from the store before it tries codes with the cart total after a code is applied, and records the drop, measured from the smallest earlier amount that is still at or above the new total, when it is above zero. It is Caramel's own reading of the page, not a figure from the store's receipt.`,
    },
    {
        question: 'Is my savings history sent to Caramel automatically?',
        answer: `No. Each measured saving is kept in the extension on your device, whether or not you are signed in. It is uploaded to your Caramel account only when you are signed in and have switched on Sync my savings, and only for savings recorded after the extension knows sync is on.`,
    },
    {
        question: 'Why is the total in the popup different from my profile?',
        answer: `They add up different lists. The popup adds up the savings kept in this browser, at most the ${N.deviceHistory} most recent, including ones recorded while signed out. The profile adds up the savings uploaded to your account since you switched sync on.`,
    },
    {
        question: 'Can I see savings from another browser?',
        answer: `On your profile, yes: savings uploaded from each browser where you were signed in with sync on are listed together. The popup in another browser shows the list kept in that browser, not the account's savings.`,
    },
    {
        question: 'Are savings in different currencies added together?',
        answer: `No. The popup and the profile keep a separate total for each currency, so dollars are not added to euros.`,
    },
    {
        question: 'Does switching sync off delete what was uploaded?',
        answer: `No. It stops new uploads. The savings already on your account stay until you delete them with Delete my data, or delete your account, in the Data & privacy section of your profile, and you can download them first with Download my data.`,
    },
]
