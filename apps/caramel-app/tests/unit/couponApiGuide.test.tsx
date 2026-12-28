// @vitest-environment jsdom
import AgentSetupPage from '@/app/(marketing)/agent-setup/page'
import CouponApiPage, { metadata } from '@/app/(marketing)/coupon-api/page'
import { GET as getLlmsFull } from '@/app/llms-full.txt/route'
import { GET as getLlms } from '@/app/llms.txt/route'
import { GET as getMarkdownTwin } from '@/app/md/[...path]/route'
import { faqPageJsonLd } from '@/lib/jsonLd'
import { DOCS_SECTIONS } from '@/lib/marketing/docsContent'
import { NOT_A_MERCHANT_SITES } from '@/lib/notAMerchantSites'
import {
    COUPON_API_BODY,
    COUPON_API_FAQ,
    COUPON_API_FIELDS,
    COUPON_API_NOT_A_MERCHANT,
    COUPON_API_PARAMETERS,
    COUPON_API_PATH,
    COUPON_API_SECTIONS,
    COUPON_API_NUMBERS as N,
} from '@/lib/seo/couponApiGuide'
import { markdownText } from '@/lib/seo/markdownTwins/content'
import { MARKDOWN_TWIN_PATHS } from '@/lib/seo/markdownTwins/registry.mjs'
import { resolveStoreDomain } from '@/lib/storeDomain'
import { SurfaceProvider } from '@/lib/surface/SurfaceProvider'
import { cleanup, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

// /coupon-api states numbers and conditions of two routes. What is pinned here
// is that each of them is still the one the route code sets: the test reads the
// route files and compares, so a changed cap or limit fails here before the
// page says something the API no longer does.

vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: vi.fn() }))

afterEach(cleanup)

const APP_ROOT = resolve(__dirname, '../..')
const source = (path: string): string =>
    readFileSync(resolve(APP_ROOT, path), 'utf8')

const couponsRoute = source('src/app/api/coupons/route.ts')
const storesRoute = source('src/app/api/coupons/stores/route.ts')
const rateLimit = source('src/lib/rateLimit.ts')
const withRoute = source('src/lib/api/withRoute.ts')

function number(text: string, pattern: RegExp): number {
    const match = pattern.exec(text)
    expect(match, String(pattern)).not.toBeNull()
    return Number(match?.[1])
}

function mount() {
    return render(
        <SurfaceProvider>
            <CouponApiPage />
        </SurfaceProvider>,
    )
}

