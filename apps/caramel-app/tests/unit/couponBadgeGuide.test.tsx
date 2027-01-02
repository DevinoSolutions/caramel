// @vitest-environment jsdom
import AppsPageClient from '@/app/(marketing)/apps/AppsPageClient'
import CodeRefusedPage from '@/app/(marketing)/coupon-code-not-working/page'
import SubmitCouponCodePage from '@/app/(marketing)/submit-coupon-code/page'
import VerifiedCouponCodesPage, {
    metadata,
} from '@/app/(marketing)/verified-coupon-codes/page'
import { GET as getLlmsFull } from '@/app/llms-full.txt/route'
import { GET as getLlms } from '@/app/llms.txt/route'
import { GET as getMarkdownTwin } from '@/app/md/[...path]/route'
import CouponCard from '@/components/coupons/coupon-card'
import { PROVEN_BY_RECENT_WORK_TITLE } from '@/components/coupons/coupon-status-badge'
import FailingCodesDisclosure from '@/components/coupons/FailingCodesDisclosure'
import { stampCheckoutWorked } from '@/lib/checkoutWorkedStamp'
import {
    admitCouponReportVelocity,
    resetReportVelocityForTests,
} from '@/lib/couponReportVelocity'
import {
    COUPON_STATUSES,
    couponBadge,
    FAILING_MIN_FAIL_WEIGHT,
    FAILING_WINDOW_DAYS,
    isRecentlyFailing,
    isVisibleStatus,
    KEEPS_FAILING_MIN_FAIL_WEIGHT,
    keepsFailing,
    MAX_LOW_TRUST_FAIL_WEIGHT,
    minimumSpendText,
    PROVEN_COUPON_STATUSES,
    RESTRICTED_COUPON_STATUSES,
    SOURCE_DROPPED_MIN_DAYS,
    STATUS_META,
    WORKED_VERIFIED_WINDOW_HOURS,
} from '@/lib/coupons'
import {
    CLEARING_WORKED_WEIGHT,
    recordWorked,
    REPORTER_WEIGHT,
    reporterWeight,
} from '@/lib/couponSignals'
import {
    listCoupons,
    listStoreCoupons,
    writeWorkedSignal,
} from '@/lib/couponsRepo'
import { shopperVerificationText } from '@/lib/couponVerificationText'
import { faqPageJsonLd } from '@/lib/jsonLd'
import { DOCS_SECTIONS } from '@/lib/marketing/docsContent'
import {
    currentRealTry,
    formatFailedAgo,
    formatRealTry,
    formatWorkedAgo,
} from '@/lib/relativeTime'
import { CODE_REFUSED_PATH } from '@/lib/seo/codeRefusedGuide'
import { COUPON_API_PATH } from '@/lib/seo/couponApiGuide'
import {
    COUPON_BADGE_BODY,
    COUPON_BADGE_CHECKED_ON,
    COUPON_BADGE_FAQ,
    COUPON_BADGE_LABELS,
    COUPON_BADGE_PATH,
    COUPON_BADGE_SECTIONS,
    COUPON_BADGE_LABELS_TEXT as L,
    COUPON_BADGE_NUMBERS as N,
    COUPON_BADGE_LINES as T,
} from '@/lib/seo/couponBadgeGuide'
import { markdownText } from '@/lib/seo/markdownTwins/content'
import { MARKDOWN_TWIN_PATHS } from '@/lib/seo/markdownTwins/registry.mjs'
import { isStackRefusalReason } from '@/lib/stackRefusal'
import { SurfaceProvider } from '@/lib/surface/SurfaceProvider'
import {
    shopperStatus,
    STORES_THAT_ACCEPT_ANY_CODE,
} from '@/lib/unprovenStores'
import { withLastRealTries } from '@/lib/withLastRealTries'
import type { Coupon } from '@/types/coupon'
import { cleanup, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// /verified-coupon-codes says what the labels on a coupon code mean and how a
// code reaches them. Every number is read from the source constant or probed
// by calling the real function at its boundary; the lines and hover texts are
// compared with what the real functions and the real card print; the card and
// the disclosure are RENDERED; the stamping rule and the clearing rule run the
// real recordWorked; the store order runs the real listStoreCoupons against a
// captured query. Sources are read with whitespace collapsed (CRLF checkouts).

vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: vi.fn() }))
vi.mock('@/components/growth/InstallCallout', () => ({ default: () => null }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), info: vi.fn() } }))
vi.mock('@/lib/authSecret', () => ({ authSecret: () => 'a'.repeat(64) }))

