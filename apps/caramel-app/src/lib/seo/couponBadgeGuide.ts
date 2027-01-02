// The content of /verified-coupon-codes: what the Verified, Unverified and
// restriction labels on a Caramel coupon code mean, the two ways a code gets
// the Verified label, the lines shown under a code, how shopper reports move a
// code, how a store's list is ordered and what a label does not tell you.
//
// WHY THIS PAGE: "what does verified mean on a coupon code?" is a question a
// shopper asks before trusting a code, and a developer asks before reading a
// status field from the coupon API. Caramel shows the label on every store
// page but no page explains it: /coupon-code-not-working is about messages a
// store prints at checkout, /submit-coupon-code mentions the Unverified label
// only for a code someone adds, and /coupon-api lists the JSON fields without
// saying how a label is reached.
//
// WHERE EACH CLAIM COMES FROM (rule for each edit): tests/unit/
// couponBadgeGuide.test.tsx reads the sources below, calls the real functions
// and renders the real card where it can, and fails when the page drifts from
// them.
// - The labels, their colours, which statuses are listed, the 24-hour window,
//   the Verified-from-a-minimum form, the failure thresholds and the 30-day
//   window: src/lib/coupons.ts (STATUS_TABLE, couponBadge, minimumSpendText,
//   isRecentlyFailing, keepsFailing, isRecentlyRefused).
// - The lines under a code (Worked, Tried in the shop, Reported not working),
//   their limits and their hover texts: src/lib/relativeTime.ts,
//   src/components/coupons/coupon-card.tsx, coupon-status-badge.tsx.
// - Who can stamp a success and the reporter weights: src/lib/couponSignals.ts
//   (recordWorked, REPORTER_WEIGHT, CLEARING_WORKED_WEIGHT),
//   src/lib/checkoutWorkedStamp.ts, src/lib/accountReputation.ts.
// - The collapsed group: src/components/coupons/FailingCodesDisclosure.tsx.
// - The order of a store's codes: src/lib/couponsRepo.ts (storeRankingOrderSql,
//   proofTierSql), read through listStoreCoupons in the test.
// Written on 2 January 2027 from reading the source, plus reads of the live
// home page and live store pages (which show the Verified and Unverified
// labels and the Worked and Tried in the shop lines today). No label for a
// restricted code, and no Reported not working group, was seen live, so what
// the page says about them is what the source does, not something observed.
import {
    COUPON_STATUSES,
    STATUS_META,
    WORKED_VERIFIED_WINDOW_HOURS,
    type CouponStatusTier,
} from '@/lib/coupons'

export const COUPON_BADGE_PATH = '/verified-coupon-codes'

/** The day the page was written from the source (see the note at the top). */
export const COUPON_BADGE_CHECKED_ON = new Date('2027-01-02T00:00:00Z')

/** Each number the page states. The test ties each one to its source. */
export const COUPON_BADGE_NUMBERS = {
    /** Hours a shopper's success keeps an Unverified code reading Verified. */
    verifiedWindowHours: WORKED_VERIFIED_WINDOW_HOURS,
    /** Days a Worked line stays under a code. */
    workedLineDays: 7,
    /** Days after which our own try of a code in the shop is no longer shown. */
    tryLineDays: 90,
    /** Failure weight at which a code reads Reported not working and sinks. */
    sinkWeight: 4,
    /** Failure weight at which a code goes into the collapsed group. */
    collapseWeight: 6,
    /** Days a failure report counts for. */
    reportDays: 30,
    /** Weight of one established account. */
    accountWeight: 2,
    /** Weight of one anonymous network or young account. */
    networkWeight: 1,
    /** Most those lower-weight reporters add together. */
    networkWeightCap: 1,
    /** Established accounts needed to reach the sink weight. */
    accountsToSink: 2,
    /** Established accounts needed to reach the collapse weight. */
    accountsToCollapse: 3,
} as const

const N = COUPON_BADGE_NUMBERS

