import {
    scrubReplayRecordingEvent,
    scrubSentryBreadcrumb,
    scrubSentryEvent,
    scrubSentrySpan,
} from '@/lib/reportHooks'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// Invented values only, in the forms the fleet's shared filter is tested with.
const T = 'MOCKtoken4f7Qz81LmXw2BvN6',
    S = String.raw,
    U = '0b6c1d5e-6a53-4e0c-9f0b-0d7f4c2a9e11',
    J = 'eyJMOCK4f7Qz81.MOCK4f7Qz81LmXw2.MOCK4f7Qz81LmXw2'
const TEXTS: [string, string][] = [
    ...[
        `https://a.test/reset?token=${T}&x=1`,
        `https://a.test/oauth#access_token=${T}`,
        `could not open /x?code=${T} twice`,
        `/login?next=%2Finvite%2F${T}`,
        `GET /api/auth/reset-password/${T}`,
        `/Reset-Password/${T}/done`,
        `/open/%2Finvite%2F${T}`,
        `/s/${T}`,
        `login?next=%2Freset%3Fa%3D1%26token%3D${T}%26b%3D2`,
        `login?next=%252Freset%253Ftoken%253D${T}`,
        `login?next=%252Finvite%252F${T}`,
        `/lectures/shared/${T}`,
        `/preferences/confirm/${T}`,
        'failed for Bearer MOCK4f7Qz81LmXw2',
        'connect postgres://app:MOCK4f7Qz81LmXw2@db.test/app',
        'newPassword=MOCK4f7Qz81LmXw2&a=1',
        '{"email":"a@b.test","newPassword":"MOCK4f7Qz81LmXw2"}',
        S`{\"apiKey\":\"MOCK4f7Qz81LmXw2\"}`,
        'callback?code=MOCK4f7Qz81LmXw2',
        'jwt eyJMOCK4f7Qz81LmXw2.MOCK4f7Qz81LmXw2.MOCK4f7Qz81LmXw2',
        'key sk-MOCK4f7Qz81LmXw2abcdef',
        'cookie: sid=MOCK4f7Qz81; theme=dark',
        'set-cookie: sid=MOCK4f7Qz81; Path=/',
        'x-api-key: MOCK4f7Qz81',
        'x-own-token: MOCK4f7Qz81\nnext line',
        'authorization: MOCK4f7Qz81',
        '{"cookie":"sid=MOCK4f7Qz81"}',
        '{"authorization":"MOCK4f7Qz81"}',
        "{ token: 'MOCK4f7Qz81', id: 7 }",
        S`{"password":"ab\"MOCK4f7Qz81","id":7}`,
        S`{\"password\":\"ab\\\"MOCK4f7Qz81\",\"id\":7}`,
        '{"password":"cut off MOCK4f7Qz81',
        'code=MOCK4f7Qz81&state=MOCK4f7Qz81',
        ...['', 'x-', 'token_', '/a/', 'v1.'].map(b => `got ${b}${J} back`),
        ...[
            'https://hooks.slack.com/services/TMOCK/BMOCK/MOCKhook',
            'https://hooks.slack.com/workflows/TMOCK/MOCKhook',
            'https://hooks.slack.com/triggers/TMOCK/1/MOCKhook',
            'https%3A%2F%2Fhooks.slack.com%2Fservices%2FTMOCK%2FBMOCK%2FMOCKhook',
            'https://discord.com/api/webhooks/123/MOCKhook',
            'https://discordapp.com/api/v10/webhooks/123/MOCKhook',
            'https://mock.webhook.office.com/webhookb2/MOCKhook@1/IncomingWebhook/2/3',
            'https://hooks.zapier.com/hooks/catch/1/MOCKhook/',
            'https://hook.eu1.make.com/MOCKhook',
            'https://api.telegram.org/bot1:MOCKhook/sendMessage',
            'https://prod-1.westus.logic.azure.com:443/workflows/MOCKhook/triggers',
            'https://calendar.google.com/calendar/ical/MOCK%40a.test/private-0a1bMOCKhook/basic.ics',
            'https://outlook.live.com/owa/calendar/MOCK-1/MOCKhook/cid-1/calendar.ics',
            'https://outlook.office365.com/owa/calendar/MOCK@a.test/MOCKhook/calendar.ics',
        ].map(a => `POST ${a} answered 404`),
    ].map(t => [t, 'MOCK'] as [string, string]),
    [`/status/shop/update-subscription/${U}`, U],
    ['/go/a1b2c3', 'a1b2c3'],
    ['/unknown/9f86d081884c7d659a2feaa0c55ad015', '9f86d081'],
    ['{"code":"493817"}', '493817'],
    ['{"totpCode":493817}', '493817'],
    ...[
        'V1StGXR8_Z5jdHi6B-myT',
        'k3JmQ9xLw2RtYp7BvNc4',
        'Uakgb_J5m9g-0JDMbcJqL',
    ].map(c => [`/p/${c}`, c] as [string, string]),
]
const page = `https://a.test/reset-password?token=${T}`
const FIELDS: [string, object][] = [
    ['message', { message: page }],
    ['transaction /invite', { transaction: `GET /invite/${T}` }],
    ['tag', { tags: { page } }],
    ['tag credential', { tags: { credential: T } }],
    ['extra page', { extra: { deep: [{ page }] } }],
    ['extra apiKey', { extra: { deep: [{ apiKey: T }] } }],
    [
        'url.query',
        { contexts: { trace: { data: { 'url.query': `token=${T}` } } } },
    ],
    [
        'header.cookie',
        {
            contexts: {
                trace: { data: { 'http.request.header.cookie': [T] } },
            },
        },
    ],
    [
        'header.x_own',
        { contexts: { trace: { data: { 'http.request.header.x_own': T } } } },
    ],
    ['new field', { contexts: { newField: { page } } }],
    [
        'nextjs path',
        {
            contexts: {
                nextjs: { request_path: `/reset-password?token=${T}` },
            },
        },
    ],
    [
        'crumb url',
        { breadcrumbs: [{ category: 'fetch', data: { url: page } }] },
    ],
    ['crumb body', { breadcrumbs: [{ category: 'fetch', data: { body: T } }] }],
    ['span text', { spans: [{ description: `GET ${page}`, data: {} }] }],
    [
        'span body',
        {
            spans: [
                { description: 'x', data: { 'http.request.body.data': T } },
            ],
        },
    ],
    ['exception', { exception: { values: [{ type: 'E', value: page }] } }],
    [
        'frame file',
        {
            exception: {
                values: [
                    {
                        type: 'E',
                        value: 'x',
                        stacktrace: { frames: [{ filename: page }] },
                    },
                ],
            },
        },
    ],
    [
        'frame vars',
        {
            exception: {
                values: [
                    {
                        type: 'E',
                        value: 'x',
                        stacktrace: {
                            frames: [{ filename: 'a', vars: { a: T } }],
                        },
                    },
                ],
            },
        },
    ],
    ['request url', { request: { url: page } }],
    ['request body', { request: { method: 'POST', url: '/x', data: T } }],
    ['request cookies', { request: { url: '/x', cookies: { a: T } } }],
    ['request query', { request: { url: '/x', query_string: `token=${T}` } }],
    ['H Cookie', { request: { url: '/x', headers: { Cookie: T } } }],
    [
        'H Authorization',
        { request: { url: '/x', headers: { Authorization: T } } },
    ],
    ['H X-Own', { request: { url: '/x', headers: { 'X-Own': T } } }],
    ['H Referer', { request: { url: '/x', headers: { Referer: page } } }],
]