let capturedQueries: { sql: string; values: unknown[] }[] = []
const { fakeTx } = vi.hoisted(() => ({
    fakeTx: {
        $executeRaw: async () => 0,
        couponReport: {
            findFirst: async () => null,
            count: async () => 0,
            create: async () => ({}),
        },
        couponSignal: { findUnique: async () => null },
    },
}))
vi.mock('@/lib/prisma', () => ({
    default: {
        $transaction: (fn: (tx: unknown) => unknown) => fn(fakeTx),
        $queryRaw: (arg: { sql: string; values: unknown[] }) => {
            capturedQueries.push({ sql: arg.sql, values: arg.values })
            return Promise.resolve([])
        },
    },
}))
// Only the one writer recordWorked calls is replaced (to see what it is told);
// everything else in the repository module is the real code.
vi.mock('@/lib/couponsRepo', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/couponsRepo')>()),
    writeWorkedSignal: vi.fn(),
}))

beforeEach(() => {
    capturedQueries = []
})
afterEach(cleanup)

const APP_ROOT = resolve(__dirname, '../..')
/** Whitespace collapsed, so a pattern does not depend on line breaks or CRLF. */
const flat = (path: string): string =>
    readFileSync(resolve(APP_ROOT, path), 'utf8').replace(/\s+/g, ' ')

