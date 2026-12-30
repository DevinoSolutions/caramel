// @vitest-environment jsdom
import AppsPageClient from '@/app/(marketing)/apps/AppsPageClient'
import CouponSavingsTrackerPage, {
    metadata,
} from '@/app/(marketing)/coupon-savings-tracker/page'
import { GET as getLlmsFull } from '@/app/llms-full.txt/route'
import { GET as getLlms } from '@/app/llms.txt/route'
import { GET as getMarkdownTwin } from '@/app/md/[...path]/route'
import { faqPageJsonLd } from '@/lib/jsonLd'
import { DOCS_SECTIONS } from '@/lib/marketing/docsContent'
import { RECENT_EVENTS_LIMIT } from '@/lib/profile/types'
import {
    COUPON_SAVINGS_BODY,
    COUPON_SAVINGS_FAQ,
    COUPON_SAVINGS_PATH,
    COUPON_SAVINGS_PLACES,
    COUPON_SAVINGS_SECTIONS,
    COUPON_SAVINGS_NUMBERS as N,
} from '@/lib/seo/couponSavingsGuide'
import { markdownText } from '@/lib/seo/markdownTwins/content'
import { MARKDOWN_TWIN_PATHS } from '@/lib/seo/markdownTwins/registry.mjs'
import { SurfaceProvider } from '@/lib/surface/SurfaceProvider'
import { cleanup, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

// /coupon-savings-tracker states numbers, conditions and what sync uploads.
// What is pinned here is that each one is still what the extension and the
// app do: the test reads the source files (and calls the extension's real
// total function) and compares, so a changed cap, field or default fails here
// before the page says something the product no longer does.

vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: vi.fn() }))

afterEach(cleanup)

const APP_ROOT = resolve(__dirname, '../..')
// The extension is a sibling app: the web image does not contain it, so it is
// only ever reached by a path built at run time, never by a static import.
const EXT_ROOT = resolve(APP_ROOT, '../caramel-extension')
const read = (root: string, path: string): string =>
    readFileSync(resolve(root, path), 'utf8')
/** Whitespace collapsed, so a pattern does not depend on line breaks or CRLF. */
const flat = (root: string, path: string): string =>
    read(root, path).replace(/\s+/g, ' ')

const base = flat(EXT_ROOT, 'caramel-base.js')
const runner = flat(EXT_ROOT, 'coupon-runner.js')
const popupCore = flat(EXT_ROOT, 'popup-core.js')
const settingsView = flat(EXT_ROOT, 'entrypoints/popup/views/SettingsView.tsx')
const savingsBanner = flat(
    EXT_ROOT,
    'entrypoints/popup/components/SavingsBanner.tsx',
)
const savingsSection = flat(
    APP_ROOT,
    'src/app/profile/sections/SavingsSection.tsx',
)
const dataPrivacy = flat(
    APP_ROOT,
    'src/app/profile/sections/DataPrivacySection.tsx',
)
const savingsRoute = flat(APP_ROOT, 'src/app/api/account/savings/route.ts')
const overviewRoute = flat(APP_ROOT, 'src/app/api/account/overview/route.ts')
const exportBuilder = flat(APP_ROOT, 'src/lib/profile/accountExport.ts')
const deleteRoute = flat(APP_ROOT, 'src/app/api/account/data/delete/route.ts')
const schema = flat(APP_ROOT, 'prisma/schema.prisma')

function number(text: string, pattern: RegExp): number {
    const match = pattern.exec(text)
    expect(match, String(pattern)).not.toBeNull()
    return Number(match?.[1])
}

/** The text of one named function in a flattened source, up to its next top-level function. */
function fnBlock(text: string, name: string): string {
    const start = text.indexOf(name)
    expect(start, name).toBeGreaterThanOrEqual(0)
    const next = text.indexOf(' function ', start + name.length)
    return text.slice(start, next === -1 ? undefined : next)
}

/** The same formatting the popup uses: the runtime's default locale. */
function money(currency: string, amount: number): string {
    return new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency,
    }).format(amount)
}

function mount() {
    return render(
        <SurfaceProvider>
            <CouponSavingsTrackerPage />
        </SurfaceProvider>,
    )
}

