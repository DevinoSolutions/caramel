// The content of /request-a-store: how a shopper asks Caramel to support a
// store it does not cover yet, where the request form shows up, what the
// address check accepts, what is saved, what is and is not promised, and what
// happens to the request when the account behind it goes.
//
// WHY THIS PAGE: "how do I get a coupon extension to support my store?" is a
// question a shopper or a store owner asks. Caramel answers it today in one
// FAQ sentence ("open the store's page on Caramel and use Request Support");
// no page covers where the form is, what it refuses, what is saved or what
// the thank-you message does and does not mean. /supported-stores is a search
// page and /coupon-code-not-working is about checkout messages, so neither
// covers the intent.
//
// WHERE EACH CLAIM COMES FROM (rule for each edit): tests/unit/
// storeRequestGuide.test.tsx reads the sources below, calls the real functions
// and the real route where it can, and fails when the page drifts from them.
// - The form, its labels and messages: src/components/supported-site/
//   suggestion-form.tsx.
// - Where it is shown: src/components/supported-site/search-section.tsx (after
//   a search that finds nothing) and src/app/(marketing)/coupons/[store]/
//   page.tsx (unknownStore); the home page button: src/components/
//   SupportedSection.tsx.
// - The address reading, the route, its refusals and what it saves:
//   src/lib/siteSuggestions.ts (normalizeSuggestedDomain, recordSiteSuggestion),
//   src/app/api/sites/suggest/route.ts, src/lib/storeDomain.ts.
// - The limits: src/lib/siteSuggestionIntake.ts (the 24-hour window, the daily
//   ceiling, the same-person rule) and src/lib/anonymousWriteQuota.ts (the
//   hourly allowance per network address).
// - The statuses and who can send the email: src/lib/siteSuggestions.ts
//   (statuses, notifySupportedRequesters), src/app/api/ingest/site-suggestions/
//   notify/route.ts, src/lib/env.ts (the automatic-send setting and its
//   default) and the email itself: src/lib/siteSuggestionNotices.ts.
// - Download, Delete my data, deleting the account: src/lib/
//   siteSuggestionIdentity.ts, src/lib/profile/accountExport.ts, src/app/api/
//   account/*, src/app/profile/sections/DataPrivacySection.tsx.
// Written on 1 January 2027 from reading the source, plus one read of a live
// store page's markup and the live supported stores page. No request was sent
// to the live site and no account was used, so what the page says about the
// form is what the source does, not something observed.

export const STORE_REQUEST_PATH = '/request-a-store'

/** The day the page was written from the source (see the note at the top). */
export const STORE_REQUEST_CHECKED_ON = new Date('2027-01-01T00:00:00Z')

/** Each number the page states. The test ties each one to its source. */
export const STORE_REQUEST_NUMBERS = {
    /** Longest store address the route accepts (characters). */
    addressMax: 2048,
    /** Longest email address the route accepts (characters). */
    emailMax: 320,
    /** Hours inside which the same person asking for the same store counts once. */
    sameStoreHours: 24,
    /** Requests saved per rolling 24 hours across everyone. */
    dailyCeiling: 1000,
    /** Requests one network address can send per hour. */
    hourlyAllowance: 10,
    /** Characters of the browser's self-description that are kept. */
    browserChars: 512,
    /** Saved requests per rolling 24 hours after which the team notification email is no longer sent. */
    teamEmailBudget: 40,
} as const

const N = STORE_REQUEST_NUMBERS

export type StoreRequestSection = {
    id: string
    heading: string
    paragraphs: readonly string[]
}

export const STORE_REQUEST_BODY = {
    heading: 'Request a store: ask Caramel to support a store',
    summary: `To ask Caramel to support a store, open the store's page on grabcaramel.com (/coupons followed by its domain) or search for it on the supported stores page. When Caramel does not cover the store, a Request Support form appears. Type the store's website, add an email address if you want to be told, and press Request Support. Caramel saves the request under the store's domain and refuses an address that is not a real store host. The form's own wording is hopeful (“Let us know and we’ll add it!”), but what Caramel saves is a note with a status: it sets no date, and nothing in it makes Caramel add the store.`,
    jumpHeading: 'On this page',
    checksHeading: 'What the request is checked for',
    checksLabels: { name: 'Check', meaning: 'What happens' },
    faqHeading: 'Questions about requesting a store',
    installLead: 'Want codes tried at checkout for you?',
    installBody: 'Caramel tests coupon codes at checkout. Open source.',
    onwardBefore: 'Know a code for a store Caramel covers? Read ',
    submitLink: 'how to submit a coupon code',
    onwardBetween: '. To see the stores Caramel already covers, open the ',
    storesLink: 'supported stores page',
    onwardAfter: '.',
    checkedNote: ", from how Caramel's website works as of that date.",
} as const

