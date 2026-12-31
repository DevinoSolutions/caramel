// @vitest-environment jsdom
import AppsPageClient from '@/app/(marketing)/apps/AppsPageClient'
import CodeRefusedPage from '@/app/(marketing)/coupon-code-not-working/page'
import SubmitCouponCodePage, {
    metadata,
} from '@/app/(marketing)/submit-coupon-code/page'
import { GET as getLlmsFull } from '@/app/llms-full.txt/route'
import { GET as getLlms } from '@/app/llms.txt/route'
import { GET as getMarkdownTwin } from '@/app/md/[...path]/route'
import {
    STATUS_META,
    WORKED_VERIFIED_WINDOW_HOURS,
    couponBadge,
    isVisibleStatus,
} from '@/lib/coupons'
import { faqPageJsonLd } from '@/lib/jsonLd'
import { DOCS_SECTIONS } from '@/lib/marketing/docsContent'
import { TIER_CONSENT_ROWS } from '@/lib/mcp/oauthConfig'
import { COUPON_API_BODY } from '@/lib/seo/couponApiGuide'
import { COUPON_SAVINGS_PATH } from '@/lib/seo/couponSavingsGuide'
import {
    COUPON_SUBMIT_BODY,
    COUPON_SUBMIT_CHECKED_ON,
    COUPON_SUBMIT_CHECKS,
    COUPON_SUBMIT_FAQ,
    COUPON_SUBMIT_MESSAGES,
    COUPON_SUBMIT_PATH,
    COUPON_SUBMIT_SECTIONS,
    COUPON_SUBMIT_NUMBERS as N,
} from '@/lib/seo/couponSubmitGuide'
import { markdownText } from '@/lib/seo/markdownTwins/content'
import { MARKDOWN_TWIN_PATHS } from '@/lib/seo/markdownTwins/registry.mjs'
import {
    SHOPPER_CODE_PATTERN,
    SHOPPER_DAILY_SUBMISSION_CAP,
    looksLikeCardNumber,
    normalizeShopperCode,
} from '@/lib/shopperCoupons'
import { SurfaceProvider } from '@/lib/surface/SurfaceProvider'
import { cleanup, render, screen } from '@testing-library/react'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

// /submit-coupon-code states a code format, a daily limit, what is stored and
// what happens to the account link. What is pinned here is that each one is
// still what the app does: the test calls the real validators and badge
// function, and reads the form, route, repository and profile sources, so a
// changed limit, message or rule fails here before the page says something the
// product no longer does. Every source read here is inside apps/caramel-app
// except the extension's settings screen (one text read at run time, never an
// import), so nothing static reaches outside the web image's build context.

vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: vi.fn() }))

afterEach(cleanup)

const APP_ROOT = resolve(__dirname, '../..')
const EXT_ROOT = resolve(APP_ROOT, '../caramel-extension')
/** Whitespace collapsed, so a pattern does not depend on line breaks or CRLF. */
const flat = (root: string, path: string): string =>
    readFileSync(resolve(root, path), 'utf8').replace(/\s+/g, ' ')

const form = flat(APP_ROOT, 'src/components/coupons/AddCodeForm.tsx')
const route = flat(APP_ROOT, 'src/app/api/coupons/submit/route.ts')
const repo = flat(APP_ROOT, 'src/lib/couponsRepo.ts')
const storePage = flat(APP_ROOT, 'src/app/(marketing)/coupons/[store]/page.tsx')
const dataPrivacy = flat(
    APP_ROOT,
    'src/app/profile/sections/DataPrivacySection.tsx',
)
const deleteRoute = flat(APP_ROOT, 'src/app/api/account/data/delete/route.ts')
const schema = flat(APP_ROOT, 'prisma/schema.prisma')
const mcpTools = flat(APP_ROOT, 'src/lib/mcp/tools/coupons.ts')
const mcpRegistry = flat(APP_ROOT, 'src/lib/mcp/tools/registry.ts')
const exportBuilder = flat(APP_ROOT, 'src/lib/profile/accountExport.ts')