describe('/coupon-api states what the route code sets', () => {
    it('limit, page and text caps of /api/coupons', () => {
        expect(number(couponsRoute, /get\('limit'\) \|\| '(\d+)'/)).toBe(
            N.defaultLimit,
        )
        expect(number(couponsRoute, /Math\.min\(rawLimit, (\d+)\)/)).toBe(
            N.maxLimit,
        )
        expect(number(couponsRoute, /Math\.min\(rawPage, (\d+)\)/)).toBe(
            N.maxPage,
        )
        expect(
            number(
                couponsRoute,
                /get\('search'\) \|\| ''\)\.slice\(0, (\d+)\)/,
            ),
        ).toBe(N.searchCharacters)
        expect(
            number(
                couponsRoute,
                /get\('key_words'\) \|\| ''\)\.slice\(0, (\d+)\)/,
            ),
        ).toBe(N.keyWordsCharacters)
    })

    it('every parameter in the table is one the route reads', () => {
        for (const { name } of COUPON_API_PARAMETERS) {
            expect(couponsRoute, name).toContain(`get('${name}')`)
        }
        expect(couponsRoute).not.toMatch(
            new RegExp(
                `get\\('(?!${COUPON_API_PARAMETERS.map(p => p.name).join('|')})`,
            ),
        )
    })

    it('limit of /api/coupons/stores', () => {
        expect(number(storesRoute, /DEFAULT_LIMIT = (\d+)/)).toBe(
            N.storesDefaultLimit,
        )
        expect(number(storesRoute, /MAX_LIMIT = (\d+)/)).toBe(N.storesMaxLimit)
    })

    it('request limit, burst limit and the 429 answer', () => {
        expect(
            number(rateLimit, /read: \{ points: (\d+), duration: 60 \}/),
        ).toBe(N.requestsPerMinute)
        expect(
            number(rateLimit, /BURST = \{ points: (\d+), duration: \d+ \}/),
        ).toBe(N.burstRequests)
        expect(
            number(rateLimit, /BURST = \{ points: \d+, duration: (\d+) \}/),
        ).toBe(N.burstSeconds)
        expect(rateLimit).toContain("'Too many requests. Please slow down.'")
        expect(rateLimit).toContain("headers.set('Retry-After'")
        expect(rateLimit).toContain('retryAfter: retryAfterSec')
        const page = COUPON_API_SECTIONS.map(s => s.paragraphs.join(' ')).join(
            ' ',
        )
        expect(page).toContain(
            '{"error":"Too many requests. Please slow down.","retryAfter":<seconds>}',
        )
    })

    it('both routes are public reads: the read limit and no key, origin gate or CORS option', () => {
        for (const route of [couponsRoute, storesRoute]) {
            const config = /withRoute\(\s*\{([^}]*)\}/.exec(route)?.[1] ?? ''
            expect(config).toContain("method: 'GET'")
            expect(config).toContain("rateLimit: 'read'")
            expect(config).not.toMatch(/\b(auth|apiKey|origin|cors)\b/)
        }
        // With no cors option withRoute sends no CORS header at all.
        expect(withRoute).toContain("config.cors ?? 'none'")
        expect(withRoute).toMatch(/if \(mode === 'none'\) return headers/)
    })

    it('the cache lifetime, the 400 answer and the checkout hosts', () => {
        expect(
            number(couponsRoute, /s-maxage=(\d+), stale-while-revalidate/),
        ).toBe(N.cacheSeconds)
        expect(couponsRoute).toContain("error: 'Invalid site parameter'")
        expect(couponsRoute).toContain('{ status: 400 }')
        expect(COUPON_API_NOT_A_MERCHANT).toEqual([...NOT_A_MERCHANT_SITES])
        expect(COUPON_API_NOT_A_MERCHANT.length).toBeGreaterThan(0)
        const one = COUPON_API_SECTIONS[0].paragraphs.join(' ')
        for (const site of NOT_A_MERCHANT_SITES) expect(one).toContain(site)
    })

    it('the corrected statements: expiry, caches, fixed windows, the 500 answer', () => {
        // expired codes are left out of every listing, so `expired` is false.
        expect(source('src/lib/couponsRepo.ts')).toMatch(
            /status IN \(\$\{Prisma\.join\(\[\.\.\.VISIBLE_COUPON_STATUSES\]\)\}\) AND expired = FALSE/,
        )
        // expiry is nullable opaque text; the repo's own prompt says "-" occurs.
        expect(source('src/lib/couponsDb.ts')).toMatch(
            /expiry: z\.string\(\)\.nullable\(\)/,
        )
        expect(source('src/lib/agentSetup/agentSetup.config.ts')).toContain(
            'an opaque display string such as',
        )
        const expiry = COUPON_API_FIELDS.find(f => f.name === 'expiry, expired')
        expect(expiry?.meaning).toContain('a dash ("-") instead of null')
        expect(expiry?.meaning).toContain('expired is false on every coupon')
        // the store lookup's own lifetime
        expect(
            number(storesRoute, /s-maxage=(\d+), stale-while-revalidate/),
        ).toBe(N.storesCacheSeconds)
        // the max-age comes from outside the code: the routes never set it
        expect(couponsRoute).not.toContain('max-age=14400')
        const limits = COUPON_API_SECTIONS.find(s => s.id === 'limits')!
        const text = limits.paragraphs.join(' ')
        expect(text).toContain('max-age=14400')
        expect(text).toContain('As of 28 December 2026')
        // fixed windows, not sliding
        expect(text).toContain('Both windows are fixed')
        expect(text).not.toMatch(/in any \d+ seconds/)
        expect(COUPON_API_FAQ.map(f => f.answer).join(' ')).toContain(
            'fixed windows, not sliding ones',
        )
        // the 500 answer both routes give
        expect(text).toContain('HTTP 500 with {"error":"..."}')
        expect(couponsRoute).toContain("message: 'Error fetching coupons.'")
        expect(storesRoute).toContain("message: 'Failed to load store options'")
        expect(source('src/lib/api/handleRouteError.ts')).toMatch(/500/)
    })

    it('how site is read: a bare domain, a www host and a full address reach one store; a bare suffix none', () => {
        for (const value of [
            'nike.com',
            'www.nike.com',
            'https://www.nike.com/men',
        ]) {
            expect(resolveStoreDomain(value), value).toBe('nike.com')
        }
        expect(resolveStoreDomain('co.uk')).toBeNull()
    })

    it('every field named in the table exists in the coupon row or the signal overlay', () => {
        const schema =
            source('src/lib/couponsDb.ts') + source('src/lib/couponSignals.ts')
        const fields = COUPON_API_FIELDS.flatMap(row =>
            row.name.split(',').map(name => name.trim()),
        )
        expect(fields.length).toBeGreaterThan(15)
        for (const field of fields) {
            expect(schema, field).toMatch(new RegExp(`\\b${field}\\b`))
        }
    })
})

