import { POST } from '@/app/api/sites/suggest/route'
import { resetAnonymousWriteQuotas } from '@/lib/anonymousWriteQuota'
import {
    STORE_REQUEST_MESSAGES as M,
    STORE_REQUEST_NUMBERS as N,
    STORE_REQUEST_CHECKS,
    STORE_REQUEST_EMAIL_SUBJECT,
    STORE_REQUEST_FAQ,
    STORE_REQUEST_SECTIONS,
} from '@/lib/seo/storeRequestGuide'
import {
    SITE_SUGGESTION_SCRUB_DATA,
    siteSuggestionIdentityWhere,
} from '@/lib/siteSuggestionIdentity'
import {
    SUGGESTION_OPS_MAILS_PER_DAY_BUDGET,
    SUGGESTION_ROWS_PER_DAY_CAP,
    assessSuggestionIntake,
} from '@/lib/siteSuggestionIntake'
import {
    sendStoreSupportedNotice,
    storePageUrl,
    storeSupportedSubject,
} from '@/lib/siteSuggestionNotices'
import {
    normalizeSuggestedDomain,
    notifySupportedRequesters,
} from '@/lib/siteSuggestions'
import { NextRequest } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// /request-a-store states what the request form and its route do: what is
// refused, the limits, what is saved and what the "store is supported" email
// says. This file calls the REAL route, the REAL address reader, the REAL
// intake check, the REAL hourly allowance and the REAL email builder (only the
// database, the session, the mail wire and Sentry are stood in for, as in
// site-suggest-route.test.ts), so a changed limit, refusal or message fails
// here before the page says something the product no longer does. The test
// reads only files inside apps/caramel-app.

const { prismaMock, suggestionRows, intakeState } = vi.hoisted(() => {
    interface SuggestionRow {
        id: string
        domain: string
        rawUrl: string
        userId: string | null
        requesterEmail: string | null
        source: string
        userAgent: string | null
    }
    const rows: SuggestionRow[] = []
    const state = { otherRecentRows: 0 }
    return {
        suggestionRows: rows,
        intakeState: state,
        prismaMock: {
            siteSuggestion: {
                findMany: vi.fn(),
                updateMany: vi.fn(),
                findFirst: vi.fn(
                    async (args: {
                        where: {
                            domain: string
                            requesterEmail: string | null
                            userId?: string | null
                        }
                    }) => {
                        const hit = rows.find(
                            row =>
                                row.domain === args.where.domain &&
                                row.requesterEmail ===
                                    args.where.requesterEmail &&
                                (!('userId' in args.where) ||
                                    row.userId === args.where.userId),
                        )
                        return hit ? { id: hit.id } : null
                    },
                ),
                count: vi.fn(async () => rows.length + state.otherRecentRows),
                create: vi.fn(
                    async (args: {
                        data: Omit<SuggestionRow, 'id'>
                        select: { id: true }
                    }) => {
                        const row = {
                            id: `suggestion-${rows.length + 1}`,
                            ...args.data,
                        }
                        rows.push(row)
                        return { id: row.id }
                    },
                ),
            },
        },
    }
})
vi.mock('@/lib/prisma', () => ({ default: prismaMock }))

const { countCodesMock } = vi.hoisted(() => ({
    countCodesMock: vi.fn(),
}))
vi.mock('@/lib/couponsRepo', () => ({
    countCouponsForStores: countCodesMock,
}))

const { getSessionMock } = vi.hoisted(() => ({
    getSessionMock: vi.fn(
        async (_opts: { headers: Headers }) => null as unknown,
    ),
}))
vi.mock('@/lib/auth/auth', () => ({
    auth: { api: { getSession: getSessionMock } },
}))

const { sendEmailMock } = vi.hoisted(() => ({
    sendEmailMock: vi.fn(async (_payload: Record<string, unknown>) => {}),
}))
vi.mock('@/lib/email', async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    sendEmail: sendEmailMock,
}))

vi.mock('@sentry/nextjs', () => ({
    captureException: vi.fn(() => 'evt_test'),
    captureMessage: vi.fn(() => 'evt_msg'),
    setUser: vi.fn(() => undefined),
}))

vi.mock('@/lib/rateLimit', async importOriginal => {
    const actual = await importOriginal<typeof import('@/lib/rateLimit')>()
    return { ...actual, checkRateLimit: vi.fn(async () => null) }
})

function suggestRequest(body: unknown, headers: Record<string, string> = {}) {
    return new NextRequest('http://localhost/api/sites/suggest', {
        method: 'POST',
        headers: {
            'content-type': 'application/json',
            'user-agent': 'vitest-ua/1.0',
            ...headers,
        },
        body: JSON.stringify(body),
    })
}