/** The messages the form and the route show. The test finds each in its source. */
export const STORE_REQUEST_MESSAGES = {
    noDot: 'Please enter the store’s website, like store.com.',
    notAStore: 'Please enter a store URL (e.g. https://store.com)',
    hourly: 'You have sent a lot of store requests. Please try again later.',
    daily: 'We have received a lot of store requests today. Please try again tomorrow.',
    thanksEmail:
        'Thanks! We’ll email <your email> once <the address> is supported',
    thanksNoEmail: 'Thanks! We’ll look into supporting <the address> soon',
    searchFailed: 'The search didn’t go through. Please try again.',
} as const

const M = STORE_REQUEST_MESSAGES

/** The email's subject with the store's domain left as a placeholder. */
export const STORE_REQUEST_EMAIL_SUBJECT =
    '<store domain> is now supported in Caramel'

export const STORE_REQUEST_CHECKS: ReadonlyArray<{
    name: string
    meaning: string
}> = [
    {
        name: 'The address names a real store host',
        meaning: `The form first refuses an address whose host has no dot and says: ${M.noDot} Caramel then reads the host from what you typed: capitals become lowercase, a trailing dot and a leading www. are dropped, and other subdomains stay as typed. The path after the host is not part of the store's name. The host can hold only letters, digits, dots and hyphens. One that is only a public suffix such as co.uk, or a name Caramel does not know as a domain ending such as localhost, is refused with: ${M.notAStore}`,
    },
    {
        name: 'Size and characters',
        meaning: `Spaces around the address and the email are trimmed first. The address can then be 1 to ${N.addressMax} characters, the email up to ${N.emailMax} characters and shaped like an email address. An address or an email that holds a control character, such as a line break inside the text, is refused and nothing is saved.`,
    },
    {
        name: 'Your hourly allowance',
        meaning: `${N.hourlyAllowance} requests in an hour from one network address (an IPv6 address counts by its first 64 bits). The count is not kept across a restart of the site. The next one is refused with: ${M.hourly} Only a request that names a real store host uses up the allowance.`,
    },
    {
        name: 'Not asked already',
        meaning: `The same store asked for again inside ${N.sameStoreHours} hours by the same person, told apart by the email address (capitals ignored) or, when there is no email, by the account, gets the normal thanks and is not saved a second time. A request that carries neither an account nor an email counts as the same person as another request that carries neither.`,
    },
    {
        name: 'Caramel’s daily ceiling',
        meaning: `${N.dailyCeiling} new requests in a rolling 24 hours across everyone. Past that, the form shows: ${M.daily} Nothing is saved.`,
    },
]

