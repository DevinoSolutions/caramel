// @vitest-environment jsdom
import AgentSetupPage from '@/app/(marketing)/agent-setup/page'
import AppsPageClient from '@/app/(marketing)/apps/AppsPageClient'
import CouponMcpServerPage, {
    metadata,
} from '@/app/(marketing)/coupon-mcp-server/page'
import { GET as getLlmsFull } from '@/app/llms-full.txt/route'
import { GET as getLlms } from '@/app/llms.txt/route'
import { GET as getMarkdownTwin } from '@/app/md/[...path]/route'
import { STATUS_META, WORKED_VERIFIED_WINDOW_HOURS } from '@/lib/coupons'
import { faqPageJsonLd } from '@/lib/jsonLd'
import { DOCS_SECTIONS } from '@/lib/marketing/docsContent'
import { couponTrust } from '@/lib/mcp/couponTrust'
import {
    ACCESS_TOKEN_TTL_SECONDS,
    MCP_RESOURCE,
    MCP_TIERS,
    REFRESH_TOKEN_TTL_SECONDS,
    TIER_CONSENT_ROWS,
} from '@/lib/mcp/oauthConfig'
import {
    COUPON_MCP_BODY,
    COUPON_MCP_FAQ,
    COUPON_MCP_GROUPS,
    COUPON_MCP_PATH,
    COUPON_MCP_SECTIONS,
    COUPON_MCP_TOKEN_DAYS,
    COUPON_MCP_TOOLS,
    COUPON_MCP_URLS,
    COUPON_MCP_NUMBERS as N,
} from '@/lib/seo/couponMcpGuide'
import { markdownCode, markdownText } from '@/lib/seo/markdownTwins/content'
import { MARKDOWN_TWIN_PATHS } from '@/lib/seo/markdownTwins/registry.mjs'
import { SurfaceProvider } from '@/lib/surface/SurfaceProvider'
import { cleanup, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

// /coupon-mcp-server states numbers, tools and conditions of the MCP server.
// What is pinned here is that each one is still the one the code sets: the test
// reads the source files (and calls the real trust function) and compares, so a
// changed cap, tool, tier or lifetime fails here before the page says
// something the server no longer does.

vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: vi.fn() }))

afterEach(cleanup)

const APP_ROOT = resolve(__dirname, '../..')
const source = (path: string): string =>
    readFileSync(resolve(APP_ROOT, path), 'utf8')
/** Whitespace collapsed, so a pattern does not depend on line breaks or CRLF. */
const flat = (path: string): string => source(path).replace(/\s+/g, ' ')

const couponTools = flat('src/lib/mcp/tools/coupons.ts')
const accountTools = flat('src/lib/mcp/tools/account.ts')
const connectionTools = flat('src/lib/mcp/tools/connections.ts')
const allTools = `${couponTools} ${accountTools} ${connectionTools}`
const codeMode = flat('src/lib/mcp/codeMode.ts')
const cpuBudget = flat('src/lib/mcp/cpuBudget.ts')
const confirmToken = flat('src/lib/mcp/confirmToken.ts')
const mcpRoute = flat('src/app/api/mcp/route.ts')
const principal = flat('src/lib/mcp/principal.ts')
const authSource = flat('src/lib/auth/auth.ts')
const consentPage = flat('src/app/(auth)/oauth/consent/page.tsx')
const agentConfig = flat('src/lib/agentSetup/agentSetup.config.ts')
const registry = flat('src/lib/mcp/tools/registry.ts')

function number(text: string, pattern: RegExp): number {
    const match = pattern.exec(text)
    expect(match, String(pattern)).not.toBeNull()
    return Number(match?.[1])
}

/** The text of one tool's definition, from its id to the next tool's id. */
function toolBlock(file: string, id: string): string {
    const start = file.indexOf(`id: '${id}'`)
    expect(start, id).toBeGreaterThanOrEqual(0)
    const next = file.indexOf(" id: '", start + 10)
    return file.slice(start, next === -1 ? undefined : next)
}

