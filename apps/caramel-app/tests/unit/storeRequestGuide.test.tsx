// @vitest-environment jsdom
import AppsPageClient from '@/app/(marketing)/apps/AppsPageClient'
import RequestAStorePage, {
    metadata,
} from '@/app/(marketing)/request-a-store/page'
import { GET as getLlmsFull } from '@/app/llms-full.txt/route'
import { GET as getLlms } from '@/app/llms.txt/route'
import { GET as getMarkdownTwin } from '@/app/md/[...path]/route'
import SearchSection from '@/components/supported-site/search-section'
import SuggestionForm from '@/components/supported-site/suggestion-form'
import { faqPageJsonLd } from '@/lib/jsonLd'
import { DOCS_SECTIONS } from '@/lib/marketing/docsContent'
import { COUPON_SUBMIT_PATH } from '@/lib/seo/couponSubmitGuide'
import { markdownText } from '@/lib/seo/markdownTwins/content'
import { MARKDOWN_TWIN_PATHS } from '@/lib/seo/markdownTwins/registry.mjs'
import {
    STORE_REQUEST_MESSAGES as M,
    STORE_REQUEST_BODY,
    STORE_REQUEST_CHECKED_ON,
    STORE_REQUEST_CHECKS,
    STORE_REQUEST_FAQ,
    STORE_REQUEST_PATH,
    STORE_REQUEST_SECTIONS,
} from '@/lib/seo/storeRequestGuide'
import { SurfaceProvider } from '@/lib/surface/SurfaceProvider'
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// /request-a-store states where the request form is, the words it shows, what
// the route refuses and saves, who can send the "supported" email and what a
// request becomes when the account behind it goes. The limits and the route's
// behaviour are pinned in storeRequestGuideBehavior.test.ts, which calls the
// real route. Here the page is tied to the form, its placement, the account
// screens and the email setting: the form and the search box are RENDERED and
// driven, and the sources are read with whitespace collapsed (so CRLF
// checkouts pass). Every read is inside apps/caramel-app except one run-time
// scan of the extension folder for a call to the request route (never an
// import), so nothing static reaches outside the web image's build context.

vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: vi.fn() }))
vi.mock('@/components/growth/InstallCallout', () => ({ default: () => null }))

const { toastMock } = vi.hoisted(() => ({
    toastMock: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}))
vi.mock('sonner', () => ({ toast: toastMock }))

const fetchMock = vi.fn()

beforeEach(() => {
    toastMock.success.mockClear()
    toastMock.warning.mockClear()
    toastMock.error.mockClear()
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
})

const APP_ROOT = resolve(__dirname, '../..')
const EXT_ROOT = resolve(APP_ROOT, '../caramel-extension')
/** Whitespace collapsed, so a pattern does not depend on line breaks or CRLF. */
const flat = (path: string): string =>
    readFileSync(resolve(APP_ROOT, path), 'utf8').replace(/\s+/g, ' ')

const storePage = flat('src/app/(marketing)/coupons/[store]/page.tsx')
const searchSource = flat('src/components/supported-site/search-section.tsx')
const homeSection = flat('src/components/SupportedSection.tsx')
const dataPrivacy = flat('src/app/profile/sections/DataPrivacySection.tsx')
const exportBuilder = flat('src/lib/profile/accountExport.ts')
const overviewRoute = flat('src/app/api/account/overview/route.ts')
const deleteDataRoute = flat('src/app/api/account/data/delete/route.ts')
const deleteAccountRoute = flat('src/app/api/account/delete/route.ts')
const notifyRoute = flat('src/app/api/ingest/site-suggestions/notify/route.ts')
const suggestions = flat('src/lib/siteSuggestions.ts')
const envSource = flat('src/lib/env.ts')
const schema = flat('prisma/schema.prisma')

/** The page's own wording as plain text (JSON quoting of double quotes undone). */
const plain = (value: unknown): string =>
    JSON.stringify(value).replace(/\\"/g, '"')

const copy = plain([
    STORE_REQUEST_BODY,
    STORE_REQUEST_CHECKS,
    STORE_REQUEST_SECTIONS,
    STORE_REQUEST_FAQ,
])

function mount() {
    return render(
        <SurfaceProvider>
            <RequestAStorePage />
        </SurfaceProvider>,
    )
}

const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })

/** Every source-like file under a folder, skipping build output and packages. */
function sourceFiles(dir: string): string[] {
    const found: string[] = []
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', '.output', '.wxt', 'dist'].includes(entry.name))
            continue
        const path = join(dir, entry.name)
        if (entry.isDirectory()) found.push(...sourceFiles(path))
        else if (/\.(js|mjs|ts|tsx)$/.test(entry.name)) found.push(path)
    }
    return found
}

describe('the form says what the page quotes', () => {
    it('shows the labels, the button and the two thank-you messages', async () => {
        fetchMock.mockResolvedValue({ ok: true })
        render(<SuggestionForm initialValue="https://store.com" />)
        expect(screen.getByLabelText('Store URL')).toBeTruthy()
        expect(
            screen.getByLabelText(
                'Email me when this store is supported (optional)',
            ),
        ).toBeTruthy()
        const button = await screen.findByRole('button', {
            name: /Request Support for/,
        })
        await waitFor(() =>
            expect((button as HTMLButtonElement).disabled).toBe(false),
        )
        expect(button.textContent).toBe('Request Support for https://store.com')

        fireEvent.click(button)
        await waitFor(() => expect(toastMock.success).toHaveBeenCalledTimes(1))
        expect(toastMock.success).toHaveBeenLastCalledWith(
            M.thanksNoEmail.replace('<the address>', 'https://store.com'),
        )

        type(
            'Email me when this store is supported (optional)',
            'me@example.com',
        )
        fireEvent.click(button)
        await waitFor(() => expect(toastMock.success).toHaveBeenCalledTimes(2))
        expect(toastMock.success).toHaveBeenLastCalledWith(
            M.thanksEmail
                .replace('<your email>', 'me@example.com')
                .replace('<the address>', 'https://store.com'),
        )
        // The email is sent only when it was typed.
        const bodies = fetchMock.mock.calls.map(call =>
            JSON.parse(String(call[1]?.body)),
        )
        expect(bodies[0]).toEqual({ url: 'https://store.com' })
        expect(bodies[1]).toEqual({
            url: 'https://store.com',
            email: 'me@example.com',
        })
    })

    it('refuses an address with no dot with the quoted message, and sends nothing', async () => {
        render(<SuggestionForm initialValue="" />)
        await waitFor(() =>
            expect(
                (
                    screen.getByRole('button', {
                        name: 'Request Support',
                    }) as HTMLButtonElement
                ).disabled,
            ).toBe(false),
        )
        type('Store URL', 'nodothere')
        fireEvent.click(screen.getByRole('button', { name: /Request Support/ }))
        await waitFor(() => expect(toastMock.warning).toHaveBeenCalledTimes(1))
        expect(toastMock.warning).toHaveBeenLastCalledWith(M.noDot)
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it("shows the route's own message when it refuses, and keeps what was typed", async () => {
        fetchMock.mockResolvedValue({
            ok: false,
            status: 429,
            json: async () => ({ error: M.hourly }),
        })
        render(<SuggestionForm initialValue="https://store.com" />)
        const button = await screen.findByRole('button', {
            name: /Request Support for/,
        })
        await waitFor(() =>
            expect((button as HTMLButtonElement).disabled).toBe(false),
        )
        fireEvent.click(button)
        await waitFor(() => expect(toastMock.warning).toHaveBeenCalledTimes(1))
        expect(toastMock.warning).toHaveBeenLastCalledWith(M.hourly)
        expect(
            (screen.getByLabelText('Store URL') as HTMLInputElement).value,
        ).toBe('https://store.com')
    })
})

describe('where the form shows', () => {
    it('opens on the supported stores page only after a search finds nothing, and not after a failed search', async () => {
        render(<SearchSection initialTopSites={[]} recentlyAddedStores={[]} />)
        expect(screen.queryByLabelText('Store URL')).toBeNull()
        fetchMock.mockResolvedValueOnce(Response.json({ sites: [] }))
        type('Search for a supported store', 'no such store')
        expect(await screen.findByLabelText('Store URL')).toBeTruthy()
        expect(
            (screen.getByLabelText('Store URL') as HTMLInputElement).value,
        ).toBe('')
        cleanup()

        render(<SearchSection initialTopSites={[]} recentlyAddedStores={[]} />)
        vi.spyOn(console, 'error').mockImplementation(() => {})
        fetchMock.mockResolvedValueOnce(
            Response.json({ error: 'x' }, { status: 500 }),
        )
        type('Search for a supported store', 'nike')
        expect(await screen.findByText(M.searchFailed)).toBeTruthy()
        expect(
            screen.getByRole('button', { name: 'Search again' }),
        ).toBeTruthy()
        expect(screen.queryByLabelText('Store URL')).toBeNull()
    })

    it('opens on a store page only for a real domain Caramel does not cover, filled in as https:// and the domain, and not when the check failed', () => {
        expect(storePage).toContain(
            'const unknownStore = Boolean(resolvedBase) && !knownStore && !knownStoreProbeFailed',
        )
        expect(storePage).toContain(
            '{unknownStore && ( <section aria-label={`Request support for ${base}`} className="mx-auto max-w-4xl pb-8" > <SuggestionForm initialValue={`https://${base}`} />',
        )
        // A covered store gets the add-a-code form instead.
        expect(storePage).toContain(
            '{knownStore && ( <div id="add-code" className="scroll-mt-24"> <AddCodeForm store={base} />',
        )
    })

    it('the home page button leads to the supported stores page, not to a form', () => {
        expect(homeSection).toContain('href="/supported-stores"')
        expect(homeSection).toContain('Request a Store </m.a>')
        expect(searchSource).toContain(
            '{searched && !failed && ( <SuggestionForm',
        )
    })

    it('the extension folder has no call to the request route', () => {
        expect(existsSync(EXT_ROOT)).toBe(true)
        const files = sourceFiles(EXT_ROOT)
        expect(files.length).toBeGreaterThan(50)
        const callers = files.filter(file =>
            readFileSync(file, 'utf8').includes('sites/suggest'),
        )
        expect(callers).toEqual([])
    })
})

describe('statuses, the email and the account side, as the page says them', () => {
    it('the form says it will add the store, and the page describes that wording rather than hiding it', () => {
        const formSource = flat(
            'src/components/supported-site/suggestion-form.tsx',
        )
        expect(formSource).toContain(
            'We don’t support that store yet. Let us know and we’ll add it!',
        )
        expect(copy).toContain('Let us know and we’ll add it!')
        expect(copy).not.toContain('promises no date')
    })

    it('a request starts as new and the later values are the ones the page lists', () => {
        expect(schema).toContain('status String @default("new")')
        expect(suggestions).toContain(
            "const SITE_SUGGESTION_STATUSES = [ 'new', 'imported', 'rejected', 'unsupported', 'supported', ] as const",
        )
        expect(copy).toContain('imported, rejected, unsupported and supported')
    })

    it('the email goes only to a supported request with an email that was not already sent, one per address and store', () => {
        expect(suggestions).toContain("if (row.status !== 'supported') {")
        expect(suggestions).toContain('if (!row.requesterEmail) {')
        expect(suggestions).toContain('if (row.notifiedAt) {')
        expect(suggestions).toContain(
            'const key = noticeKey(row.domain, row.requesterEmail)',
        )
    })

    it('a send is triggered by the Caramel side, or by a setting that is off unless turned on', () => {
        expect(notifyRoute).toContain("apiKey: 'ingest'")
        expect(envSource).toContain(
            "SITE_SUGGESTIONS_AUTO_NOTIFY: z.enum(['true', 'false']).default('false')",
        )
        expect(suggestions).toContain(
            "return env.SITE_SUGGESTIONS_AUTO_NOTIFY === 'true'",
        )
        expect(suggestions).toContain(
            'if (siteSuggestionAutoNotifyEnabled()) { const notice = await notifySupportedRequesters(',
        )
    })

    it('the profile counts requests with the same rule the delete uses, and the download lists store, status and date', () => {
        expect(overviewRoute).toContain('siteSuggestionIdentityWhere({')
        expect(deleteDataRoute).toContain(
            'where: siteSuggestionIdentityWhere({ userId, email }), data: SITE_SUGGESTION_SCRUB_DATA,',
        )
        expect(deleteAccountRoute).toContain(
            'where: siteSuggestionIdentityWhere({ userId, email }), data: SITE_SUGGESTION_SCRUB_DATA,',
        )
        expect(exportBuilder).toContain(
            'storeRequests: input.siteSuggestions.map(row => ({ domain: row.domain, status: row.status, requestedAt: row.createdAt.toISOString(), }))',
        )
        expect(dataPrivacy).toContain('your email and device details off')
        expect(dataPrivacy).toContain('the request itself stays')
        expect(dataPrivacy).toContain('title="Data & privacy"')
        expect(copy).toContain('Data & privacy')
        expect(copy.toLowerCase()).toContain('the request itself stays')
    })
})

describe('/request-a-store page', () => {
    it('has one h1, a self-canonical and an answer-first summary', () => {
        const { container } = mount()
        expect(container.querySelectorAll('h1')).toHaveLength(1)
        expect(container.querySelector('h1')?.textContent).toBe(
            STORE_REQUEST_BODY.heading,
        )
        expect(screen.getByText(STORE_REQUEST_BODY.summary)).toBeTruthy()
        expect(metadata.alternates?.canonical).toBe(
            `https://grabcaramel.com${STORE_REQUEST_PATH}`,
        )
        expect(STORE_REQUEST_BODY.summary).toMatch(
            /^To ask Caramel to support a store/,
        )
        expect(STORE_REQUEST_BODY.summary).toContain('Request Support')
        expect(STORE_REQUEST_BODY.checkedNote).toContain('as of that date')
        expect(STORE_REQUEST_BODY.checkedNote).not.toMatch(
            /checked against|as they are today/i,
        )
        expect(STORE_REQUEST_CHECKED_ON.getTime()).toBeLessThanOrEqual(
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
        expect(jumps).toEqual(STORE_REQUEST_SECTIONS.map(s => `#${s.id}`))
        for (const section of STORE_REQUEST_SECTIONS) {
            expect(
                container.querySelector(`section[id="${section.id}"]`),
                section.id,
            ).toBeTruthy()
        }
        expect(container.querySelectorAll('tbody tr')).toHaveLength(
            STORE_REQUEST_CHECKS.length,
        )
    })

    it('has FAQPage JSON-LD that is exactly the visible FAQ, and a breadcrumb', () => {
        const { container } = mount()
        const scripts = Array.from(
            container.querySelectorAll('script[type="application/ld+json"]'),
        ).map(script => JSON.parse(script.textContent || '') as unknown)
        expect(scripts).toContainEqual(faqPageJsonLd(STORE_REQUEST_FAQ))
        expect(
            scripts.some(
                s =>
                    typeof s === 'object' &&
                    s !== null &&
                    (s as { '@type'?: string })['@type'] === 'BreadcrumbList',
            ),
        ).toBe(true)
        for (const item of STORE_REQUEST_FAQ) {
            expect(screen.getByText(item.answer)).toBeTruthy()
            expect(screen.getByText(item.question)).toBeTruthy()
        }
    })

    it('links onward to the code-submission guide and the supported stores page', () => {
        const { container } = mount()
        const hrefs = Array.from(container.querySelectorAll('a')).map(a =>
            a.getAttribute('href'),
        )
        expect(hrefs).toContain(COUPON_SUBMIT_PATH)
        expect(hrefs).toContain('/supported-stores')
    })

    it('makes no promise the product does not keep: no plan, price, guarantee or absolute wording', () => {
        const words = plain([
            STORE_REQUEST_BODY,
            STORE_REQUEST_CHECKS,
            STORE_REQUEST_SECTIONS,
            STORE_REQUEST_FAQ,
            metadata.title,
            metadata.description,
        ])
        const banned =
            /\b(guarantee[sd]?|certified|compliant|trial|premium|upgrade|paid|price|pricing|plans?|unlimited|always|never|every|any|instantly|will|free|secure|private|safe|verified)\b/i
        expect(words).not.toMatch(banned)
        expect(mount().container.textContent ?? '').not.toMatch(banned)
        // No claim that Caramel adds the store.
        expect(words).not.toMatch(/\b(we add|gets added|we will|you will)\b/i)
    })

    it('has no internal wording, tool or file names, vendors or infrastructure (the shared install sentence is left out)', () => {
        const { installBody: _shared, ...ownBody } = STORE_REQUEST_BODY
        const words = plain([
            ownBody,
            STORE_REQUEST_CHECKS,
            STORE_REQUEST_SECTIONS,
            STORE_REQUEST_FAQ,
        ])
        expect(words).not.toMatch(
            /\bthe code (of|behind|says|does)\b|\btheir code\b|\btests?\b|source file|repository|dokploy|better-auth|postgres|prisma|sentry|posthog|src\/|\.(ts|js|tsx)\b|site_suggestions|ingest|bearer|operator|pipeline|aladdin|@devino|api key/i,
        )
    })
})

describe('/request-a-store in the site surfaces', () => {
    it('has a Markdown twin that carries the sections, the table and the answers', async () => {
        expect(MARKDOWN_TWIN_PATHS).toContain(STORE_REQUEST_PATH)
        const res = await getMarkdownTwin(
            new Request(`https://grabcaramel.com${STORE_REQUEST_PATH}.md`),
            { params: Promise.resolve({ path: ['request-a-store'] }) },
        )
        expect(res.status).toBe(200)
        const twin = await res.text()
        for (const section of STORE_REQUEST_SECTIONS) {
            expect(twin).toContain(`## ${markdownText(section.heading)}`)
        }
        for (const { question } of STORE_REQUEST_FAQ) {
            expect(twin).toContain(`### ${markdownText(question)}`)
        }
        for (const { name } of STORE_REQUEST_CHECKS) {
            expect(twin).toContain(markdownText(name))
        }
        expect(twin).toContain(`(https://grabcaramel.com${COUPON_SUBMIT_PATH})`)
        expect(twin).not.toMatch(/\bfree\b/i)
    })

    it('llms.txt lists the page and llms-full.txt carries its summary, sections, table and answers', async () => {
        expect(await getLlms().text()).toContain(`${STORE_REQUEST_PATH})`)
        const full = await getLlmsFull().text()
        expect(full).toContain(STORE_REQUEST_BODY.summary)
        for (const section of STORE_REQUEST_SECTIONS) {
            for (const paragraph of section.paragraphs) {
                expect(full).toContain(paragraph)
            }
        }
        for (const { name, meaning } of STORE_REQUEST_CHECKS) {
            expect(full).toContain(`- ${name}: ${meaning}`)
        }
        for (const { answer } of STORE_REQUEST_FAQ) {
            expect(full).toContain(answer)
        }
        expect(full).toContain(
            `](https://grabcaramel.com${STORE_REQUEST_PATH})`,
        )
    })

    it('is linked, as a clickable link, from the docs hub, the apps page and the supported stores search box', () => {
        const hubHrefs = DOCS_SECTIONS.flatMap(section =>
            section.links.map(link => link.href),
        )
        expect(hubHrefs).toContain(STORE_REQUEST_PATH)
        const apps = render(
            <SurfaceProvider>
                <AppsPageClient />
            </SurfaceProvider>,
        )
        const appsLink = Array.from(apps.container.querySelectorAll('a')).find(
            a => a.getAttribute('href') === STORE_REQUEST_PATH,
        )
        expect(appsLink?.textContent).toBeTruthy()
        cleanup()
        const search = render(
            <SearchSection initialTopSites={[]} recentlyAddedStores={[]} />,
        )
        const searchLink = Array.from(
            search.container.querySelectorAll('a'),
        ).find(a => a.getAttribute('href') === STORE_REQUEST_PATH)
        expect(searchLink?.textContent).toBe('How store requests work')
    })
})