/** The label texts, read from the one table the site draws its badges from. */
const labelsOfTier = (tier: CouponStatusTier): readonly string[] =>
    COUPON_STATUSES.filter(status => STATUS_META[status].tier === tier).map(
        status => STATUS_META[status].label,
    )

export const COUPON_BADGE_LABELS_TEXT = {
    verified: STATUS_META.valid.label,
    unverified: STATUS_META.pending.label,
    /** The four amber labels, in table order. */
    amber: labelsOfTier('amber'),
    /** The two red labels: the ones a listing leaves out. */
    red: labelsOfTier('red'),
}

const L = COUPON_BADGE_LABELS_TEXT

/** The lines the card shows under a code, as the card words them. */
export const COUPON_BADGE_LINES = {
    justWorked: 'Just worked',
    workedHours: 'Worked 3h ago',
    workedDays: 'Worked 2d ago',
    triedWorked: 'Tried in the shop 3h ago: it worked',
    triedRefused: 'Tried in the shop 2d ago: refused',
    reported: 'Reported not working 2h ago',
    reportedHover:
        'Based on reports from shoppers and the Caramel extension, not a check we ran.',
    triedHover: 'Caramel tried this code in the shop itself.',
    recentWorkHover: `A Caramel shopper applied this code successfully in the last ${N.verifiedWindowHours} hours`,
    newCustomers: 'New customers only',
    collapsed: 'codes reported not working',
} as const

const T = COUPON_BADGE_LINES

export type CouponBadgeSection = {
    id: string
    heading: string
    paragraphs: readonly string[]
}

export const COUPON_BADGE_BODY = {
    heading: 'What “Verified” means on a Caramel coupon code',
    summary: `On Caramel, “${L.verified}” means one of two things about a coupon code. Either the code's status in Caramel's catalog is valid, which Caramel's own code checking sets, or a shopper's successful apply of a code that would otherwise read ${L.unverified} was stamped in the last ${N.verifiedWindowHours} hours from a shopper's report. It is a label on Caramel's record of the code, not a promise for your basket: a store can refuse the code for your items, your account or the date, and the record can be older than your visit.`,
    jumpHeading: 'On this page',
    labelsHeading: 'What each label says',
    labelsColumns: { name: 'Label', meaning: 'What it says' },
    faqHeading: 'Questions about Verified coupon codes',
    installLead: 'Want codes tried at checkout for you?',
    installBody: 'Caramel tests coupon codes at checkout. Open source.',
    onwardBefore: 'Shoppers who hit a refusal can read ',
    refusedLink: 'what the checkout message means',
    onwardBetween: '. Developers can read the same fields in the ',
    apiLink: 'coupon API',
    onwardAfter: '.',
    checkedNote: ", from how Caramel's website works as of that date.",
} as const

/** The rows of the table: one per label (the four amber labels share a row). */
export const COUPON_BADGE_LABELS: ReadonlyArray<{
    name: string
    meaning: string
}> = [
    {
        name: L.verified,
        meaning: `Green. The code's catalog status is valid, or a shopper's success in the last ${N.verifiedWindowHours} hours switched an ${L.unverified} code to this label. The first two sections below say how each is reached.`,
    },
    {
        name: `${L.verified} from <amount>`,
        meaning: `Green, with a minimum spend named, such as ${L.verified} from $30. It shows only for a code that Caramel's checking saw refused below that amount and accepted above it, with the amount and its currency recorded. A code whose store only said to spend more stays ${L.unverified}.`,
    },
    {
        name: L.amber.join(', '),
        meaning: `Amber. The code's catalog status carries a restriction a shopper could trip over, for example a code that applies to one category. A shopper's success does not switch these to green: a code that worked in one basket can still fail in yours. Each label is fixed text and does not list the items the restriction covers.`,
    },
    {
        name: L.unverified,
        meaning: `Grey. Caramel holds no proof either way. The code was collected and not checked yet, a check is waiting or running, the store answered in a way the check could not read, the check itself failed, the store asked for a signed-in account or a saved session, or the check's basket did not reach the code's minimum spend. It still shows on the page, and the label is not a finding that the code fails.`,
    },
    {
        name: L.red.join(', '),
        meaning: `Red. Caramel's listings leave these out: they read only the statuses that can be shown, and these two are not among them.`,
    },
]