describe('/coupon-savings-tracker states what the extension and the app do', () => {
    it('the numbers are the caps in the source', () => {
        expect(N.deviceHistory).toBe(
            number(base, /const CARAMEL_SAVINGS_MAX = (\d+)/),
        )
        expect(N.profileRecent).toBe(RECENT_EVENTS_LIMIT)
        expect(overviewRoute).toContain('take: RECENT_EVENTS_LIMIT')
        expect(N.profileFirstRows).toBe(
            number(savingsSection, /const INITIAL_ROWS = (\d+)/),
        )
        expect(savingsSection).toContain(
            'savings.recentEvents.slice(0, INITIAL_ROWS)',
        )
    })

    it('a saving is recorded only when measured and above zero, rounded to two decimals', () => {
        expect(runner).toMatch(
            /if \(bestSave > 0\) \{[^}]*caramelRecordSaving\(/,
        )
        const record = fnBlock(base, 'async function caramelRecordSaving')
        expect(record).toContain('if (!entry || !(entry.amount > 0)) return')
        expect(record).toContain('Math.round(entry.amount * 100) / 100')
        expect(runner).toMatch(
            /diff = hasPriceCfg && !isNaN\(res\.newTotal\) && !isNaN\(baseline\) \? baseline - res\.newTotal : 0/,
        )
        expect(runner).toContain('const believable = diff > 0')
    })

    it('the device list keeps the newest first, drops copied entries before unsent ones, and keeps accounts apart', () => {
        const record = fnBlock(base, 'async function caramelRecordSaving')
        expect(record).toContain('list.unshift({')
        const trim = fnBlock(base, 'function _caramelTrimSavings')
        expect(trim).toContain('keep[i].synced || keep[i].syncRejected')
        expect(trim).toContain('keep.slice(0, CARAMEL_SAVINGS_MAX)')
        const visible = fnBlock(base, 'function _caramelSavingsVisibleTo')
        expect(visible).toContain('owner === null || owner === me')
        expect(record).toContain('...(owner ? { u: owner } : {})')
    })

    it('the popup total is one amount per currency, joined with a plus sign, and skips amounts of zero', async () => {
        // The extension's own function that builds the popup total. Its module
        // reads the build-time environment stamp, which the extension's bundler
        // inlines; a stand-in stamp is defined for this import only.
        vi.stubGlobal('__CARAMEL_ENV__', {
            baseUrl: 'https://grabcaramel.com',
            trustedOrigins: [],
        })
        const { formatSavingsTotal } = (await import(
            /* @vite-ignore */ pathToFileURL(resolve(EXT_ROOT, 'popup-core.js'))
                .href
        )) as {
            formatSavingsTotal: (list: unknown[]) => string
        }
        expect(
            formatSavingsTotal([
                { amount: 5, currency: 'USD' },
                { amount: 3.5, currency: 'EUR' },
                { amount: 2, currency: 'USD' },
                { amount: 0, currency: 'GBP' },
            ]),
        ).toBe(`${money('USD', 7)} + ${money('EUR', 3.5)}`)
        expect(formatSavingsTotal([])).toBe('')
        expect(popupCore).toContain(".join(' + ')")
        expect(savingsBanner).toContain('You&apos;ve saved')
    })

    it('sync is off by default on the device and on the account, and the switch is in the popup and on the profile', () => {
        expect(base).toContain('syncSavings: s.syncSavings === true')
        expect(schema).toMatch(
            /savingsSyncEnabled Boolean @default\(false\) @map\("savings_sync_enabled"\)/,
        )
        expect(settingsView).toContain('<span>Sync my savings</span>')
        expect(settingsView).toMatch(
            /\{hasAccount && \( <> <label[^>]*> <span className="settings-copy"> <span>Sync my savings/,
        )
        expect(savingsSection).toContain('label="Sync my savings"')
        expect(settingsView).toContain("href={caramelUrl('profile#savings')}")
        expect(settingsView).toContain('Manage account')
    })

    it('sync starts from the switch: eligibility is fixed when a saving is recorded', () => {
        const record = fnBlock(base, 'async function caramelRecordSaving')
        expect(record).toContain(
            'const syncPending = !!(settings.syncSavings && session?.token && owner)',
        )
        const sweep = fnBlock(base, 'async function _caramelSyncSavingsOnce')
        expect(sweep).toContain('e.syncPending &&')
        expect(sweep).toContain('!e.syncRejected')
        expect(sweep).toContain('e.u === owner')
    })

    it('the upload carries exactly the fields the page names and none about the cart or order', () => {
        const sweep = fnBlock(base, 'async function _caramelSyncSavingsOnce')
        const body = /events: batch\.map\(e => \(\{(.*?)\}\)\)/.exec(sweep)?.[1]
        expect(body).toBeTruthy()
        const keys = [...(body ?? '').matchAll(/(\w+):/g)].map(m => m[1])
        expect(keys).toEqual([
            'clientEventId',
            'store',
            'code',
            'couponId',
            'amountCents',
            'currency',
            'occurredAt',
        ])
        const upload = JSON.stringify(
            COUPON_SAVINGS_SECTIONS.find(s => s.id === 'sync')?.paragraphs,
        )
        for (const phrase of [
            'the store',
            'the coupon code',
            'the amount and currency',
            'the time',
            'the catalog coupon',
            'a random id',
        ]) {
            expect(upload, phrase).toContain(phrase)
        }
        expect(upload).toContain(
            'The upload has no field for what you bought, your cart or your order details.',
        )
    })

    it('the account decides: the server answers 403 when sync is off and the extension turns its copy off', () => {
        expect(savingsRoute).toContain('if (!account?.savingsSyncEnabled)')
        expect(savingsRoute).toMatch(
            /error: 'savings_sync_disabled' \}, \{ status: 403 \}/,
        )
        const sweep = fnBlock(base, 'async function _caramelSyncSavingsOnce')
        expect(sweep).toContain("response.error === 'savings_sync_disabled'")
        expect(sweep).toContain('caramelSetSettings({ syncSavings: false })')
        expect(sweep).toContain('delete e.syncPending')
        expect(sweep).toContain(
            'e.syncRejected = rejected.get(e.clientEventId)',
        )
    })

    it('opening the popup refreshes the device copy of the account setting and runs a catch-up', () => {
        expect(popupCore).toContain(
            "if (typeof data.savingsSyncEnabled === 'boolean') {",
        )
        expect(popupCore).toMatch(
            /caramelSetSettings\(\{ syncSavings: data\.savingsSyncEnabled,? \}\)/,
        )
        expect(popupCore).toContain(
            'if (data.savingsSyncEnabled) caramelSyncSavings()',
        )
    })

    it('the profile section shows what the page says it shows', () => {
        for (const text of [
            'You&apos;ve saved',
            'Recent savings',
            'Show all ${savings.recentEvents.length}',
            'automatic discount',
            'plus {formatMoney(total.minorUnits, total.currency)}',
            'across {savings.storeCount}',
            'since ${sinceLabel}',
            'New savings stay on your device.',
            'Nothing to show yet.',
        ]) {
            expect(savingsSection, text).toContain(text)
        }
        // Totals are per currency, largest first, and the store count is distinct stores.
        expect(overviewRoute).toContain("by: ['currency', 'store']")
        expect(overviewRoute).toContain('distinctStores.add(group.store)')
        expect(overviewRoute).toContain(
            '.sort((a, b) => b.minorUnits - a.minorUnits)',
        )
        expect(savingsSection).toContain(
            'const [heroTotal, ...otherTotals] = savings.totals',
        )
    })

    it('download and delete: the export has the savings, delete removes them and leaves sync as it was', () => {
        expect(dataPrivacy).toContain('Download my data')
        expect(dataPrivacy).toContain('Delete my data')
        expect(dataPrivacy).toContain('your synced savings')
        expect(exportBuilder).toContain(
            'savingsEvents: input.savingsEvents.map(',
        )
        expect(deleteRoute).toContain('prisma.savingsEvent.deleteMany')
        // The delete route writes no savings-sync setting.
        expect(deleteRoute).not.toMatch(/savingsSyncEnabled:/)
        expect(dataPrivacy).toContain('Your account and sign-in stay.')
    })
})

describe('/coupon-savings-tracker wording matches the narrower rules', () => {
    const copy = JSON.stringify([COUPON_SAVINGS_SECTIONS, COUPON_SAVINGS_FAQ])
    it('a plain dollar sign is recorded as US dollars, and an unknown mark as XXX', () => {
        const domUtils = flat(EXT_ROOT, 'dom-utils.js')
        expect(domUtils).toContain(
            "if (!marker || marker === '$' || marker === 'US$') return 'USD'",
        )
        expect(domUtils).toContain("return 'XXX'")
        expect(copy).toContain('A plain dollar sign is recorded as US dollars')
    })
    it('the baseline is the smallest earlier amount at or above the new total', () => {
        expect(runner).toContain('caramelBaselineFor(')
        expect(flat(EXT_ROOT, 'dom-utils.js')).toMatch(
            /export function caramelBaselineFor/,
        )
        expect(copy).toContain(
            'smallest earlier amount that is still at or above the new total',
        )
    })
    it('the device copy of the account setting is written by the popup switch, the popup-open refresh and the 403 handler', () => {
        expect(settingsView).toContain(
            'await caramelSetSettings({ syncSavings: enabled })',
        )
        expect(popupCore).toMatch(
            /caramelSetSettings\(\{ syncSavings: data\.savingsSyncEnabled,? \}\)/,
        )
        expect(base).toContain('caramelSetSettings({ syncSavings: false })')
        expect(copy).toContain(
            'the next time you open the popup after switching it on in your profile',
        )
    })
    it('over the cap, copied or refused entries go first and then the oldest remaining', () => {
        const trim = fnBlock(base, 'function _caramelTrimSavings')
        expect(
            trim.indexOf('keep[i].synced || keep[i].syncRejected'),
        ).toBeLessThan(trim.indexOf('keep.slice(0, CARAMEL_SAVINGS_MAX)'))
        expect(copy).toContain(
            'if that is still not enough the oldest remaining ones are dropped',
        )
    })
    it('deleting the account removes the savings too, and the page says so', () => {
        expect(dataPrivacy).toContain(
            'removes all your Caramel data (savings, followed stores, reports)',
        )
        expect(schema).toMatch(/model SavingsEvent \{[^}]*onDelete: Cascade/)
        expect(copy).toContain('or delete your account')
        expect(dataPrivacy).toContain('title="Data & privacy"')
    })
    it('does not claim a live verification or that Caramel does not see the order', () => {
        expect(COUPON_SAVINGS_BODY.checkedNote).not.toMatch(/live/i)
        expect(copy).not.toMatch(/does not see your order/i)
    })
})

describe('/coupon-savings-tracker page', () => {
    it('has one h1, a self-canonical and an answer-first summary', () => {
        const { container } = mount()
        expect(container.querySelectorAll('h1')).toHaveLength(1)
        expect(container.querySelector('h1')?.textContent).toBe(
            COUPON_SAVINGS_BODY.heading,
        )
        expect(screen.getByText(COUPON_SAVINGS_BODY.summary)).toBeTruthy()
        expect(metadata.alternates?.canonical).toBe(
            `https://grabcaramel.com${COUPON_SAVINGS_PATH}`,
        )
    })

    it('has a title of at most 60 characters and a description of 140 to 158', () => {
        const title = String(metadata.title)
        const description = String(metadata.description)
        expect(title.length).toBeLessThanOrEqual(60)
        expect(description.length).toBeGreaterThanOrEqual(140)
        expect(description.length).toBeLessThanOrEqual(158)
    })

    it('every section can be reached from the list at the top', () => {
        const { container } = mount()
        const jumps = Array.from(
            container.querySelectorAll('nav a[href^="#"]'),
        ).map(link => link.getAttribute('href'))
        expect(jumps).toEqual(COUPON_SAVINGS_SECTIONS.map(s => `#${s.id}`))
        for (const section of COUPON_SAVINGS_SECTIONS) {
            expect(
                container.querySelector(`section[id="${section.id}"]`),
                section.id,
            ).toBeTruthy()
        }
        expect(container.querySelectorAll('tbody tr')).toHaveLength(
            COUPON_SAVINGS_PLACES.length,
        )
    })

    it('has FAQPage JSON-LD that is exactly the visible FAQ', () => {
        const { container } = mount()
        const scripts = Array.from(
            container.querySelectorAll('script[type="application/ld+json"]'),
        ).map(script => JSON.parse(script.textContent || '') as unknown)
        expect(scripts).toContainEqual(faqPageJsonLd(COUPON_SAVINGS_FAQ))
        for (const item of COUPON_SAVINGS_FAQ) {
            expect(screen.getByText(item.answer)).toBeTruthy()
            expect(screen.getByText(item.question)).toBeTruthy()
        }
    })

    it('makes no promise the product does not keep: no plan, price, guarantee or absolute wording', () => {
        const words = JSON.stringify([
            COUPON_SAVINGS_BODY,
            COUPON_SAVINGS_PLACES,
            COUPON_SAVINGS_SECTIONS,
            COUPON_SAVINGS_FAQ,
            metadata.title,
            metadata.description,
        ])
        const banned =
            /\b(guarantee[sd]?|certified|compliant|verified|trial|premium|upgrade|paid|price|pricing|plans?|unlimited|always|never|every|any|instantly|will|free|secure|private|safe)\b/i
        expect(words).not.toMatch(banned)
        expect(mount().container.textContent ?? '').not.toMatch(banned)
    })

    it('has no internal wording, tool or file names, vendors or infrastructure', () => {
        // installBody is the sentence the sibling guides share (it says what
        // the extension does at checkout), so it is left out of the wording scan.
        const { installBody: _shared, ...ownBody } = COUPON_SAVINGS_BODY
        const words = JSON.stringify([
            ownBody,
            COUPON_SAVINGS_PLACES,
            COUPON_SAVINGS_SECTIONS,
            COUPON_SAVINGS_FAQ,
        ])
        expect(words).not.toMatch(
            /\bthe code (of|behind|says|does)\b|\btheir code\b|\btests?\b|source file|repository|dokploy|better-auth|postgres|prisma|sentry|posthog|src\/|\.(ts|js|tsx)\b|caramel_savings|syncPending/i,
        )
    })
})

describe('/coupon-savings-tracker in the site surfaces', () => {
    it('has a Markdown twin that carries the sections, the table and the answers', async () => {
        expect(MARKDOWN_TWIN_PATHS).toContain(COUPON_SAVINGS_PATH)
        const res = await getMarkdownTwin(
            new Request(`https://grabcaramel.com${COUPON_SAVINGS_PATH}.md`),
            { params: Promise.resolve({ path: ['coupon-savings-tracker'] }) },
        )
        expect(res.status).toBe(200)
        const twin = await res.text()
        for (const section of COUPON_SAVINGS_SECTIONS) {
            expect(twin).toContain(`## ${markdownText(section.heading)}`)
        }
        for (const { question } of COUPON_SAVINGS_FAQ) {
            expect(twin).toContain(`### ${markdownText(question)}`)
        }
        for (const { name } of COUPON_SAVINGS_PLACES) {
            expect(twin).toContain(markdownText(name))
        }
        expect(twin).not.toMatch(/\bfree\b/i)
    })

    it('llms.txt lists the page and llms-full.txt carries its summary, sections, table and answers', async () => {
        expect(await getLlms().text()).toContain(`${COUPON_SAVINGS_PATH})`)
        const full = await getLlmsFull().text()
        expect(full).toContain(COUPON_SAVINGS_BODY.summary)
        for (const section of COUPON_SAVINGS_SECTIONS) {
            for (const paragraph of section.paragraphs) {
                expect(full).toContain(paragraph)
            }
        }
        for (const { name, meaning } of COUPON_SAVINGS_PLACES) {
            expect(full).toContain(`- ${name}: ${meaning}`)
        }
        for (const { answer } of COUPON_SAVINGS_FAQ) {
            expect(full).toContain(answer)
        }
    })

    it('is linked from the docs hub and the apps page', () => {
        const hubHrefs = DOCS_SECTIONS.flatMap(section =>
            section.links.map(link => link.href),
        )
        expect(hubHrefs).toContain(COUPON_SAVINGS_PATH)
        const apps = render(
            <SurfaceProvider>
                <AppsPageClient />
            </SurfaceProvider>,
        )
        const anchor = Array.from(apps.container.querySelectorAll('a')).find(
            a => a.getAttribute('href') === COUPON_SAVINGS_PATH,
        )
        expect(anchor?.textContent).toBe('Coupon savings tracker')
    })
})