function signedInAs(userId: string, email: string | null) {
    getSessionMock.mockImplementation(async () => ({
        session: { id: `session-${userId}` },
        user: { id: userId, email },
    }))
}

/** Whitespace collapsed, so a pattern does not depend on line breaks. */
const flat = (text: string): string => text.replace(/\s+/g, ' ')

beforeEach(() => {
    suggestionRows.length = 0
    resetAnonymousWriteQuotas()
    intakeState.otherRecentRows = 0
    getSessionMock.mockReset()
    getSessionMock.mockResolvedValue(null)
    sendEmailMock.mockReset()
    sendEmailMock.mockResolvedValue(undefined)
})

describe('the address check the page describes', () => {
    it('lowercases, drops a trailing dot and a leading www., keeps other subdomains and drops the path', () => {
        expect(
            normalizeSuggestedDomain('HTTPS://WWW.Example-Store.com./sale?a=1'),
        ).toBe('example-store.com')
        expect(normalizeSuggestedDomain('sell.worldofbooks.com/x')).toBe(
            'sell.worldofbooks.com',
        )
        // https:// is optional.
        expect(normalizeSuggestedDomain('store.com')).toBe('store.com')
    })

    it('refuses a bare public suffix, an unknown ending and a host with other characters', () => {
        expect(normalizeSuggestedDomain('co.uk')).toBeNull()
        expect(normalizeSuggestedDomain('localhost')).toBeNull()
        expect(normalizeSuggestedDomain('store.test')).toBeNull()
        expect(normalizeSuggestedDomain('sto_re.com')).toBeNull()
    })

    it('answers a refused host with the page-quoted message and saves nothing', async () => {
        const res = await POST(suggestRequest({ url: 'co.uk' }))
        expect(res.status).toBe(400)
        expect((await res.json()).error).toBe(M.notAStore)
        expect(suggestionRows).toEqual([])
    })
})

describe('size and characters', () => {
    const base = 'https://store.com/'

    it('accepts an address of the stated maximum and refuses one character more', async () => {
        const ok = base + 'a'.repeat(N.addressMax - base.length)
        expect(ok).toHaveLength(N.addressMax)
        expect((await POST(suggestRequest({ url: ok }))).status).toBe(200)
        const tooLong = base + 'a'.repeat(N.addressMax - base.length + 1)
        expect((await POST(suggestRequest({ url: tooLong }))).status).toBe(422)
        expect(suggestionRows).toHaveLength(1)
    })

    it('accepts an email of the stated maximum and refuses one character more', async () => {
        const tail = '@example.com'
        const ok = 'a'.repeat(N.emailMax - tail.length) + tail
        expect(ok).toHaveLength(N.emailMax)
        expect(
            (await POST(suggestRequest({ url: 'store.com', email: ok })))
                .status,
        ).toBe(200)
        const tooLong = 'a'.repeat(N.emailMax - tail.length + 1) + tail
        expect(
            (await POST(suggestRequest({ url: 'store.com', email: tooLong })))
                .status,
        ).toBe(422)
    })

    it('trims spaces around the address and the email, and refuses a control character inside', async () => {
        const res = await POST(
            suggestRequest({
                url: '  store.com  ',
                email: '  me@example.com  ',
            }),
        )
        expect(res.status).toBe(200)
        expect(suggestionRows[0]).toMatchObject({
            domain: 'store.com',
            rawUrl: 'store.com',
            requesterEmail: 'me@example.com',
        })
        suggestionRows.length = 0
        for (const url of ['store.com/a\nb', 'store.com/a\u0007b']) {
            expect((await POST(suggestRequest({ url }))).status).toBe(422)
        }
        expect(
            (
                await POST(
                    suggestRequest({
                        url: 'store.com',
                        email: 'me@example.com\nx',
                    }),
                )
            ).status,
        ).toBe(422)
        expect(suggestionRows).toEqual([])
    })
})