describe('/coupon-api page', () => {
    it('has one h1, a self-canonical and an answer-first summary', () => {
        const { container } = mount()
        expect(container.querySelectorAll('h1')).toHaveLength(1)
        expect(container.querySelector('h1')?.textContent).toBe(
            COUPON_API_BODY.heading,
        )
        expect(screen.getByText(COUPON_API_BODY.summary)).toBeTruthy()
        expect(COUPON_API_BODY.summary).toContain('/api/coupons?site=nike.com')
        expect(metadata.alternates?.canonical).toBe(
            `https://grabcaramel.com${COUPON_API_PATH}`,
        )
    })

    it('has a title of at most 60 characters and a description of 140 to 158', () => {
        const title = String(metadata.title)
        const description = String(metadata.description)
        expect(title.length).toBeLessThanOrEqual(60)
        expect(description.length).toBeGreaterThanOrEqual(140)
        expect(description.length).toBeLessThanOrEqual(158)
        // The description repeats the one number it gives.
        expect(description).toContain(
            `${N.requestsPerMinute} requests a minute`,
        )
    })

    it('every section can be reached from the list at the top and every command is shown', () => {
        const { container } = mount()
        const jumps = Array.from(
            container.querySelectorAll('nav a[href^="#"]'),
        ).map(link => link.getAttribute('href'))
        expect(jumps).toEqual(COUPON_API_SECTIONS.map(s => `#${s.id}`))
        for (const section of COUPON_API_SECTIONS) {
            expect(
                container.querySelector(`section[id="${section.id}"]`),
                section.id,
            ).toBeTruthy()
            if (section.code) {
                expect(container.textContent).toContain(section.code)
            }
        }
        const rows = container.querySelectorAll('tbody tr')
        expect(rows).toHaveLength(
            COUPON_API_PARAMETERS.length + COUPON_API_FIELDS.length,
        )
    })

    it('has FAQPage JSON-LD that is exactly the visible FAQ', () => {
        const { container } = mount()
        const scripts = Array.from(
            container.querySelectorAll('script[type="application/ld+json"]'),
        ).map(script => JSON.parse(script.textContent || '') as unknown)
        expect(scripts).toContainEqual(faqPageJsonLd(COUPON_API_FAQ))
        for (const item of COUPON_API_FAQ) {
            expect(screen.getByText(item.answer)).toBeTruthy()
            expect(screen.getByText(item.question)).toBeTruthy()
        }
    })

    it('makes no promise a route does not keep: no pricing, plan, guarantee or trial wording', () => {
        const text = JSON.stringify([
            COUPON_API_BODY,
            COUPON_API_SECTIONS,
            COUPON_API_PARAMETERS,
            COUPON_API_FIELDS,
            COUPON_API_FAQ,
            metadata.title,
            metadata.description,
        ])
        expect(text).not.toMatch(
            /\b(guarantee[sd]?|certified|compliant|trial|premium|upgrade|paid|price|pricing|plans?|unlimited|always|free|supported)\b/i,
        )
        // The rendered page and its twin are held to the same words.
        expect(mount().container.textContent).not.toMatch(
            /\b(free|supported way|guarantee[sd]?)\b/i,
        )
        // The one place the word occurs says the opposite.
        expect(COUPON_API_FAQ.map(item => item.answer).join(' ')).toContain(
            'does not promise',
        )
    })
})

describe('/coupon-api in the site surfaces', () => {
    it('has a Markdown twin that carries the sections and answers', async () => {
        expect(MARKDOWN_TWIN_PATHS).toContain(COUPON_API_PATH)
        const res = await getMarkdownTwin(
            new Request(`https://grabcaramel.com${COUPON_API_PATH}.md`),
            { params: Promise.resolve({ path: ['coupon-api'] }) },
        )
        expect(res.status).toBe(200)
        const twin = await res.text()
        for (const section of COUPON_API_SECTIONS) {
            expect(twin).toContain(`## ${markdownText(section.heading)}`)
        }
        for (const { question } of COUPON_API_FAQ) {
            expect(twin).toContain(`### ${markdownText(question)}`)
        }
        for (const section of COUPON_API_SECTIONS) {
            if (section.code) expect(twin).toContain(section.code)
        }
        expect(twin).not.toMatch(/\bfree\b/i)
        expect(twin).toContain(markdownText(COUPON_API_BODY.installBody))
    })

    it('llms.txt lists the page and llms-full.txt carries its numbers and answers', async () => {
        expect(await getLlms().text()).toContain(`${COUPON_API_PATH})`)
        const full = await getLlmsFull().text()
        expect(full).toContain(COUPON_API_BODY.summary)
        for (const section of COUPON_API_SECTIONS) {
            for (const paragraph of section.paragraphs) {
                expect(full).toContain(paragraph)
            }
        }
        for (const { answer } of COUPON_API_FAQ) expect(full).toContain(answer)
        for (const { name, meaning } of [
            ...COUPON_API_PARAMETERS,
            ...COUPON_API_FIELDS,
        ]) {
            expect(full).toContain(`- ${name}: ${meaning}`)
        }
    })

    it('is linked from the docs hub and from the agent setup page', () => {
        const hubHrefs = DOCS_SECTIONS.flatMap(section =>
            (section.links ?? []).map(link => link.href),
        )
        expect(hubHrefs).toContain(COUPON_API_PATH)
        const { container } = render(
            <SurfaceProvider>
                <AgentSetupPage />
            </SurfaceProvider>,
        )
        const link = Array.from(container.querySelectorAll('a')).find(
            a => a.getAttribute('href') === COUPON_API_PATH,
        )
        expect(link?.textContent).toBe('coupon code API guide')
    })
})