const event = (value: object) =>
    scrubSentryEvent(value as Parameters<typeof scrubSentryEvent>[0])

function expectGone(out: unknown, secret: string, what: string) {
    expect(out, `${what}: the report itself must still be sent`).toBeTruthy()
    expect(JSON.stringify(out), what).not.toContain(secret)
}

describe('an error report leaves without any invented secret', () => {
    it('in an error text, a breadcrumb, a span and a recording step', () => {
        for (const [text, secret] of TEXTS) {
            expectGone(
                event({
                    exception: { values: [{ type: 'Error', value: text }] },
                }),
                secret,
                text,
            )
            expectGone(
                scrubSentryBreadcrumb({ category: 'fetch', message: text }),
                secret,
                text,
            )
            expectGone(
                scrubSentrySpan({ description: text, data: { note: text } }),
                secret,
                text,
            )
            expectGone(
                scrubReplayRecordingEvent({
                    type: 5,
                    timestamp: 1,
                    data: {
                        tag: 'performanceSpan',
                        payload: { op: 'x', description: text },
                    },
                } as unknown as Parameters<
                    typeof scrubReplayRecordingEvent
                >[0]),
                secret,
                text,
            )
        }
    })

    it('in any field of the event', () => {
        for (const [field, value] of FIELDS)
            expectGone(event(value), 'MOCK', field)
    })

    it('and keeps what we need to find the fault', () => {
        const out = event({
            message: 'Unexpected token: }',
            tags: { route: '/api/coupons', surface: 'auth' },
            user: { id: 'user_1' },
            exception: {
                values: [
                    {
                        type: 'TypeError',
                        value: 'x is undefined',
                        stacktrace: {
                            frames: [{ filename: 'app/route.ts', lineno: 12 }],
                        },
                    },
                ],
            },
            request: {
                method: 'GET',
                url: 'https://grabcaramel.com/api/coupons?site=x.com',
            },
        })
        expect(out).toMatchObject({
            message: 'Unexpected token: }',
            tags: { route: '/api/coupons', surface: 'auth' },
            user: { id: 'user_1' },
            exception: {
                values: [
                    {
                        type: 'TypeError',
                        value: 'x is undefined',
                        stacktrace: {
                            frames: [{ filename: 'app/route.ts', lineno: 12 }],
                        },
                    },
                ],
            },
            request: {
                method: 'GET',
                url: 'https://grabcaramel.com/api/coupons',
            },
        })
    })

    it('from both inits, and no filter a browser loads holds a lookbehind', () => {
        const read = (file: string) =>
            readFileSync(path.join(__dirname, '../..', file), 'utf8')
        for (const file of [
            'sentry.common.config.ts',
            'src/instrumentation-client.ts',
        ]) {
            // The first half alone (sentryPiiScrub) does not know the shared forms.
            expect(read(file)).toMatch(
                /scrubSentryEvent[^;]*?\} from '[^']*reportHooks'/,
            )
            expect(read(file)).not.toMatch(
                /scrubSentry\w+,?\s*\} from '[^']*sentryPiiScrub'/,
            )
        }
        // Safari before 16.4 cannot parse one and drops the whole script.
        for (const file of [
            'sentryPiiScrub',
            'reportFilter',
            'reportHooks',
            'analytics/clickEventPrivacy',
        ]) {
            expect(read(`src/lib/${file}.ts`), file).not.toMatch(/\(\?<[=!]/)
        }
    })
})