/** The page's own wording as plain text (JSON quoting of double quotes undone). */
const plain = (value: unknown): string =>
    JSON.stringify(value).replace(/\\"/g, '"')

const copy = plain([
    COUPON_BADGE_BODY,
    COUPON_BADGE_LABELS,
    COUPON_BADGE_SECTIONS,
    COUPON_BADGE_FAQ,
])

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const NOW = Date.parse('2027-01-02T12:00:00.000Z')
const ago = (ms: number): string => new Date(NOW - ms).toISOString()

const baseCoupon: Coupon = {
    id: '1',
    code: 'SAVE10',
    site: 'example.com',
    title: 'Save 10%',
    description: '10% off',
    rating: 4,
    discount_type: 'PERCENTAGE',
    discount_amount: 10,
    expiry: null,
    expired: false,
    timesUsed: 0,
}

function card(extra: Partial<Coupon>) {
    return render(
        <CouponCard now={NOW} coupon={{ ...baseCoupon, ...extra }} index={0} />,
    )
}

function mount() {
    return render(
        <SurfaceProvider>
            <VerifiedCouponCodesPage />
        </SurfaceProvider>,
    )
}

describe('the numbers the page states are the source constants', () => {
    it('the 24-hour window, the sink and collapse weights, the 30 days and the weights', () => {
        expect(N.verifiedWindowHours).toBe(WORKED_VERIFIED_WINDOW_HOURS)
        expect(N.sinkWeight).toBe(FAILING_MIN_FAIL_WEIGHT)
        expect(N.collapseWeight).toBe(KEEPS_FAILING_MIN_FAIL_WEIGHT)
        expect(N.reportDays).toBe(FAILING_WINDOW_DAYS)
        expect(N.networkWeightCap).toBe(MAX_LOW_TRUST_FAIL_WEIGHT)
        expect(N.accountWeight).toBe(REPORTER_WEIGHT.account)
        expect(N.networkWeight).toBe(REPORTER_WEIGHT.network)
    })

    it('the reporter weights are what reporterWeight returns', () => {
        expect(
            reporterWeight({ kind: 'user', userId: 'u', established: true }),
        ).toBe(N.accountWeight)
        expect(
            reporterWeight({ kind: 'user', userId: 'u', established: false }),
        ).toBe(N.networkWeight)
        expect(reporterWeight({ kind: 'ip', ip: '203.0.113.0' })).toBe(
            N.networkWeight,
        )
    })

    it('"at least 2 established accounts" to sink and "3" to collapse follow from the weights', () => {
        const reach = (accounts: number) =>
            accounts * N.accountWeight + N.networkWeightCap
        // With the lower-weight reporters at their cap, one account short of
        // the count stays under the threshold and the count reaches it.
        expect(reach(N.accountsToSink - 1)).toBeLessThan(N.sinkWeight)
        expect(N.accountsToSink * N.accountWeight).toBeGreaterThanOrEqual(
            N.sinkWeight,
        )
        expect(reach(N.accountsToCollapse - 1)).toBeLessThan(N.collapseWeight)
        expect(N.accountsToCollapse * N.accountWeight).toBeGreaterThanOrEqual(
            N.collapseWeight,
        )
        // The page's sentence: one account plus the lower-weight pool reaches 3.
        expect(N.accountWeight + N.networkWeightCap).toBe(3)
    })

    it('the sink and collapse weights are where the real predicates flip, inside the window', () => {
        const recent = (failWeight: number, ms = HOUR) => ({
            failWeight,
            lastFailedAt: ago(ms),
        })
        expect(isRecentlyFailing(recent(N.sinkWeight - 1), NOW)).toBe(false)
        expect(isRecentlyFailing(recent(N.sinkWeight), NOW)).toBe(true)
        expect(keepsFailing(recent(N.collapseWeight - 1), NOW)).toBe(false)
        expect(keepsFailing(recent(N.collapseWeight), NOW)).toBe(true)
        expect(
            isRecentlyFailing(recent(N.sinkWeight, N.reportDays * DAY), NOW),
        ).toBe(true)
        expect(
            isRecentlyFailing(
                recent(N.sinkWeight, N.reportDays * DAY + 60_000),
                NOW,
            ),
        ).toBe(false)
    })

    it('the Worked line stops after 7 days and our own try stops after 90', () => {
        expect(formatWorkedAgo(ago(N.workedLineDays * DAY), NOW)).toBe(
            `Worked ${N.workedLineDays}d ago`,
        )
        expect(formatWorkedAgo(ago(N.workedLineDays * DAY + 60_000), NOW)).toBe(
            null,
        )
        const tried = (ms: number) => ({
            lastRealTry: { at: ago(ms), result: 'works' as const },
        })
        expect(currentRealTry(tried(N.tryLineDays * DAY), NOW)).not.toBeNull()
        expect(
            currentRealTry(tried(N.tryLineDays * DAY + 60_000), NOW),
        ).toBeNull()
        // After 7 days the line gives a date in place of the days.
        expect(
            formatRealTry(
                { at: ago(N.workedLineDays * DAY), result: 'works' },
                NOW,
            ),
        ).toMatch(/ 7d ago: /)
        expect(
            formatRealTry(
                { at: ago(N.workedLineDays * DAY + 60_000), result: 'works' },
                NOW,
            ),
        ).toMatch(/ on [A-Z][a-z]{2} \d+: /)
    })

    it('a lone established success clears a failure, and a lower-weight one cannot', () => {
        expect(N.accountWeight).toBeGreaterThanOrEqual(CLEARING_WORKED_WEIGHT)
        expect(N.networkWeight).toBeLessThan(CLEARING_WORKED_WEIGHT)
    })
})

describe('the labels are the real ones, and the table says what the code does', () => {
    it('each label text is the one in the status table', () => {
        expect(L.verified).toBe('✓ Verified')
        expect(L.verified).toBe(STATUS_META.valid.label)
        expect(L.unverified).toBe('Unverified')
        for (const status of COUPON_STATUSES) {
            const { tier, label } = STATUS_META[status]
            if (tier === 'grey') expect(label).toBe(L.unverified)
        }
    })

    it('the amber row names exactly the amber labels, and the red row the two unlisted ones', () => {
        const amber = COUPON_STATUSES.filter(
            s => STATUS_META[s].tier === 'amber',
        ).map(s => STATUS_META[s].label)
        expect(amber).toHaveLength(4)
        const amberRow = COUPON_BADGE_LABELS.find(row =>
            row.meaning.startsWith('Amber.'),
        )
        expect(amberRow?.name.split(', ').sort()).toEqual([...amber].sort())
        expect([...RESTRICTED_COUPON_STATUSES].sort()).toEqual(
            COUPON_STATUSES.filter(s => STATUS_META[s].tier === 'amber').sort(),
        )
        const red = COUPON_STATUSES.filter(s => STATUS_META[s].tier === 'red')
        const redRow = COUPON_BADGE_LABELS.find(row =>
            row.meaning.startsWith('Red.'),
        )
        expect(redRow?.name.split(', ').sort()).toEqual(
            red.map(s => STATUS_META[s].label).sort(),
        )
        // Red statuses are the only ones a listing leaves out.
        for (const status of COUPON_STATUSES) {
            expect(isVisibleStatus(status)).toBe(
                STATUS_META[status].tier !== 'red',
            )
        }
        // Green is the proven tier (plus a proven minimum spend).
        expect(PROVEN_COUPON_STATUSES).toEqual(['valid'])
    })

    it('Verified from a minimum spend reads as the table says, and needs the amount', () => {
        const spend = minimumSpendText({
            minimumOrder: 30,
            minimumOrderCurrency: 'USD',
        })
        expect(spend).toBe('$30')
        expect(
            couponBadge('minimum_order_not_met', null, NOW, spend)?.label,
        ).toBe(`${L.verified} from $30`)
        expect(
            COUPON_BADGE_LABELS.some(row =>
                row.meaning.includes(`${L.verified} from $30`),
            ),
        ).toBe(true)
        expect(
            couponBadge('minimum_order_not_met', null, NOW, null)?.label,
        ).toBe(L.unverified)
        expect(
            minimumSpendText({ minimumOrder: 30, minimumOrderCurrency: null }),
        ).toBeNull()
    })

    it('an Unverified code switches to Verified inside 24 hours, and amber and red do not', () => {
        const inside = ago(N.verifiedWindowHours * HOUR)
        const outside = ago(N.verifiedWindowHours * HOUR + 60_000)
        for (const status of COUPON_STATUSES) {
            const tier = STATUS_META[status].tier
            const within = couponBadge(status, inside, NOW)
            const past = couponBadge(status, outside, NOW)
            expect(past?.label).toBe(STATUS_META[status].label)
            if (tier === 'grey') {
                expect(within?.label).toBe(L.verified)
                expect(within?.provenByRecentWork).toBe(true)
            } else {
                expect(within?.label).toBe(STATUS_META[status].label)
            }
        }
        // A code with no status reads Verified on a recent success too.
        expect(couponBadge(null, inside, NOW)?.label).toBe(L.verified)
        expect(couponBadge(null, null, NOW)).toBeNull()
    })
})

describe('the card prints what the page says it prints', () => {
    it('the lines are the real formatters’ output', () => {
        expect(formatWorkedAgo(ago(30 * 60_000), NOW)).toBe(T.justWorked)
        expect(formatWorkedAgo(ago(3 * HOUR), NOW)).toBe(T.workedHours)
        expect(formatWorkedAgo(ago(2 * DAY), NOW)).toBe(T.workedDays)
        expect(formatRealTry({ at: ago(3 * HOUR), result: 'works' }, NOW)).toBe(
            T.triedWorked,
        )
        expect(
            formatRealTry({ at: ago(2 * DAY), result: 'refused' }, NOW),
        ).toBe(T.triedRefused)
        expect(formatFailedAgo(ago(2 * HOUR), NOW)).toBe(T.reported)
    })

    it('the hover texts and the disclosure wording are in the components', () => {
        const cardSource = flat('src/components/coupons/coupon-card.tsx')
        expect(cardSource).toContain(`title="${T.reportedHover}"`)
        expect(cardSource).toContain(`title="${T.triedHover}"`)
        expect(PROVEN_BY_RECENT_WORK_TITLE).toBe(T.recentWorkHover)
        expect(
            flat('src/components/coupons/FailingCodesDisclosure.tsx'),
        ).toContain('They may still work for you.')
    })

    it('a success stamped inside 24 hours shows Verified with the hover text, and the catalog label returns after', () => {
        const { container } = card({
            status: 'pending',
            lastWorkedAt: ago(2 * HOUR),
        })
        const badge = container.querySelector('[data-tier]')
        expect(badge?.textContent).toBe(L.verified)
        expect(badge?.getAttribute('title')).toBe(T.recentWorkHover)
        cleanup()
        const later = card({ status: 'pending', lastWorkedAt: ago(2 * DAY) })
        expect(later.container.querySelector('[data-tier]')?.textContent).toBe(
            L.unverified,
        )
        // It outlasts the window: a Worked line beside the Unverified label.
        expect(screen.getByText(T.workedDays)).toBeTruthy()
    })

    it('an amber code stays amber beside a recent success', () => {
        const { container } = card({
            status: 'category_restricted',
            lastWorkedAt: ago(HOUR),
        })
        expect(container.querySelector('[data-tier]')?.textContent).toBe(
            STATUS_META.category_restricted.label,
        )
    })

    it('a code whose reports reach the sink weight loses the Worked line and the switch, and keeps its catalog label', () => {
        const { container } = card({
            status: 'pending',
            lastWorkedAt: ago(HOUR),
            failWeight: N.sinkWeight,
            lastFailedAt: ago(30 * 60_000),
        })
        expect(screen.queryByText(/worked/i)).toBeNull()
        expect(screen.getByText(/Reported not working/)).toBeTruthy()
        expect(container.querySelector('[data-tier]')?.textContent).toBe(
            L.unverified,
        )
        cleanup()
        // A catalog Verified still shows between the sink and collapse weights.
        const valid = card({
            status: 'valid',
            failWeight: N.sinkWeight,
            keepsFailing: false,
            lastFailedAt: ago(HOUR),
        })
        expect(valid.container.querySelector('[data-tier]')?.textContent).toBe(
            L.verified,
        )
    })

    it('a Verified code loses the green label when it keeps failing or its last try was refused', () => {
        const failing = card({
            status: 'valid',
            keepsFailing: true,
            failWeight: N.collapseWeight,
            lastFailedAt: ago(HOUR),
        })
        expect(failing.container.querySelector('[data-tier]')).toBeNull()
        cleanup()
        const refused = card({
            status: 'valid',
            lastRealTry: { at: ago(DAY), result: 'refused' },
        })
        expect(refused.container.querySelector('[data-tier]')).toBeNull()
        expect(
            screen.getByText(/Tried in the shop 1d ago: refused/),
        ).toBeTruthy()
    })

    it('a green badge says where it works, through the real shopperVerificationText, and other verifier notes are not shown', () => {
        const note = shopperVerificationText(
            'valid',
            'Discount code accepted in store country GB',
        )
        expect(note).toBe('Works in the United Kingdom')
        expect(
            shopperVerificationText(
                'valid',
                'Discount code accepted (Shopify cart.json)',
            ),
        ).toBeNull()
        const { container } = card({
            status: 'valid',
            verificationMessage: note,
        })
        expect(screen.getByTestId('coupon-works-in').textContent).toBe(
            'Works in the United Kingdom',
        )
        expect(
            container.querySelector('[data-tier]')?.getAttribute('title'),
        ).toBe('Works in the United Kingdom')
    })

    it('an amber badge keeps the store’s own sentence as hover text, and a grey code shows no note', () => {
        const sentence = 'Applies to selected categories only.'
        expect(shopperVerificationText('category_restricted', sentence)).toBe(
            sentence,
        )
        expect(shopperVerificationText('pending', sentence)).toBeNull()
    })

    it('"New customers only" shows when the catalog says so', () => {
        card({ newCustomersOnly: true })
        expect(screen.getByText(T.newCustomers)).toBeTruthy()
    })

    it('the closed group reads "N codes reported not working" and holds the codes until opened', () => {
        const flagged = [1, 2].map(n => ({
            ...baseCoupon,
            id: `f${n}`,
            code: `F${n}`,
            keepsFailing: true,
            failWeight: N.collapseWeight,
            lastFailedAt: ago(HOUR),
        }))
        const { container } = render(
            <FailingCodesDisclosure
                coupons={flagged}
                startIndex={0}
                now={NOW}
            />,
        )
        expect(screen.getByText(`2 ${T.collapsed}`)).toBeTruthy()
        const region = container.querySelector('[hidden]')
        expect(region).toBeTruthy()
        expect(
            region?.querySelectorAll('[data-testid="coupon-card"]'),
        ).toHaveLength(2)
    })
})

describe('who can stamp a success and what a success clears, through the real recordWorked', () => {
    const writer = vi.mocked(writeWorkedSignal)
    const client = {} as never

    beforeEach(() => {
        writer.mockReset()
        writer.mockResolvedValue({ failWeight: 0 })
    })

    async function stampOf(
        reporter: Parameters<typeof recordWorked>[1],
        options?: Parameters<typeof recordWorked>[3],
    ): Promise<boolean> {
        writer.mockClear()
        await recordWorked('c1', reporter, client, options)
        const told = writer.mock.calls[0]?.[2] as { stamp: boolean } | undefined
        expect(told, 'the writer was called').toBeDefined()
        return told!.stamp
    }

    it('an established account moves the stamp; an anonymous network, a young account and an account past its daily limit do not', async () => {
        expect(
            await stampOf({ kind: 'user', userId: 'u', established: true }),
        ).toBe(true)
        expect(await stampOf({ kind: 'ip', ip: '203.0.113.0' })).toBe(false)
        expect(
            await stampOf({ kind: 'user', userId: 'u', established: false }),
        ).toBe(false)
        expect(
            await stampOf(
                { kind: 'user', userId: 'u', established: true },
                { demote: true },
            ),
        ).toBe(false)
    })

    it('a vetted checkout capture can stamp for a young account', async () => {
        expect(
            await stampOf(
                { kind: 'user', userId: 'u', established: false },
                { forceStamp: true },
            ),
        ).toBe(true)
    })

    it('an established account’s success after two established failures clears both; a network’s success stores nothing', async () => {
        const rows: { outcome: string; weight: number; lastAt: Date }[] = [
            {
                outcome: 'failed',
                weight: N.accountWeight,
                lastAt: new Date(Date.now() - 3 * HOUR),
            },
            {
                outcome: 'failed',
                weight: N.accountWeight,
                lastAt: new Date(Date.now() - 2 * HOUR),
            },
        ]
        const update = vi.fn()
        const upsert = vi.fn(
            async (args: {
                create: { outcome: string; weight: number; lastAt: Date }
            }) => {
                rows.push(args.create)
            },
        )
        const tx = {
            couponSignalReporter: { upsert, findMany: async () => rows },
            couponSignal: { update },
        } as never
        writer.mockResolvedValue({ failWeight: N.sinkWeight })

        await recordWorked('c1', { kind: 'ip', ip: '203.0.113.0' }, tx)
        expect(upsert).not.toHaveBeenCalled()
        expect(update).not.toHaveBeenCalled()

        await recordWorked(
            'c1',
            { kind: 'user', userId: 'u', established: true },
            tx,
        )
        expect(update).toHaveBeenCalledWith({
            where: { couponId: 'c1' },
            data: { failWeight: 0 },
        })
    })
})

describe('the order of a store’s codes, through the real listStoreCoupons', () => {
    const PROVEN = String.raw`\(status IN \(\?\) OR \(status = \? AND minimum_order IS NOT NULL AND minimum_order_currency IS NOT NULL\)\)`

    const DROPPED = String.raw`\(NOT ${PROVEN} AND status NOT IN \(\?(,\s*\?)*\) AND source_dropped_at IS NOT NULL AND source_dropped_at < \(NOW\(\) AT TIME ZONE 'UTC'\) - \(\?::int \* INTERVAL '1 day'\)\)`

    it('sinks reported codes first, then proven, restricted and the rest, and never reads the success stamp', async () => {
        await listStoreCoupons('example.com', 20)
        const query = capturedQueries.find(
            c => c.sql.includes('FROM coupons') && c.sql.includes('LIMIT'),
        )
        expect(query).toBeDefined()
        const { sql, values } = query!
        const order = sql.slice(sql.indexOf('ORDER BY'))
        // The sink flag, the collapse flag, then proven, then restricted codes.
        expect(order).toMatch(
            new RegExp(
                String.raw`^ORDER BY \(id IN \(\s*SELECT s\.coupon_id[\s\S]*?\)\) ASC, \(id IN \(\s*SELECT s\.coupon_id[\s\S]*?\)\) ASC, ${PROVEN} DESC, \(status IN \(\?(,\s*\?)*\)\) DESC, ${DROPPED} ASC, \(id IN \(\s*SELECT s\.coupon_id[\s\S]*?\)\) ASC, CASE WHEN ${PROVEN} THEN updated_at END DESC NULLS LAST, rating DESC, created_at DESC, id DESC`,
            ),
        )
        expect(order).not.toContain('last_worked_at')
        expect(values).toContain(N.sinkWeight)
        expect(values).toContain(N.collapseWeight)
        expect(values).toContain(N.reportDays)
        expect(N.sourceDroppedDays).toBe(SOURCE_DROPPED_MIN_DAYS)
        expect(values).toContain(SOURCE_DROPPED_MIN_DAYS)
        for (const status of PROVEN_COUPON_STATUSES)
            expect(values).toContain(status)
        for (const status of RESTRICTED_COUPON_STATUSES)
            expect(values).toContain(status)
    })
})

describe('the exceptions and conditions the page states, through the real functions', () => {
    it('at a store that accepts any code, a valid status reads as not checked (grey Unverified); elsewhere it stays valid', () => {
        expect(STORES_THAT_ACCEPT_ANY_CODE.length).toBeGreaterThan(0)
        const host = STORES_THAT_ACCEPT_ANY_CODE[0]!
        expect(shopperStatus(host, 'valid')).toBe('unknown')
        expect(STATUS_META.unknown.label).toBe(L.unverified)
        expect(shopperStatus('example.com', 'valid')).toBe('valid')
        expect(shopperStatus(host, 'category_restricted')).toBe(
            'category_restricted',
        )
    })

    it('the “it worked” try needs a valid status and no open checks; a refused try shows whatever the status', () => {
        const at = new Date(NOW)
        const tries = new Map([
            ['1', { at, result: 'works' as const }],
            ['2', { at, result: 'refused' as const }],
        ])
        const rows = (status: string) => [
            { id: '1', status },
            { id: '2', status },
        ]
        const shown = (status: string, open: number) =>
            withLastRealTries(rows(status), tries, open).map(
                row => row.lastRealTry?.result ?? null,
            )
        expect(shown('valid', 0)).toEqual(['works', 'refused'])
        expect(shown('valid', 1)).toEqual([null, 'refused'])
        expect(shown('pending', 0)).toEqual([null, 'refused'])
    })

    it('a refused try is hidden by a newer stamped success; a works try needs the sink weight and a newer failure report', () => {
        const refused = {
            lastRealTry: { at: ago(2 * DAY), result: 'refused' as const },
        }
        expect(
            currentRealTry({ ...refused, lastWorkedAt: ago(DAY) }, NOW),
        ).toBeNull()
        expect(
            currentRealTry({ ...refused, lastWorkedAt: ago(3 * DAY) }, NOW),
        ).not.toBeNull()
        const works = {
            lastRealTry: { at: ago(2 * DAY), result: 'works' as const },
        }
        expect(
            currentRealTry(
                {
                    ...works,
                    failWeight: N.sinkWeight - 1,
                    lastFailedAt: ago(DAY),
                },
                NOW,
            ),
        ).not.toBeNull()
        expect(
            currentRealTry(
                { ...works, failWeight: N.sinkWeight, lastFailedAt: ago(DAY) },
                NOW,
            ),
        ).toBeNull()
    })

    it('a checkout capture stamps only for a code the shopper listed or an established account; the rest is gated', async () => {
        resetReportVelocityForTests()
        vi.mocked(writeWorkedSignal).mockResolvedValue({ failWeight: 0 })
        const young = new Date()
        const old = new Date('2015-01-01T00:00:00Z')
        const run = (submittedByUser: boolean, accountCreatedAt: Date) =>
            stampCheckoutWorked({
                couponId: 'cap-1',
                userId: 'u1',
                accountCreatedAt,
                submittedByUser,
            })
        expect(await run(false, young)).toBe('gated')
        expect(await run(true, young)).toBe('stamped')
        resetReportVelocityForTests()
        expect(await run(false, old)).toBe('stamped')
    })

    it('success or failure reports for one code stop counting past an hourly cap', () => {
        resetReportVelocityForTests()
        const admit = (kind: 'worked' | 'failed') =>
            admitCouponReportVelocity(kind, 'vel-1', 'established', NOW, 2)
        expect([admit('worked'), admit('worked'), admit('worked')]).toEqual([
            true,
            true,
            false,
        ])
        expect([admit('failed'), admit('failed'), admit('failed')]).toEqual([
            true,
            true,
            false,
        ])
    })

    it('a refusal that only says the code cannot be combined with an existing discount is not a failure report', () => {
        expect(
            isStackRefusalReason(
                "This code can't be combined with your existing discounts",
            ),
        ).toBe(true)
        expect(isStackRefusalReason('This code is not valid')).toBe(false)
    })

    it('the closed group is a store-page feature, and the API store list can leave out a dropped and refused code', async () => {
        const section = flat('src/components/coupons/coupons-section.tsx')
        expect(section).toContain(
            "const groupFailing = filters.site.trim() !== ''",
        )
        expect(section).toContain('failingCoupons: [] as Coupon[]')
        expect(copy).toContain("a store's page moves the code into a group")
        expect(copy).toContain('goes to the end of the list without a group')
        capturedQueries = []
        await listCoupons({ baseSite: 'example.com', limit: 20, skip: 0 })
        const q = capturedQueries.find(c => c.sql.includes('FROM coupons'))
        expect(q?.sql).toMatch(
            /NOT \(\(NOT [\s\S]*source_dropped_at IS NOT NULL[\s\S]*AND \(id IN \(\s*SELECT s\.coupon_id/,
        )
        expect(q?.values).toContain(SOURCE_DROPPED_MIN_DAYS)
        expect(N.sourceDroppedDays).toBe(SOURCE_DROPPED_MIN_DAYS)
        expect(copy).toContain(
            `stopped listing ${SOURCE_DROPPED_MIN_DAYS} days or more ago and that shopper reports have refused`,
        )
        expect(copy).toContain("On a store's page it is not removed")
    })

    it('the drop rule and the tie-break are stated', () => {
        expect(copy).toContain(
            `stopped listing for ${SOURCE_DROPPED_MIN_DAYS} days or more`,
        )
    })
})

describe('/verified-coupon-codes page', () => {
    it('answers first, has one h1, a canonical and the date', () => {
        const { container } = mount()
        expect(container.querySelectorAll('h1')).toHaveLength(1)
        expect(container.querySelector('h1')?.textContent).toBe(
            COUPON_BADGE_BODY.heading,
        )
        expect(screen.getByText(COUPON_BADGE_BODY.summary)).toBeTruthy()
        expect(metadata.alternates?.canonical).toBe(
            `https://grabcaramel.com${COUPON_BADGE_PATH}`,
        )
        expect(COUPON_BADGE_BODY.summary).toMatch(
            new RegExp(`^On Caramel, “${L.verified}” means one of two things`),
        )
        expect(COUPON_BADGE_BODY.checkedNote).toContain('as of that date')
        expect(COUPON_BADGE_CHECKED_ON.getTime()).toBeLessThanOrEqual(
            Date.now(),
        )
        expect(metadata.robots).toEqual({ index: true, follow: true })
    })

    it('has a title of at most 60 characters and a description of 140 to 158', () => {
        const title = String(metadata.title)
        const description = String(metadata.description)
        expect(title.length).toBeLessThanOrEqual(60)
        expect(description.length).toBeGreaterThanOrEqual(140)
        expect(description.length).toBeLessThanOrEqual(158)
    })

    it('every section can be reached from the list at the top, and the table has one row per label group', () => {
        const { container } = mount()
        const jumps = Array.from(
            container.querySelectorAll('nav a[href^="#"]'),
        ).map(link => link.getAttribute('href'))
        expect(jumps).toEqual(COUPON_BADGE_SECTIONS.map(s => `#${s.id}`))
        for (const section of COUPON_BADGE_SECTIONS) {
            expect(
                container.querySelector(`section[id="${section.id}"]`),
                section.id,
            ).toBeTruthy()
        }
        expect(container.querySelectorAll('tbody tr')).toHaveLength(
            COUPON_BADGE_LABELS.length,
        )
    })

    it('has FAQPage JSON-LD that is exactly the visible FAQ, and a breadcrumb', () => {
        const { container } = mount()
        const scripts = Array.from(
            container.querySelectorAll('script[type="application/ld+json"]'),
        ).map(script => JSON.parse(script.textContent || '') as unknown)
        expect(scripts).toContainEqual(faqPageJsonLd(COUPON_BADGE_FAQ))
        expect(
            scripts.some(
                s =>
                    typeof s === 'object' &&
                    s !== null &&
                    (s as { '@type'?: string })['@type'] === 'BreadcrumbList',
            ),
        ).toBe(true)
        for (const item of COUPON_BADGE_FAQ) {
            expect(screen.getByText(item.answer)).toBeTruthy()
            expect(screen.getByText(item.question)).toBeTruthy()
        }
    })

    it('links onward to the checkout-message guide and the coupon API', () => {
        const { container } = mount()
        const hrefs = Array.from(container.querySelectorAll('a')).map(a =>
            a.getAttribute('href'),
        )
        expect(hrefs).toContain(CODE_REFUSED_PATH)
        expect(hrefs).toContain(COUPON_API_PATH)
    })

    it('makes no promise the product does not keep: no plan, price, guarantee or absolute wording', () => {
        const words = plain([
            COUPON_BADGE_BODY,
            COUPON_BADGE_LABELS,
            COUPON_BADGE_SECTIONS,
            COUPON_BADGE_FAQ,
            metadata.title,
            metadata.description,
        ])
        const banned =
            /\b(guarantee[sd]?|certified|compliant|trial|premium|upgrade[sd]?|paid|price|pricing|plans?|unlimited|always|never|every|any|instantly|will|free|secure|private|safe)\b/i
        expect(words).not.toMatch(banned)
        expect(mount().container.textContent ?? '').not.toMatch(banned)
    })

    it('has no internal wording, tool or file names, vendors or infrastructure (the shared install sentence is left out)', () => {
        const { installBody: _shared, ...ownBody } = COUPON_BADGE_BODY
        const words = plain([
            ownBody,
            COUPON_BADGE_LABELS,
            COUPON_BADGE_SECTIONS,
            COUPON_BADGE_FAQ,
        ])
        expect(words).not.toMatch(
            /\bthe code (of|behind|says|does)\b|\btheir code\b|\btests?\b|source file|repository|dokploy|better-auth|postgres|prisma|sentry|posthog|src\/|\.(ts|js|tsx)\b|coupon_signals|last_worked_at|ingest|bearer|operator|pipeline|aladdin|@devino|api key/i,
        )
    })
})

describe('/verified-coupon-codes in the site surfaces', () => {
    it('has a Markdown twin that carries the sections, the table and the answers', async () => {
        expect(MARKDOWN_TWIN_PATHS).toContain(COUPON_BADGE_PATH)
        const res = await getMarkdownTwin(
            new Request(`https://grabcaramel.com${COUPON_BADGE_PATH}.md`),
            { params: Promise.resolve({ path: ['verified-coupon-codes'] }) },
        )
        expect(res.status).toBe(200)
        const twin = await res.text()
        for (const section of COUPON_BADGE_SECTIONS) {
            expect(twin).toContain(`## ${markdownText(section.heading)}`)
        }
        for (const { question } of COUPON_BADGE_FAQ) {
            expect(twin).toContain(`### ${markdownText(question)}`)
        }
        for (const { name } of COUPON_BADGE_LABELS) {
            expect(twin).toContain(markdownText(name))
        }
        expect(twin).toContain(`(https://grabcaramel.com${CODE_REFUSED_PATH})`)
        expect(twin).not.toMatch(/\bfree\b/i)
    })

    it('llms.txt lists the page and llms-full.txt carries its summary, sections, table and answers', async () => {
        expect(await getLlms().text()).toContain(`${COUPON_BADGE_PATH})`)
        const full = await getLlmsFull().text()
        expect(full).toContain(COUPON_BADGE_BODY.summary)
        for (const section of COUPON_BADGE_SECTIONS) {
            for (const paragraph of section.paragraphs) {
                expect(full).toContain(paragraph)
            }
        }
        for (const { name, meaning } of COUPON_BADGE_LABELS) {
            expect(full).toContain(`- ${name}: ${meaning}`)
        }
        for (const { answer } of COUPON_BADGE_FAQ) {
            expect(full).toContain(answer)
        }
        expect(full).toContain(`](https://grabcaramel.com${COUPON_BADGE_PATH})`)
    })

    it('is linked, as a clickable link, from the docs hub, the apps page and the two related guides', () => {
        const hubHrefs = DOCS_SECTIONS.flatMap(section =>
            section.links.map(link => link.href),
        )
        expect(hubHrefs).toContain(COUPON_BADGE_PATH)
        const hrefsOf = (element: React.ReactElement) => {
            const { container } = render(
                <SurfaceProvider>{element}</SurfaceProvider>,
            )
            const found = Array.from(container.querySelectorAll('a')).find(
                a => a.getAttribute('href') === COUPON_BADGE_PATH,
            )
            cleanup()
            return found?.textContent
        }
        expect(hrefsOf(<AppsPageClient />)).toBe('What Verified means')
        expect(hrefsOf(<CodeRefusedPage />)).toBe(
            'what Verified means on a coupon code',
        )
        expect(hrefsOf(<SubmitCouponCodePage />)).toBe(
            'what Verified means on a coupon code',
        )
    })

    it('the two guides’ Markdown twins carry the same link', async () => {
        for (const path of ['coupon-code-not-working', 'submit-coupon-code']) {
            const res = await getMarkdownTwin(
                new Request(`https://grabcaramel.com/${path}.md`),
                { params: Promise.resolve({ path: [path] }) },
            )
            expect(await res.text()).toContain(
                `(https://grabcaramel.com${COUPON_BADGE_PATH})`,
            )
        }
    })
})