/** Every tool id in the three tool files, with its tier and whether it confirms. */
function toolsInCode(): { id: string; tier: string; confirms: boolean }[] {
    const found: { id: string; tier: string; confirms: boolean }[] = []
    for (const file of [couponTools, accountTools, connectionTools]) {
        const ids = [...file.matchAll(/ id: '([a-z_]+)', title:/g)]
        ids.forEach((match, index) => {
            const end = ids[index + 1]?.index ?? file.length
            const block = file.slice(match.index, end)
            found.push({
                id: match[1] ?? '',
                tier: /tier: '(\w+)'/.exec(block)?.[1] ?? '',
                confirms: block.includes(' confirm: '),
            })
        })
    }
    return found
}

function mount() {
    return render(
        <SurfaceProvider>
            <CouponMcpServerPage />
        </SurfaceProvider>,
    )
}

describe('/coupon-mcp-server states what the MCP code sets', () => {
    it('the address, the directory address and the Claude Code command', () => {
        expect(MCP_RESOURCE).toBe('https://grabcaramel.com/api/mcp')
        expect(COUPON_MCP_URLS.mcp).toBe(MCP_RESOURCE)
        expect(mcpRoute).toContain(
            "url.searchParams.get('tools') === 'directory'",
        )
        expect(COUPON_MCP_URLS.directory).toBe(
            `${MCP_RESOURCE}?tools=directory`,
        )
        // The same command the agent setup manifest gives.
        expect(agentConfig).toContain(
            'claude mcp add --transport http caramel ${MCP_URL}',
        )
        const connect = COUPON_MCP_SECTIONS.find(s => s.id === 'connect')
        expect(connect?.code).toBe(
            `claude mcp add --transport http caramel ${MCP_RESOURCE}`,
        )
    })

    it('a request without a token is a 401 with a challenge, and the body is capped', () => {
        expect(mcpRoute).toContain('status: 401')
        expect(mcpRoute).toContain(
            "'WWW-Authenticate': `Bearer ${params.join(', ')}`",
        )
        expect(mcpRoute).toContain(
            'resource_metadata="${PROTECTED_RESOURCE_METADATA_URL}"',
        )
        expect(
            number(mcpRoute, /MCP_MAX_BODY_BYTES = (\d+) \* 1024/) * 1024,
        ).toBe(N.maxBodyBytes)
        expect(mcpRoute).toMatch(/jsonRpcError\(\s*413,/)
    })

    it('dynamic client registration is on, with no client secret to copy', () => {
        expect(authSource).toContain('allowDynamicClientRegistration: true')
        expect(authSource).toContain(
            'allowUnauthenticatedClientRegistration: true',
        )
    })

    it('the groups are the six on the consent screen, in its words, and the first is read', () => {
        expect(MCP_TIERS).toHaveLength(6)
        expect(COUPON_MCP_GROUPS).toHaveLength(TIER_CONSENT_ROWS.length)
        expect(TIER_CONSENT_ROWS[0]?.tier).toBe('read')
        expect(TIER_CONSENT_ROWS[1]?.tier).toBe('write')
        for (const [index, row] of TIER_CONSENT_ROWS.entries()) {
            expect(COUPON_MCP_GROUPS[index]?.name).toBe(row.label)
            expect(COUPON_MCP_GROUPS[index]?.meaning).toContain(row.detail)
        }
    })

    it('the consent screen offers the groups an app asked for; an unrecognized app starts with read only', () => {
        expect(consentPage).toContain('TIER_CONSENT_ROWS.filter(')
        expect(consentPage).toContain('requestedTiers.includes(row.tier)')
        expect(consentPage).toContain(
            "checked: match.client ? true : row.tier === 'read'",
        )
    })

    it('a tool outside the grant is not listed, a Code Mode call to it throws SCOPE_MISSING, and request_scopes names the way on', () => {
        const guard = flat('src/lib/mcp/guard.ts')
        expect(guard).toContain("code: 'SCOPE_MISSING'")
        expect(guard).toContain("next: { tool: 'request_scopes'")
        expect(connectionTools).toContain('Ask the user to reconnect Caramel')
        expect(flat('src/lib/mcp/server.ts')).toContain(
            '.filter(tool => isReachable(tool, tiers))',
        )
        expect(codeMode).toContain('isReachable(')
    })

    it('every lookup tool in the table exists, is registered, and sits in the read group', () => {
        const inCode = toolsInCode()
        for (const { name } of COUPON_MCP_TOOLS) {
            const tool = inCode.find(t => t.id === name)
            expect(tool, name).toBeTruthy()
            expect(tool?.tier, name).toBe('read')
            expect(tool?.confirms, name).toBe(false)
        }
        // Registered: the id's camelCase export appears in the registry list.
        for (const { name } of COUPON_MCP_TOOLS) {
            const camel = name.replace(/_(\w)/g, (_m, c: string) =>
                c.toUpperCase(),
            )
            expect(registry, name).toContain(`registerTool(${camel})`)
        }
    })

    it('search_coupons: text, keyword, page and limit caps and the default limit', () => {
        const block = toolBlock(couponTools, 'search_coupons')
        expect(
            number(block, /query: z \.string\(\) \.trim\(\) \.max\((\d+)\)/),
        ).toBe(N.queryCharacters)
        expect(
            number(
                block,
                /keywords: z \.array\(z\.string\(\)\.trim\(\)\.min\(1\)\.max\((\d+)\)\)/,
            ),
        ).toBe(N.keywordCharacters)
        expect(
            number(
                block,
                /\.max\((\d+)\) \.optional\(\) \.describe\( 'Words to look for/,
            ),
        ).toBe(N.maxKeywords)
        expect(
            number(
                block,
                /page: z\.number\(\)\.int\(\)\.min\(1\)\.max\((\d+)\)/,
            ),
        ).toBe(N.maxPage)
        expect(
            number(
                block,
                /limit: z\.number\(\)\.int\(\)\.min\(1\)\.max\((\d+)\)/,
            ),
        ).toBe(N.maxLimit)
        expect(number(block, /limit: args\.limit \?\? (\d+)/)).toBe(
            N.defaultLimit,
        )
        expect(block).toContain('Returns codes ranked best first')
        // Input outside the zod bounds above is refused, not cut short.
        expect(flat('src/lib/mcp/guard.ts')).toContain(
            "code: 'VALIDATION_ERROR'",
        )
    })

    it('get_store_deals: limit caps, the facts and the noCodes answer', () => {
        const block = toolBlock(couponTools, 'get_store_deals')
        expect(
            number(
                block,
                /limit: z\.number\(\)\.int\(\)\.min\(1\)\.max\((\d+)\)/,
            ),
        ).toBe(N.maxLimit)
        expect(number(block, /args\.limit \?\? (\d+)/)).toBe(N.defaultLimit)
        for (const field of [
            'percentOffCodes',
            'bestPercentOff',
            'fixedAmountCodes',
            'lastUpdated',
            'noCodes',
            'storePage',
        ]) {
            expect(block, field).toContain(field)
        }
        expect(block).toContain(
            "ranked exactly as the store's Caramel page ranks them",
        )
    })

    it('search_stores: shortest text, limit caps and the two lists', () => {
        const block = toolBlock(couponTools, 'search_stores')
        expect(
            number(
                block,
                /query: z\.string\(\)\.trim\(\)\.min\((\d+)\)\.max\(\d+\)/,
            ),
        ).toBe(N.storesQueryMinimum)
        expect(
            number(
                block,
                /limit: z\.number\(\)\.int\(\)\.min\(1\)\.max\((\d+)\)/,
            ),
        ).toBe(N.maxLimit)
        expect(number(block, /limit: args\.limit \?\? (\d+)/)).toBe(
            N.storesDefaultLimit,
        )
        expect(block).toContain('storesWithCoupons')
        expect(block).toContain('storesWithCheckoutAutoApply')
    })

    it('get_coupon takes digits only', () => {
        expect(couponTools).toMatch(/\.regex\(\s*\/\^\\d\{1,18\}\$\//)
    })

    it('the tools that change things are in the write group; only delete_my_data, delete_account and disconnect confirm', () => {
        const inCode = toolsInCode()
        const write = [
            'submit_coupon',
            'report_coupon',
            'request_store',
            'request_coupon_source',
            'add_favorite_store',
            'remove_favorite_store',
            'update_profile',
            'update_settings',
        ]
        for (const id of write) {
            expect(inCode.find(t => t.id === id)?.tier, id).toBe('write')
        }
        expect(
            inCode
                .filter(t => t.confirms)
                .map(t => t.id)
                .sort(),
        ).toEqual(['delete_account', 'delete_my_data', 'disconnect'])
        expect(allTools).toContain(
            'It is listed as unverified until shoppers confirm it works',
        )
        expect(allTools).toContain("'daily-limit'")
    })

    it('the confirm token lives 10 minutes, works once and cannot be spent in the program that got it', () => {
        expect(
            number(confirmToken, /CONFIRM_TOKEN_TTL_MS = (\d+) \* 60_000/),
        ).toBe(N.confirmMinutes)
        expect(confirmToken).toContain('prisma.mcpConfirmNonce.create(')
        expect(confirmToken).toContain(
            "error as { code?: unknown }).code === 'P2002'",
        )
        expect(flat('src/lib/mcp/guard.ts')).toContain(
            'issued earlier in this same execute_typescript program',
        )
    })

    it('Code Mode: search_tools and execute_typescript, 30 seconds, 1.5 seconds of CPU, 64 MB', () => {
        expect(codeMode).toContain('search_tools')
        expect(codeMode).toContain('execute_typescript')
        expect(number(codeMode, /CODE_MODE_TIMEOUT_MS = (\d+)_000/)).toBe(
            N.programSeconds,
        )
        expect(
            number(cpuBudget, /DEFAULT_CODE_MODE_CPU_BUDGET_MS = (\d+)_(\d+)/) +
                number(
                    cpuBudget,
                    /DEFAULT_CODE_MODE_CPU_BUDGET_MS = \d+_(\d+)/,
                ) /
                    1000,
        ).toBe(N.cpuSeconds)
        expect(number(codeMode, /memoryLimitMb: (\d+)/)).toBe(
            N.sandboxMegabytes,
        )
        expect(codeMode).toContain('CPU_BUDGET_EXCEEDED')
    })

    it('the sample program calls the tool as external_<id> with arguments the tool takes', () => {
        const program =
            COUPON_MCP_SECTIONS.find(s => s.id === 'look-up-codes')?.code ?? ''
        expect(program).toContain(
            'external_get_store_deals({ store: "nike.com", limit: 5 })',
        )
        expect(codeMode).toContain('external_${stub.externalName}')
        const block = toolBlock(couponTools, 'get_store_deals')
        expect(block).toContain('store: storeOrNameArg')
        expect(block).toContain('limit: z.number()')
        // The program reads `code` and `trust` off each coupon.
        expect(flat('src/lib/couponsDb.ts')).toMatch(/\bcode: z\./)
        expect(flat('src/lib/mcp/couponTrust.ts')).toContain(
            'trust: couponTrust(coupon)',
        )
    })

    it('the grant is re-checked on each request, and the token lifetimes are the configured ones', () => {
        // The consent row and the disconnect watermark are both read in the
        // function every request goes through, and a token issued at or before
        // the watermark is refused.
        expect(principal).toContain('prisma.oauthConsent.findMany(')
        expect(principal).toContain('prisma.mcpGrantRevocation.findUnique(')
        expect(principal).toContain(
            'input.issuedAt.getTime() <= revokedAt.getTime()',
        )
        expect(mcpRoute).toContain('await resolveMcpPrincipal(req.headers)')
        expect(COUPON_MCP_TOKEN_DAYS.access).toBe(
            ACCESS_TOKEN_TTL_SECONDS / 86_400,
        )
        expect(COUPON_MCP_TOKEN_DAYS.refresh).toBe(
            REFRESH_TOKEN_TTL_SECONDS / 86_400,
        )
        expect(COUPON_MCP_TOKEN_DAYS).toEqual({ access: 30, refresh: 365 })
    })
})

describe('/coupon-mcp-server trust labels are the real ones', () => {
    const now = Date.parse('2026-12-29T12:00:00Z')
    const hoursAgo = (hours: number) =>
        new Date(now - hours * 3_600_000).toISOString()
    const base = {
        lastFailedAt: null,
        failWeight: 0,
        lastWorkedAt: null,
    }
    const text =
        COUPON_MCP_SECTIONS.find(s => s.id === 'trust')?.paragraphs.join(' ') ??
        ''

    it('Verified: checked by Caramel, or worked inside the window the page states', () => {
        expect(WORKED_VERIFIED_WINDOW_HOURS).toBe(24)
        const checked = couponTrust({ ...base, status: 'valid' }, now)
        expect(checked.label).toBe('Verified')
        expect(checked.meaning).toBe('Caramel checked that the store takes it.')
        const worked = couponTrust(
            { ...base, status: 'pending', lastWorkedAt: hoursAgo(23) },
            now,
        )
        expect(worked.label).toBe('Verified')
        expect(worked.meaning).toBe(
            'A shopper used it successfully in the last 24 hours.',
        )
        // Outside the window the same code is back to Unverified.
        expect(
            couponTrust(
                { ...base, status: 'pending', lastWorkedAt: hoursAgo(26) },
                now,
            ).label,
        ).toBe('Unverified')
        expect(text).toContain('Caramel checked that the store takes the code')
        expect(text).toContain('in the last 24 hours')
    })

    it('Unverified and Reported not working', () => {
        const unverified = couponTrust({ ...base, status: 'pending' }, now)
        expect(unverified.label).toBe('Unverified')
        expect(unverified.meaning).toContain('Not proven either way')
        expect(unverified.meaning).toContain(
            'It may work, and it has not been shown to fail.',
        )
        const failing = couponTrust(
            {
                ...base,
                status: 'valid',
                failWeight: 99,
                lastFailedAt: hoursAgo(2),
            },
            now,
        )
        expect(failing.label).toBe('Reported not working')
        expect(failing.meaning).toContain('recently reported')
        expect(text).toContain(
            'main labels are Verified, Unverified and Reported not working',
        )
        expect(text).toContain('it may work and it has not been shown to fail')
    })

    it('the limited-code labels are statuses the code defines, and they read as limited', () => {
        for (const status of [
            'product_restriction',
            'category_restricted',
            'seller_specific',
        ] as const) {
            const label = STATUS_META[status].label
            expect(text, label).toContain(label)
            expect(STATUS_META[status].tier).toBe('amber')
            const trust = couponTrust({ ...base, status }, now)
            expect(trust.label).toBe(label)
            expect(trust.meaning).toContain('limits what it applies to')
        }
        expect(text).toContain('may not work for all carts')
    })

    it('the three tools the page names carry trust; the recently-worked list does not', () => {
        for (const id of ['search_coupons', 'get_store_deals', 'get_coupon']) {
            expect(toolBlock(couponTools, id), id).toContain('withTrust')
        }
        expect(
            toolBlock(couponTools, 'list_recently_worked_coupons'),
        ).not.toContain('withTrust')
        expect(text).toContain('search_coupons, get_store_deals and get_coupon')
    })

    it('the instructions the page cites are in the server', () => {
        const server = flat('src/lib/mcp/server.ts')
        expect(server).toContain('tell the user its label')
        expect(server).toContain(
            'never call an unverified code working or broken',
        )
    })
})

describe('/coupon-mcp-server page', () => {
    it('has one h1, a self-canonical and an answer-first summary', () => {
        const { container } = mount()
        expect(container.querySelectorAll('h1')).toHaveLength(1)
        expect(container.querySelector('h1')?.textContent).toBe(
            COUPON_MCP_BODY.heading,
        )
        expect(screen.getByText(COUPON_MCP_BODY.summary)).toBeTruthy()
        expect(COUPON_MCP_BODY.summary).toContain(MCP_RESOURCE)
        expect(metadata.alternates?.canonical).toBe(
            `https://grabcaramel.com${COUPON_MCP_PATH}`,
        )
    })

    it('has a title of at most 60 characters and a description of 140 to 158', () => {
        const title = String(metadata.title)
        const description = String(metadata.description)
        expect(title.length).toBeLessThanOrEqual(60)
        expect(description.length).toBeGreaterThanOrEqual(140)
        expect(description.length).toBeLessThanOrEqual(158)
        expect(description).toContain('needs a Caramel account')
    })

    it('every section can be reached from the list at the top and every command is shown', () => {
        const { container } = mount()
        const jumps = Array.from(
            container.querySelectorAll('nav a[href^="#"]'),
        ).map(link => link.getAttribute('href'))
        expect(jumps).toEqual(COUPON_MCP_SECTIONS.map(s => `#${s.id}`))
        for (const section of COUPON_MCP_SECTIONS) {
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
            COUPON_MCP_GROUPS.length + COUPON_MCP_TOOLS.length,
        )
    })

    it('has FAQPage JSON-LD that is exactly the visible FAQ', () => {
        const { container } = mount()
        const scripts = Array.from(
            container.querySelectorAll('script[type="application/ld+json"]'),
        ).map(script => JSON.parse(script.textContent || '') as unknown)
        expect(scripts).toContainEqual(faqPageJsonLd(COUPON_MCP_FAQ))
        for (const item of COUPON_MCP_FAQ) {
            expect(screen.getByText(item.answer)).toBeTruthy()
            expect(screen.getByText(item.question)).toBeTruthy()
        }
    })

    it('makes no promise the code does not keep: no plan, price, trial, guarantee or absolute wording', () => {
        // The permission-group rows are the consent screen's own words,
        // imported and pinned above; the page's own sentences are checked here.
        const withoutGroups = (text: string) =>
            COUPON_MCP_GROUPS.reduce(
                (rest, row) => rest.split(row.meaning).join(''),
                text,
            )
        const words = JSON.stringify([
            COUPON_MCP_BODY,
            COUPON_MCP_SECTIONS,
            COUPON_MCP_TOOLS,
            COUPON_MCP_FAQ,
            metadata.title,
            metadata.description,
        ])
        const banned =
            /\b(guarantee[sd]?|certified|compliant|trial|premium|upgrade|paid|price|pricing|plans?|unlimited|always|never|every|instantly|will|free|secure|private|safe)\b/i
        expect(words).not.toMatch(banned)
        expect(withoutGroups(mount().container.textContent ?? '')).not.toMatch(
            banned,
        )
    })

    it('headline copy has no tool or group counts, no internal wording, no Verified, no client names in the title', async () => {
        const headline = JSON.stringify([
            metadata.title,
            metadata.description,
            COUPON_MCP_BODY.summary,
            COUPON_MCP_FAQ,
            COUPON_MCP_SECTIONS,
            COUPON_MCP_BODY.checkedNote,
        ])
        expect(headline).not.toMatch(
            /\b(one|two|three|four|five|six|seven|eight|nine|ten|\d+) (tools?|permission groups?|groups?)\b|\bthe code (of|behind|says|does)\b|\btheir code\b|\btests?\b|\bfile\b/i,
        )
        // "Verified" is a product label: only the label list may use it.
        const outsideLabels = JSON.stringify([
            metadata.title,
            metadata.description,
            COUPON_MCP_BODY.summary,
            COUPON_MCP_FAQ,
            COUPON_MCP_SECTIONS.filter(s => s.id !== 'trust'),
        ])
        expect(outsideLabels).not.toMatch(/\bverified\b/i)
        expect(
            String(metadata.title) + String(metadata.description),
        ).not.toMatch(/claude|chatgpt/i)
        expect(String(metadata.description).length).toBeLessThanOrEqual(160)
        expect(await getLlms().text()).not.toMatch(
            /Coupon MCP server\]\([^)]*\): [^\n]*(Claude|ChatGPT)/,
        )
    })

    it('does not name infrastructure vendors or internal paths', () => {
        const words = JSON.stringify([
            COUPON_MCP_BODY,
            COUPON_MCP_SECTIONS,
            COUPON_MCP_FAQ,
        ])
        expect(words).not.toMatch(
            /dokploy|better-auth|mastra|quickjs|postgres|prisma|sentry|posthog|src\/|\.ts\b/i,
        )
    })
})

describe('/coupon-mcp-server in the site surfaces', () => {
    it('has a Markdown twin that carries the sections, tables and answers', async () => {
        expect(MARKDOWN_TWIN_PATHS).toContain(COUPON_MCP_PATH)
        const res = await getMarkdownTwin(
            new Request(`https://grabcaramel.com${COUPON_MCP_PATH}.md`),
            { params: Promise.resolve({ path: ['coupon-mcp-server'] }) },
        )
        expect(res.status).toBe(200)
        const twin = await res.text()
        for (const section of COUPON_MCP_SECTIONS) {
            expect(twin).toContain(`## ${markdownText(section.heading)}`)
            if (section.code) expect(twin).toContain(section.code)
        }
        for (const { question } of COUPON_MCP_FAQ) {
            expect(twin).toContain(`### ${markdownText(question)}`)
        }
        for (const { name } of [...COUPON_MCP_GROUPS, ...COUPON_MCP_TOOLS]) {
            expect(twin).toContain(markdownCode(name))
        }
        expect(twin).not.toMatch(/\bfree\b/i)
    })

    it('llms.txt lists the page and llms-full.txt carries its summary, answers and tables', async () => {
        expect(await getLlms().text()).toContain(`${COUPON_MCP_PATH})`)
        const full = await getLlmsFull().text()
        expect(full).toContain(COUPON_MCP_BODY.summary)
        for (const section of COUPON_MCP_SECTIONS) {
            for (const paragraph of section.paragraphs) {
                expect(full).toContain(paragraph)
            }
        }
        for (const { answer } of COUPON_MCP_FAQ) expect(full).toContain(answer)
        for (const { name, meaning } of [
            ...COUPON_MCP_GROUPS,
            ...COUPON_MCP_TOOLS,
        ]) {
            expect(full).toContain(`- ${name}: ${meaning}`)
        }
    })

    it('is linked from the docs hub, the agent setup page and the apps page', () => {
        const hubHrefs = DOCS_SECTIONS.flatMap(section =>
            (section.links ?? []).map(link => link.href),
        )
        expect(hubHrefs).toContain(COUPON_MCP_PATH)
        const anchorTo = (container: HTMLElement) =>
            Array.from(container.querySelectorAll('a')).find(
                a => a.getAttribute('href') === COUPON_MCP_PATH,
            )
        const setup = render(
            <SurfaceProvider>
                <AgentSetupPage />
            </SurfaceProvider>,
        )
        expect(anchorTo(setup.container)?.textContent).toBe(
            'coupon MCP server guide',
        )
        setup.unmount()
        const apps = render(
            <SurfaceProvider>
                <AppsPageClient />
            </SurfaceProvider>,
        )
        expect(anchorTo(apps.container)?.textContent).toBe('What the AI can do')
    })
})