describe('the limits', () => {
    it('allows the stated number an hour from one address, refuses the next with the page-quoted message, and ignores refused addresses', async () => {
        const ip = { 'cf-connecting-ip': '203.0.113.7' }
        // A refused host does not use up the allowance.
        for (let i = 0; i < N.hourlyAllowance; i += 1) {
            expect(
                (await POST(suggestRequest({ url: 'co.uk' }, ip))).status,
            ).toBe(400)
        }
        for (let i = 1; i <= N.hourlyAllowance; i += 1) {
            const res = await POST(
                suggestRequest({ url: `store-${i}.com` }, ip),
            )
            expect(res.status).toBe(200)
        }
        const blocked = await POST(
            suggestRequest({ url: 'store-next.com' }, ip),
        )
        expect(blocked.status).toBe(429)
        expect((await blocked.json()).error).toBe(M.hourly)
        expect(suggestionRows).toHaveLength(N.hourlyAllowance)
    })

    it('counts the same store again inside the window as one request for the same email, the same account, or two requests with neither', async () => {
        // Same email, different capitals.
        await POST(
            suggestRequest({ url: 'store.com', email: 'Me@Example.com' }),
        )
        const again = await POST(
            suggestRequest({ url: 'www.store.com', email: 'me@example.com' }),
        )
        expect(again.status).toBe(200)
        expect(await again.json()).toEqual({ ok: true, notified: false })
        expect(suggestionRows).toHaveLength(1)
        // A different email is its own request.
        await POST(
            suggestRequest({ url: 'store.com', email: 'you@example.com' }),
        )
        expect(suggestionRows).toHaveLength(2)
        // Neither account nor email: one, however many asked.
        await POST(suggestRequest({ url: 'other.com' }))
        await POST(suggestRequest({ url: 'other.com' }))
        expect(
            suggestionRows.filter(r => r.domain === 'other.com'),
        ).toHaveLength(1)
        // The same account with no email on it.
        signedInAs('user-1', null)
        await POST(suggestRequest({ url: 'third.com' }))
        await POST(suggestRequest({ url: 'third.com' }))
        expect(
            suggestionRows.filter(r => r.domain === 'third.com'),
        ).toHaveLength(1)
    })

    it('looks back the stated number of hours', async () => {
        const now = new Date('2027-01-01T12:00:00Z')
        await assessSuggestionIntake({
            domain: 'store.com',
            userId: null,
            requesterEmail: null,
            now,
        })
        const where = prismaMock.siteSuggestion.findFirst.mock.calls[
            prismaMock.siteSuggestion.findFirst.mock.calls.length - 1
        ]![0].where as unknown as { createdAt: { gte: Date } }
        expect(now.getTime() - where.createdAt.gte.getTime()).toBe(
            N.sameStoreHours * 60 * 60 * 1000,
        )
    })

    it('refuses new requests past the stated daily ceiling with the page-quoted message, and saves nothing', async () => {
        expect(N.dailyCeiling).toBe(SUGGESTION_ROWS_PER_DAY_CAP)
        intakeState.otherRecentRows = SUGGESTION_ROWS_PER_DAY_CAP - 1
        expect((await POST(suggestRequest({ url: 'store.com' }))).status).toBe(
            200,
        )
        intakeState.otherRecentRows = SUGGESTION_ROWS_PER_DAY_CAP
        const res = await POST(suggestRequest({ url: 'another.com' }))
        expect(res.status).toBe(429)
        expect((await res.json()).error).toBe(M.daily)
        expect(suggestionRows).toHaveLength(1)
    })
})

describe('what is saved', () => {
    it('saves the domain, the address as typed, the source, a browser description cut to the stated length, and who asked', async () => {
        const longAgent = 'Agent/' + 'x'.repeat(N.browserChars * 2)
        await POST(
            suggestRequest(
                { url: 'HTTPS://Store.com/A' },
                { 'user-agent': longAgent },
            ),
        )
        expect(suggestionRows[0]).toEqual({
            id: 'suggestion-1',
            domain: 'store.com',
            rawUrl: 'HTTPS://Store.com/A',
            userId: null,
            requesterEmail: null,
            source: 'web',
            userAgent: longAgent.slice(0, N.browserChars),
        })
        expect(suggestionRows[0]!.userAgent).toHaveLength(N.browserChars)
    })

    it('signed out keeps the typed email and no account; signed in uses the account and its email when it has one', async () => {
        await POST(suggestRequest({ url: 'a.com', email: 'Typed@Example.com' }))
        expect(suggestionRows[0]).toMatchObject({
            userId: null,
            requesterEmail: 'typed@example.com',
        })
        signedInAs('user-1', 'Acct@Example.com')
        await POST(suggestRequest({ url: 'b.com', email: 'typed@example.com' }))
        expect(suggestionRows[1]).toMatchObject({
            userId: 'user-1',
            requesterEmail: 'acct@example.com',
        })
        signedInAs('user-2', null)
        await POST(suggestRequest({ url: 'c.com', email: 'typed@example.com' }))
        expect(suggestionRows[2]).toMatchObject({
            userId: 'user-2',
            requesterEmail: 'typed@example.com',
        })
    })
})

describe('the account side', () => {
    it('a request is found by the account or by the account email, and a scrub empties exactly the identifying fields', () => {
        expect(
            siteSuggestionIdentityWhere({ userId: 'u', email: 'Me@X.com' }),
        ).toEqual({ OR: [{ userId: 'u' }, { requesterEmail: 'me@x.com' }] })
        expect(
            siteSuggestionIdentityWhere({ userId: 'u', email: null }),
        ).toEqual({ OR: [{ userId: 'u' }] })
        expect(SITE_SUGGESTION_SCRUB_DATA).toEqual({
            userId: null,
            requesterEmail: null,
            userAgent: null,
            rawUrl: '',
        })
    })
})