export const COUPON_BADGE_SECTIONS: readonly CouponBadgeSection[] = [
    {
        id: 'catalog',
        heading: 'Way one: the code’s status in the catalog',
        paragraphs: [
            `A code whose catalog status is valid shows ${L.verified}. Caramel's own code checking sets that status, and the website shows it as it finds it: the badge carries no date, so it cannot tell you when the check last ran.`,
            `When the catalog holds a short note about how a code was checked, a card with a green badge shows that note under the code's title. The badge's hover text shows the same note for a badge that comes from the catalog.`,
            `A store's list leaves out the codes whose status is ${L.red.join(' or ')}. The other statuses can be listed, each with the label in the table above.`,
        ],
    },
    {
        id: 'recent-success',
        heading: 'Way two: a shopper’s recent success',
        paragraphs: [
            `The Caramel extension reports a successful apply at checkout. When a code that reads ${L.unverified}, or has no status, has a success stamped within the last ${N.verifiedWindowHours} hours, the card shows ${L.verified} in its place. The badge's hover text then says: ${T.recentWorkHover}. Past ${N.verifiedWindowHours} hours the card goes back to the catalog's label.`,
            `This is worked out when the page is drawn. Nothing rewrites the code's catalog status, and the catalog's next update still decides that status. Amber and red codes are not switched: a success in one basket does not lift a restriction.`,
            `Only some reports move the stamp. A report from an established account does. A report from an anonymous network, from a young account, or from an established account past its daily limit is accepted and does not move it, however many of them agree. An established account is one older than a number of days that Caramel sets. A shopper's checkout capture can also stamp a code, when the shopper listed that code themselves or has an established account.`,
            `So the second way rests on one shopper's report that a code worked, from an account Caramel trusts to say so. It is not a check Caramel ran. A code that a shopper added can be stamped by that same shopper, so the label on it rests on that one report.`,
        ],
    },
    {
        id: 'under-code',
        heading: 'The lines under a code',
        paragraphs: [
            `“${T.justWorked}”, “${T.workedHours}” or “${T.workedDays}” comes from the last stamped success. It reads “${T.justWorked}” under an hour, then whole hours, then whole days, and it is not shown once the stamp is more than ${N.workedLineDays} days old. It outlasts the ${N.verifiedWindowHours}-hour window that switches the label, so a code can show a Worked line and still read ${L.unverified}.`,
            `On a store's own page, “${T.triedWorked}” or “${T.triedRefused}” is Caramel's own last try of the code in the shop, and its hover text says so. It is shown while the try is at most ${N.tryLineDays} days old, and not when a shopper report newer than the try says the opposite. After ${N.workedLineDays} days it gives a date in place of the hours or days. A code whose last try was refused does not show the green label.`,
            `“${T.reported}” is shown when failure reports from shoppers and the extension add up to the weight in the next section. Its hover text says: ${T.reportedHover} While it shows, the Worked line and the switch to ${L.verified} are dropped from that card.`,
            `“${T.newCustomers}” is shown when the catalog marks a code as working only for a new account at the store.`,
        ],
    },
    {
        id: 'reports',
        heading: 'How shopper reports move a code',
        paragraphs: [
            `A failure report counts once per code for each distinct reporter, and a reporter has a weight: ${N.accountWeight} for an established account, ${N.networkWeight} for an anonymous network or a young account. The lower-weight reporters add at most ${N.networkWeightCap} together.`,
            `A code reads “${T.reported.replace(' 2h ago', '')}” and sinks below the others when the weights add up to ${N.sinkWeight} and the latest report is within ${N.reportDays} days. That takes at least ${N.accountsToSink} established accounts: one established account plus all the lower-weight reporters together reaches ${N.accountWeight + N.networkWeightCap}. A failure report older than ${N.reportDays} days no longer counts.`,
            `At a weight of ${N.collapseWeight}, which takes ${N.accountsToCollapse} established accounts, the code moves into a group at the end of the list that reads, for example, “2 ${T.collapsed}”. The group is closed until you open it. Its codes stay on the page and can be copied, and the page says they may still work for you.`,
            `A success report from an established account within its daily limit, made after a failure report, clears that failure. These are reports, not checks: a code is moved down or into the closed group, and is not removed.`,
        ],
    },
    {
        id: 'order',
        heading: 'How a store’s codes are ordered',
        paragraphs: [
            `In the list of a store's codes, the first group is codes whose status is valid, or that carry a proven minimum spend. The second is the amber restricted codes, and the third is the rest. Inside a group, a code that a shopper report refused goes after the ones no report refused, and the most recently proven codes lead the first group.`,
            `A code with enough failure reports to read “${T.reported.replace(' 2h ago', '')}” goes below these groups, and the closed group comes last. A ${L.verified} label earned only from a shopper's recent success does not move a code up: the order reads the catalog status, not the stamp.`,
        ],
    },
    {
        id: 'limits',
        heading: 'What a label does not tell you',
        paragraphs: [
            `A label describes Caramel's record of the code, which can be older than your visit. A store can refuse a code for reasons the label does not show: the items in your basket, a minimum spend, a date, or an account that is not new.`,
            `${L.unverified} is the absence of proof, not a report that the code fails, and ${L.verified} is a record of proof, not a promise. Caramel words the failure line as a report because it comes from shoppers and the extension, and a single report is weak: that is why the reports are weighted as above.`,
            `Where to see the labels: on a store's page, at /coupons followed by the store's domain, on the coupons page, and on the home page in the list of codes that just worked.`,
        ],
    },
]