/** The text of one exported function in a flattened source, up to the next exported one. */
function fnBlock(text: string, name: string): string {
    const start = text.indexOf(name)
    expect(start, name).toBeGreaterThanOrEqual(0)
    const next = text.indexOf(' export ', start + name.length)
    return text.slice(start, next === -1 ? undefined : next)
}

/** The page's own wording as plain text (JSON quoting of double quotes undone). */
const plain = (value: unknown): string =>
    JSON.stringify(value).replace(/\\"/g, '"')

const copy = plain([
    COUPON_SUBMIT_BODY,
    COUPON_SUBMIT_CHECKS,
    COUPON_SUBMIT_SECTIONS,
    COUPON_SUBMIT_FAQ,
])

function mount() {
    return render(
        <SurfaceProvider>
            <SubmitCouponCodePage />
        </SurfaceProvider>,
    )
}

describe('/submit-coupon-code states what the form and the app do', () => {
    it('the code shape is the shopper pattern, tried on real strings', () => {
        expect(N.codeMin).toBe(3)
        expect(N.codeMax).toBe(40)
        expect(normalizeShopperCode('a'.repeat(N.codeMin))).not.toBeNull()
        expect(normalizeShopperCode('a'.repeat(N.codeMin - 1))).toBeNull()
        expect(normalizeShopperCode('a'.repeat(N.codeMax))).not.toBeNull()
        expect(normalizeShopperCode('a'.repeat(N.codeMax + 1))).toBeNull()
        expect(SHOPPER_CODE_PATTERN.source).toBe(
            `^[A-Za-z0-9][A-Za-z0-9_-]{${N.codeMin - 1},${N.codeMax - 1}}$`,
        )
        // Starts with a letter or digit, then letters, digits, hyphens, underscores.
        expect(normalizeShopperCode('SAVE-10_ok')).toBe('SAVE-10_ok')
        expect(normalizeShopperCode('-SAVE10')).toBeNull()
        expect(normalizeShopperCode('_SAVE10')).toBeNull()
        expect(normalizeShopperCode('SAVE 10')).toBeNull()
        expect(normalizeShopperCode('SAVE.10')).toBeNull()
        expect(normalizeShopperCode('SAVE10!')).toBeNull()
        // Spaces around the code are trimmed, capitals are kept.
        expect(normalizeShopperCode('  SaVe10  ')).toBe('SaVe10')
    })

    it('a card-number shape is refused: digits only and 8 or more, or 16 or more characters with 12 or more digits', () => {
        expect(looksLikeCardNumber('12345678')).toBe(true)
        expect(looksLikeCardNumber('1234567')).toBe(false)
        expect(normalizeShopperCode('12345678')).toBeNull()
        expect(normalizeShopperCode('1234567')).toBe('1234567')
        // 17 characters holding 12 digits: refused. 15 characters holding 12: kept.
        expect(normalizeShopperCode('A1234-5678-9012-B')).toBeNull()
        expect(normalizeShopperCode('A1234-5678-9012')).toBe('A1234-5678-9012')
        expect(copy).toContain(
            'only digits and 8 or more long, or 16 or more characters holding 12 or more digits',
        )
        expect(copy).toContain('A real code of that shape is refused too')
    })

    it('the daily limit is the cap in the source, counted over a rolling 24 hours for the account, from the website and the extension', () => {
        expect(N.dailyLimit).toBe(SHOPPER_DAILY_SUBMISSION_CAP)
        const submit = fnBlock(
            repo,
            'export async function submitShopperCoupon',
        )
        expect(submit).toContain(
            "WHERE submitted_by_user_id = ${userId} AND created_at > (NOW() AT TIME ZONE 'UTC') - INTERVAL '24 hours'",
        )
        expect(submit).toContain(
            'if (recent.total >= SHOPPER_DAILY_SUBMISSION_CAP) { throw new ShopperSubmissionLimitError() }',
        )
        // The count is by account, not by source, so extension codes count too.
        expect(submit).not.toMatch(/submission_source\s*=\s*'manual'/)
        expect(route).toContain(
            "if (error instanceof ShopperSubmissionLimitError) { return respond( req, 'daily-limit', NextResponse.json( { error: 'daily-limit' }, { status: 429 }",
        )
    })

    it('a code that is already listed is checked before the limit, against what the store page shows, ignoring capitals', () => {
        const submit = fnBlock(
            repo,
            'export async function submitShopperCoupon',
        )
        expect(submit).toContain(
            'WHERE lower(code) = lower(${code}) AND ${onStoreSql(base)} AND ${visibleCouponsWhere()}',
        )
        expect(submit.indexOf('lower(code) = lower(${code})')).toBeLessThan(
            submit.indexOf('recent.total >= SHOPPER_DAILY_SUBMISSION_CAP'),
        )
        expect(submit).toContain('created: false')
        expect(route).toContain("result.created ? 'created' : 'already-listed'")
    })

    it('the code is stored as typed, for the store, as pending, with the account and the source, and nothing checks it at the store', () => {
        const submit = fnBlock(
            repo,
            'export async function submitShopperCoupon',
        )
        expect(submit).toContain(
            'id, code, site, title, description, status, expired, created_at, updated_at, submitted_by_user_id, submission_source',
        )
        expect(submit).toContain(
            "${''}, ${SHOPPER_COUPON_DESCRIPTION}, 'pending', FALSE",
        )
        expect(submit).toContain('${userId}, ${source}')
        // The form sends the source 'manual'; the route does not call out to the store.
        expect(form).toContain("source: 'manual'")
        expect(route).not.toMatch(/fetch\(/)
        expect(copy).toContain('does not check it at the store')
    })

    it('the website form does not mark a code as worked; only an extension submission can', () => {
        expect(route).toContain(
            "let stamp: CheckoutStampOutcome | null = null if (body.source === 'checkout') {",
        )
        expect(route).toContain(
            "body.source === 'checkout' && !stampRefused ? 'worked' : 'unverified'",
        )
        expect(copy).toContain('does not mark it as worked')
    })

    it('the store must be known: a coupon not shared by a shopper, or a store setup; the form is offered only then', () => {
        const known = fnBlock(repo, 'export async function isKnownStore')
        expect(known).toContain('AND submission_source IS NULL')
        expect(known).toContain('SELECT 1 FROM store_configs')
        expect(
            fnBlock(repo, 'export async function submitShopperCoupon'),
        ).toContain(
            'if (!(await isKnownStore(base, tx))) throw new UnknownStoreError()',
        )
        expect(storePage).toContain(
            '{knownStore && ( <div id="add-code" className="scroll-mt-24"> <AddCodeForm store={base} />',
        )
        expect(storePage).toContain(
            '<SuggestionForm initialValue={`https://${base}`} />',
        )
        expect(form).toContain('const NOT_A_STORE_MESSAGE')
    })

    it('the form is as the page describes: heading, field, button, sign-in link, load wait, client check, 64 characters', () => {
        expect(form).toContain('Know a code for {store}?')
        expect(form).toContain('Sign in to share a code')
        expect(form).toContain(
            'href={`/login?next=${encodeURIComponent(pathname)}`}',
        )
        expect(form).toContain('Coupon code </label>')
        expect(form).toContain("{busy ? 'Adding…' : 'Add code'}")
        expect(form).toContain('if (!mounted || isPending) return null')
        expect(form).toContain('maxLength={64}')
        expect(form).toContain('const normalized = normalizeShopperCode(code)')
        expect(form).toContain('It shows as Unverified until someone uses it.')
        expect(copy).not.toContain('Know a code for that store?')
        expect(copy).not.toContain('Know a code for the store?')
        expect(copy).toContain(
            'under the Know a code for heading (for nike.com it reads Know a code for nike.com?)',
        )
        expect(copy).toContain('Sign in to share a code')
        expect(copy).toContain('Coupon code field')
        expect(copy).toContain('Add code')
        expect(copy).toContain('up to 64 characters')
        expect(
            existsSync(
                resolve(
                    APP_ROOT,
                    'src/app/(marketing)/coupons/stores/page.tsx',
                ),
            ),
        ).toBe(true)
    })

    it('each message the page quotes is in the form, and the limit message is built from the cap', () => {
        const quoted = [
            COUPON_SUBMIT_MESSAGES.added,
            COUPON_SUBMIT_MESSAGES.alreadyListed,
            COUPON_SUBMIT_MESSAGES.invalid,
            COUPON_SUBMIT_MESSAGES.notAStore,
            COUPON_SUBMIT_MESSAGES.rateLimited,
            COUPON_SUBMIT_MESSAGES.failed,
        ]
        for (const message of quoted) {
            const needle = message.replace(/\s+/g, ' ')
            expect(
                form.replace(/'|"/g, '').replace(/\\'/g, ''),
                message,
            ).toContain(needle.replace(/'|"/g, ''))
        }
        expect(form).toContain(
            "const DAILY_LIMIT_MESSAGE = `You've shared ${SHOPPER_DAILY_SUBMISSION_CAP} codes today. Try again tomorrow.`",
        )
        expect(COUPON_SUBMIT_MESSAGES.dailyLimit).toBe(
            `You've shared ${SHOPPER_DAILY_SUBMISSION_CAP} codes today. Try again tomorrow.`,
        )
    })

    it('an added code is Unverified, is shown as Verified for 24 hours after a reported success, and an invalid or expired one is not listed', () => {
        expect(STATUS_META.pending.label).toBe('Unverified')
        expect(N.verifiedWindowHours).toBe(WORKED_VERIFIED_WINDOW_HOURS)
        expect(N.verifiedWindowHours).toBe(24)
        const now = Date.parse('2026-12-31T12:00:00Z')
        const hour = 60 * 60 * 1000
        expect(couponBadge('pending', null, now)?.label).toBe('Unverified')
        const recent = couponBadge('pending', new Date(now - hour), now)
        expect(recent?.label).toBe(STATUS_META.valid.label)
        expect(recent?.provenByRecentWork).toBe(true)
        expect(
            couponBadge('pending', new Date(now - 23 * hour), now)?.label,
        ).toBe(STATUS_META.valid.label)
        expect(
            couponBadge('pending', new Date(now - 25 * hour), now)?.label,
        ).toBe('Unverified')
        expect(isVisibleStatus('invalid')).toBe(false)
        expect(isVisibleStatus('expired')).toBe(false)
        expect(isVisibleStatus('pending')).toBe(true)
        expect(copy).toContain('is not listed on the store')
    })

    it('a store list puts proven codes first, then restricted ones, then the rest, and sinks failing codes without removing them', () => {
        expect(repo).toContain(
            'const proofTierSql = () => { return Prisma.sql`${provenSql()} DESC, (status IN (${Prisma.join([...RESTRICTED_COUPON_STATUSES])})) DESC,',
        )
        expect(repo).toContain(
            'Prisma.sql`${failingSinkSql()} ASC, ${keepsFailingSql()} ASC, ${proofTierSql()}, ${rankingOrderSql()}`',
        )
        expect(repo).toContain('Sunk, never hidden')
    })

    it('the query that lists a store page does not read the account that added a code', () => {
        const list = fnBlock(repo, 'export async function listStoreCoupons')
        const select = list.slice(
            list.indexOf('SELECT id, code, site'),
            list.indexOf('FROM coupons', list.indexOf('SELECT id, code, site')),
        )
        expect(select.length).toBeGreaterThan(50)
        expect(select).not.toMatch(/submitted_by|user_id|userId/i)
        expect(select).toContain('(submission_source IS NULL) AS "isSupplier"')
    })

    it('Download your data includes the codes you submitted, every status, newest first, with the fields the page lists', () => {
        const list = fnBlock(
            repo,
            'export async function listCodesSubmittedByUser',
        )
        expect(list).toContain(
            'SELECT site, code, status, expired, submission_source AS "submissionSource", created_at AS "submittedAt" FROM coupons WHERE submitted_by_user_id = ${userId} ORDER BY created_at DESC, id DESC',
        )
        expect(exportBuilder).toContain(
            'submittedCodes: input.submittedCodes.map(',
        )
        expect(dataPrivacy).toContain(
            'the codes you&apos;ve reported or submitted',
        )
        expect(dataPrivacy).toContain('title="Data & privacy"')
    })

    it('Delete my data and deleting the account take the account off the codes, which stay for other shoppers', () => {
        const unlink = fnBlock(
            repo,
            'export function unlinkCodesSubmittedByUser',
        )
        expect(unlink).toContain(
            'UPDATE coupons SET submitted_by_user_id = NULL WHERE submitted_by_user_id = ${userId}',
        )
        expect(deleteRoute).toContain('unlinkCodesSubmittedByUser(userId)')
        expect(dataPrivacy).toContain(
            'and any codes you shared. Your account and sign-in stay.',
        )
        expect(dataPrivacy).toContain(
            'Any codes you&apos;ve submitted stay but lose your name.',
        )
        expect(schema).toContain(
            'submittedBy User? @relation(fields: [submittedByUserId], references: [id], onDelete: SetNull)',
        )
        expect(copy).toContain(
            'Deleting your account leaves them in the same state',
        )
    })

    it('the extension setting is described as the page says, and the route asks an extension submission for the recorded consent', () => {
        const settings = flat(
            EXT_ROOT,
            'entrypoints/popup/views/SettingsView.tsx',
        )
        expect(settings).toContain(
            '<span>Share codes I enter at checkout</span>',
        )
        expect(settings).toContain(
            'Off unless you turn it on. Shares only the code and store, when the store accepts it. Requires sign-in.',
        )
        expect(route).toContain(
            "if ( body.source === 'checkout' && !CheckoutConsentProofSchema.safeParse(body.consent).success ) {",
        )
        expect(route).toContain("{ error: 'consent-required' }")
        expect(route).toContain("choice: z.literal('accepted')")
        expect(copy).toContain('Share codes I enter at checkout')
        expect(copy).toContain('off unless you turn it on')
    })

    it('an AI app submits through the submit_coupon tool, the same route and source as the form, in the group that makes changes; the public API is read-only', () => {
        expect(mcpTools).toContain("id: 'submit_coupon'")
        expect(mcpTools).toContain("tier: 'write'")
        expect(mcpTools).toContain("covers: ['POST /api/coupons/submit']")
        expect(mcpTools).toContain(
            "body: { site: args.store, code: args.code, source: 'manual' }",
        )
        expect(mcpRegistry).toContain('registerTool(submitCoupon)')
        const group = TIER_CONSENT_ROWS.find(row => row.tier === 'write')?.label
        expect(group).toBeTruthy()
        expect(copy).toContain(`"${group}"`)
        expect(COUPON_API_BODY.summary).toContain('It is read-only')
        expect(copy).toContain(
            'The public coupon API on this site is read-only',
        )
    })

    it('the sign-in step and the wait for the field are said as the form does them', () => {
        expect(copy).toContain(
            "opens the sign-in page with the store's page set as the place to come back to",
        )
        expect(copy).toContain(
            'The field appears once the page has loaded and Caramel knows whether you are signed in',
        )
        expect(copy).toContain('the form does not refresh the list')
        expect(form).toContain('NO router.refresh() AFTER A SUCCESSFUL ADD')
    })
})

describe('/submit-coupon-code page', () => {
    it('has one h1, a self-canonical and an answer-first summary', () => {
        const { container } = mount()
        expect(container.querySelectorAll('h1')).toHaveLength(1)
        expect(container.querySelector('h1')?.textContent).toBe(
            COUPON_SUBMIT_BODY.heading,
        )
        expect(screen.getByText(COUPON_SUBMIT_BODY.summary)).toBeTruthy()
        expect(metadata.alternates?.canonical).toBe(
            `https://grabcaramel.com${COUPON_SUBMIT_PATH}`,
        )
        // The first paragraph names the query and the steps, with the numbers.
        expect(COUPON_SUBMIT_BODY.summary).toMatch(/^To submit a coupon code/)
        expect(COUPON_SUBMIT_BODY.summary).toContain(
            `${N.codeMin} to ${N.codeMax}`,
        )
        expect(COUPON_SUBMIT_BODY.summary).toContain(String(N.dailyLimit))
    })

    it('the summary gives the code format as the pattern does, and the checked note says only what was done', () => {
        // First character must be a letter or digit (the pattern's first class).
        expect(COUPON_SUBMIT_BODY.summary).toContain(
            'starting with a letter or digit',
        )
        expect(SHOPPER_CODE_PATTERN.source.startsWith('^[A-Za-z0-9]')).toBe(
            true,
        )
        // Nobody signed in or submitted: the note must not say the page was
        // checked against the live site, and the date cannot be in the future.
        expect(COUPON_SUBMIT_BODY.checkedNote).not.toMatch(
            /checked against|as they are today|live/i,
        )
        expect(COUPON_SUBMIT_BODY.checkedNote).toContain('as of that date')
        expect(COUPON_SUBMIT_CHECKED_ON.getTime()).toBeLessThanOrEqual(
            Date.now(),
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
        expect(jumps).toEqual(COUPON_SUBMIT_SECTIONS.map(s => `#${s.id}`))
        for (const section of COUPON_SUBMIT_SECTIONS) {
            expect(
                container.querySelector(`section[id="${section.id}"]`),
                section.id,
            ).toBeTruthy()
        }
        expect(container.querySelectorAll('tbody tr')).toHaveLength(
            COUPON_SUBMIT_CHECKS.length,
        )
    })

    it('has FAQPage JSON-LD that is exactly the visible FAQ, and a breadcrumb', () => {
        const { container } = mount()
        const scripts = Array.from(
            container.querySelectorAll('script[type="application/ld+json"]'),
        ).map(script => JSON.parse(script.textContent || '') as unknown)
        expect(scripts).toContainEqual(faqPageJsonLd(COUPON_SUBMIT_FAQ))
        expect(
            scripts.some(
                s =>
                    typeof s === 'object' &&
                    s !== null &&
                    (s as { '@type'?: string })['@type'] === 'BreadcrumbList',
            ),
        ).toBe(true)
        for (const item of COUPON_SUBMIT_FAQ) {
            expect(screen.getByText(item.answer)).toBeTruthy()
            expect(screen.getByText(item.question)).toBeTruthy()
        }
    })

    it('makes no promise the product does not keep: no plan, price, guarantee or absolute wording, and no claim a code works', () => {
        const words = plain([
            COUPON_SUBMIT_BODY,
            COUPON_SUBMIT_CHECKS,
            COUPON_SUBMIT_SECTIONS,
            COUPON_SUBMIT_FAQ,
            metadata.title,
            metadata.description,
        ])
        const banned =
            /\b(guarantee[sd]?|certified|compliant|trial|premium|upgrade|paid|price|pricing|plans?|unlimited|always|never|every|any|instantly|will|free|secure|private|safe)\b/i
        expect(words).not.toMatch(banned)
        expect(mount().container.textContent ?? '').not.toMatch(banned)
        // "Verified" is the site's own label, named only as a display; no code is called verified.
        expect(words).not.toMatch(
            /\b(is|are|been|be|gets|get|becomes) verified\b|\bverified (by|code|coupon)/i,
        )
        expect(words).not.toMatch(/\b(works|will work|is valid)\b/i)
    })

    it('has no internal wording, tool or file names, vendors or infrastructure (the shared install sentence is left out)', () => {
        const { installBody: _shared, ...ownBody } = COUPON_SUBMIT_BODY
        const words = plain([
            ownBody,
            COUPON_SUBMIT_CHECKS,
            COUPON_SUBMIT_SECTIONS,
            COUPON_SUBMIT_FAQ,
        ])
        expect(words).not.toMatch(
            /\bthe code (of|behind|says|does)\b|\btheir code\b|\btests?\b|source file|repository|dokploy|better-auth|postgres|prisma|sentry|posthog|src\/|\.(ts|js|tsx)\b|submission_source|submitted_by|store_configs/i,
        )
    })
})

describe('/submit-coupon-code in the site surfaces', () => {
    it('has a Markdown twin that carries the sections, the table and the answers', async () => {
        expect(MARKDOWN_TWIN_PATHS).toContain(COUPON_SUBMIT_PATH)
        const res = await getMarkdownTwin(
            new Request(`https://grabcaramel.com${COUPON_SUBMIT_PATH}.md`),
            { params: Promise.resolve({ path: ['submit-coupon-code'] }) },
        )
        expect(res.status).toBe(200)
        const twin = await res.text()
        for (const section of COUPON_SUBMIT_SECTIONS) {
            expect(twin).toContain(`## ${markdownText(section.heading)}`)
        }
        for (const { question } of COUPON_SUBMIT_FAQ) {
            expect(twin).toContain(`### ${markdownText(question)}`)
        }
        for (const { name } of COUPON_SUBMIT_CHECKS) {
            expect(twin).toContain(markdownText(name))
        }
        expect(twin).toContain(
            `(https://grabcaramel.com${COUPON_SAVINGS_PATH})`,
        )
        expect(twin).not.toMatch(/\bfree\b/i)
    })

    it('llms.txt lists the page and llms-full.txt carries its summary, sections, table and answers', async () => {
        expect(await getLlms().text()).toContain(`${COUPON_SUBMIT_PATH})`)
        const full = await getLlmsFull().text()
        expect(full).toContain(COUPON_SUBMIT_BODY.summary)
        for (const section of COUPON_SUBMIT_SECTIONS) {
            for (const paragraph of section.paragraphs) {
                expect(full).toContain(paragraph)
            }
        }
        for (const { name, meaning } of COUPON_SUBMIT_CHECKS) {
            expect(full).toContain(`- ${name}: ${meaning}`)
        }
        for (const { answer } of COUPON_SUBMIT_FAQ) {
            expect(full).toContain(answer)
        }
        expect(full).toContain(
            `](https://grabcaramel.com${COUPON_SUBMIT_PATH})`,
        )
    })

    it('is linked, as a clickable link, from the docs hub, the apps page and the checkout-message guide', () => {
        const hubHrefs = DOCS_SECTIONS.flatMap(section =>
            section.links.map(link => link.href),
        )
        expect(hubHrefs).toContain(COUPON_SUBMIT_PATH)
        const apps = render(
            <SurfaceProvider>
                <AppsPageClient />
            </SurfaceProvider>,
        )
        const appsLink = Array.from(apps.container.querySelectorAll('a')).find(
            a => a.getAttribute('href') === COUPON_SUBMIT_PATH,
        )
        expect(appsLink?.textContent).toBeTruthy()
        cleanup()
        const refused = render(
            <SurfaceProvider>
                <CodeRefusedPage />
            </SurfaceProvider>,
        )
        const refusedLink = Array.from(
            refused.container.querySelectorAll('a'),
        ).find(a => a.getAttribute('href') === COUPON_SUBMIT_PATH)
        expect(refusedLink?.textContent).toBe('how to submit a coupon code')
    })
})