describe('the "store is supported" email', () => {
    it('has the subject the page quotes, and the words the page describes', async () => {
        expect(storeSupportedSubject('store.com')).toBe(
            STORE_REQUEST_EMAIL_SUBJECT.replace('<store domain>', 'store.com'),
        )
        await sendStoreSupportedNotice({
            to: 'me@example.com',
            domain: 'store.com',
        })
        const sent = sendEmailMock.mock.calls[0]![0] as {
            subject: string
            text: string
            to: string
        }
        expect(sent.subject).toBe('store.com is now supported in Caramel')
        const text = flat(sent.text)
        expect(text).toContain('You asked us to support store.com.')
        expect(text).toContain(
            'the Caramel extension in your browser, it can try the codes it has for you at checkout. Some may not work.',
        )
        expect(text).toContain(
            `Open store.com on Caramel: ${storePageUrl('store.com')}`,
        )
        expect(text).toContain(
            "Didn't ask for this? Then you can ignore this email.",
        )
    })
})

describe('the page wording that rests on these', () => {
    it('states the numbers the code enforces', () => {
        const copy = flat(
            JSON.stringify([
                STORE_REQUEST_CHECKS,
                STORE_REQUEST_SECTIONS,
                STORE_REQUEST_FAQ,
            ]),
        )
        for (const value of Object.values(N)) {
            expect(copy, String(value)).toContain(String(value))
        }
    })
})

describe('the email conditions and the team notification the page states', () => {
    const waiting = {
        id: 'row-1',
        domain: 'store.com',
        requesterEmail: 'me@example.com',
        status: 'supported',
        notifiedAt: null,
    }

    it('sends the supported email only when the store has at least one code', async () => {
        prismaMock.siteSuggestion.findMany
            .mockResolvedValueOnce([waiting])
            .mockResolvedValueOnce([])
        prismaMock.siteSuggestion.updateMany.mockResolvedValue({ count: 1 })
        countCodesMock.mockResolvedValueOnce(new Map([['store.com', 0]]))
        const none = await notifySupportedRequesters(['row-1'])
        expect(none.results).toEqual([
            { id: 'row-1', outcome: 'not_eligible', reason: 'no_codes_yet' },
        ])
        expect(sendEmailMock).not.toHaveBeenCalled()

        prismaMock.siteSuggestion.findMany
            .mockResolvedValueOnce([waiting])
            .mockResolvedValueOnce([])
        countCodesMock.mockResolvedValueOnce(new Map([['store.com', 1]]))
        const one = await notifySupportedRequesters(['row-1'])
        expect(one.results).toEqual([{ id: 'row-1', outcome: 'sent' }])
        expect(sendEmailMock).toHaveBeenCalledTimes(1)
    })

    it('an account with no email and nothing typed gets no email', async () => {
        signedInAs('user-9', null)
        await POST(suggestRequest({ url: 'noemail.com' }))
        expect(suggestionRows[0]!.requesterEmail).toBeNull()
        prismaMock.siteSuggestion.findMany.mockResolvedValueOnce([
            { ...waiting, requesterEmail: null },
        ])
        const res = await notifySupportedRequesters(['row-1'])
        expect(res.results).toEqual([
            { id: 'row-1', outcome: 'not_eligible', reason: 'no_email' },
        ])
    })

    it('each saved request mails the team with the address, domain and requester, up to the stated budget', async () => {
        expect(N.teamEmailBudget).toBe(SUGGESTION_OPS_MAILS_PER_DAY_BUDGET)
        await POST(suggestRequest({ url: 'https://Store.com/a' }))
        expect(sendEmailMock).toHaveBeenCalledTimes(1)
        const text = String(
            (sendEmailMock.mock.calls[0]![0] as { text: string }).text,
        )
        expect(text).toContain(
            'A user suggested a new site: https://Store.com/a',
        )
        expect(text).toContain('Domain: store.com')
        expect(text).toContain('Requested by: anonymous')
        signedInAs('user-1', 'acct@example.com')
        await POST(suggestRequest({ url: 'two.com' }))
        expect(
            String((sendEmailMock.mock.calls[1]![0] as { text: string }).text),
        ).toContain('Requested by: acct@example.com (user user-1)')
        // Past the budget the request is still saved, without the email.
        sendEmailMock.mockClear()
        intakeState.otherRecentRows = SUGGESTION_OPS_MAILS_PER_DAY_BUDGET
        const before = suggestionRows.length
        expect((await POST(suggestRequest({ url: 'three.com' }))).status).toBe(
            200,
        )
        expect(suggestionRows).toHaveLength(before + 1)
        expect(sendEmailMock).not.toHaveBeenCalled()
    })
})