export const COUPON_BADGE_FAQ: ReadonlyArray<{
    question: string
    answer: string
}> = [
    {
        question: 'What does Verified mean on a coupon code?',
        answer: `On Caramel it means the code's catalog status is valid, or a shopper's successful apply of an Unverified code was stamped in the last ${N.verifiedWindowHours} hours. The first comes from Caramel's own code checking; the second is a shopper's report. It is a label on Caramel's record, not a promise for your basket.`,
    },
    {
        question: 'Can a Verified coupon code still be refused?',
        answer: `Yes. A store can refuse a code for the items in your basket, a minimum spend, the date or your account, and the label can be older than your visit. The card may also show a line such as “${T.triedRefused}” or “${T.reported}”, which is newer information than the badge, and a code that keeps failing, or whose last try was refused, does not show the green label.`,
    },
    {
        question: 'What does Unverified mean on a coupon code?',
        answer: `Caramel holds no proof either way. The code may not have been checked yet, a check may be waiting or may have failed, or the store answered in a way the check could not read. It is still shown, and it is not a finding that the code fails.`,
    },
    {
        question: 'Why did a code change from Unverified to Verified?',
        answer: `Either the catalog's status for it became valid, or a success was stamped for it within the last ${N.verifiedWindowHours} hours, in which case the badge's hover text says a Caramel shopper applied it successfully. The second reverts to the catalog's label after ${N.verifiedWindowHours} hours unless a new success is stamped.`,
    },
    {
        question: 'Why does a code say Reported not working?',
        answer: `Failure reports from shoppers and the extension added up to a weight of ${N.sinkWeight} within ${N.reportDays} days, which takes at least ${N.accountsToSink} established accounts. The code moves down the list. It is not removed, and it is not a check Caramel ran.`,
    },
    {
        question: 'Where can I see these labels?',
        answer: `On a store's page (/coupons followed by its domain), on the coupons page and on the home page. Developers can read the status and the report fields in the coupon API's JSON.`,
    },
]