export const STORE_REQUEST_SECTIONS: readonly StoreRequestSection[] = [
    {
        id: 'steps',
        heading: 'How to request a store',
        paragraphs: [
            `There are two places. On the supported stores page, type a store name or website in the search box: when the search finds no store, the request form opens in place of the results. Or open the store's own page on Caramel, at /coupons followed by its domain: for a real domain that Caramel does not cover, the page shows the same form with the address already filled in as https:// followed by the domain.`,
            `The Request a Store button on the home page leads to the supported stores page, not straight to a form. On the supported stores page the form shows only after a search has found nothing.`,
            `Type the store's website, such as store.com. Starting it with https:// is optional.`,
            `Add an email address if you want to be told. The field is optional. If you are signed in and your account has an email, Caramel uses it instead of what you type in the field.`,
            `Press Request Support. The button reads Request Support for, followed by the address. The thank-you message is ${M.thanksEmail} when you gave an email and ${M.thanksNoEmail} when you did not. It is the form's own wording and it also shows when the request was a repeat that was not saved again, so read the next sections for what is and is not promised.`,
            `When Caramel refuses the request, the form shows Caramel's message and keeps what you typed, so you can correct it.`,
        ],
    },
    {
        id: 'saved',
        heading: 'What Caramel saves',
        paragraphs: [
            `A saved request holds the store's domain, the address as you typed it, the time, a status, the note that it came from the website form, and a short description of your browser: the first ${N.browserChars} characters of what the browser sends about itself.`,
            `It also holds who asked. Signed in, it holds your account and, when the account has one, its email; when the account has none, the email you typed. Signed out, it holds the email you typed, if you typed one, and no account.`,
            `The status starts as new. The later values are imported, rejected, unsupported and supported, and Caramel sets them, not you. The form does not show the status. It appears in the file you get from Download my data.`,
            `The form's own wording is hopeful: “Let us know and we’ll add it!” above the fields and “soon” in the thank-you message. What Caramel saves is a note with a status, and nothing in it sets a date or makes Caramel add the store. Some requests end as rejected or unsupported, and the page cannot say how long a request waits.`,
            `Each saved request also triggers a notification email to Caramel's team. It names the address you typed, the store's domain and, when the request has them, the email and account id. It goes out when the request is saved, so taking your details off the request later does not recall it. Once ${N.teamEmailBudget} requests have been saved in a rolling 24 hours, later ones in that window are saved without this email.`,
        ],
    },
    {
        id: 'email',
        heading: 'Do you get an email?',
        paragraphs: [
            `The thank-you message says Caramel emails you once the store is supported. What exists behind that sentence is narrower. An email is sent only for a request that carries an email address, whose status is supported, that has not been emailed already, and whose store has at least one code in Caramel's catalog when the send is made. Without a code the request stays waiting for a later send.`,
            `The send is triggered either by someone on the Caramel side or, where a setting that is off unless someone turns it on has been switched on, automatically when the store is marked supported. Neither has a promised time.`,
            `The email has the subject ${STORE_REQUEST_EMAIL_SUBJECT}. It says you asked for the store, that the Caramel extension can try the codes it has at checkout and that some may not work, and it links to the store's page on Caramel. It ends by saying you can ignore it if you did not ask.`,
            `One email goes to each address for each store, however many times that person asked. The form has no step that asks you to confirm the address, so type your own. A request without an email address cannot be answered by email.`,
        ],
    },
    {
        id: 'your-data',
        heading: 'Your requests and your data',
        paragraphs: [
            `The Data & privacy section of your profile counts the store requests tied to your account. A request is tied to you by your account, or by the email on your account, which also finds requests you made while signed out with that same email.`,
            `Download my data includes a list of those requests, each with the store, its status and the date.`,
            `Delete my data takes your account, your email and the browser details off those requests and empties the address you typed. The request itself stays with its store and status, because other people may have asked for the same store. Deleting your account does the same to them.`,
            `After Delete my data, no “store is supported” email can go out for those requests, because the email address is gone. A request made while signed out with no email carries no account and no email, so neither the download nor Delete my data finds it.`,
        ],
    },
    {
        id: 'missing',
        heading: 'Why you do not see the form',
        paragraphs: [
            `Caramel already covers the store. Its page shows the coupon list, and an add-a-code form for signed-in shoppers, in place of a request form.`,
            `The address did not give Caramel a store domain to read, so the store page has nothing to offer a request for.`,
            `Caramel could not check whether it covers the store. The store page then shows no form, rather than invite a request for a store it may already cover.`,
            `The search box holds fewer than two characters, so no search has run yet.`,
            `On the supported stores page, the search found stores, so there is no form. Or the search itself failed and the page shows ${M.searchFailed} with a Search again button and no form.`,
            `The extension has no request form. Make the request on the website, on the store's page or on the supported stores page.`,
        ],
    },
]

export const STORE_REQUEST_FAQ: ReadonlyArray<{
    question: string
    answer: string
}> = [
    {
        question: 'How do I ask Caramel to support a store?',
        answer: `Open the store's page on grabcaramel.com (/coupons followed by its domain) or search for the store on the supported stores page. When Caramel does not cover it, a Request Support form appears. Type the store's website, add an email address if you want to be told, and press Request Support.`,
    },
    {
        question: 'Does Caramel promise to add a store I request?',
        answer: `No. The form's wording is hopeful (“Let us know and we’ll add it!”), but it does not commit Caramel to the store. It saves the request with a status that starts as new. Caramel sets the later statuses, which include rejected and unsupported, and nothing in the form gives a date.`,
    },
    {
        question: 'Do I get an email when the store is added?',
        answer: `Only if you gave an email address (or are signed in with an account that has one), the request is marked supported and the store has at least one code in Caramel's catalog, and then only when a send is triggered: by someone on the Caramel side or by an automatic setting that is off unless turned on. The email carries the subject ${STORE_REQUEST_EMAIL_SUBJECT} and links to the store's page.`,
    },
    {
        question: 'Do I need an account to request a store?',
        answer: `No. The form works signed out. An email address is optional, and you can leave it blank. Signed in, Caramel saves your account and, when it has one, its email (otherwise the email you typed), which lets the profile count the request and lets Delete my data find it.`,
    },
    {
        question: 'How many stores can I request?',
        answer: `${N.hourlyAllowance} requests an hour from one network address. Asking for the same store again inside ${N.sameStoreHours} hours as the same person counts once. Across everyone Caramel saves up to ${N.dailyCeiling} new requests in a rolling 24 hours.`,
    },
    {
        question: 'Can I delete a store request I made?',
        answer: `Delete my data, and deleting your account, take your account, email and browser details off your requests and empty the address you typed. The request stays with its store and status, without you attached.`,
    },
]
