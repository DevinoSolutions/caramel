/**
 * `resource` (RFC 8707) is optional, and an AI app may leave it out of the authorize and the token
 * request. It was told "connected" and then refused on every request, because its token was made for no
 * address. Now its token is made for our own address (src/lib/auth/tokenDefaultResource.ts).
 *
 * Every case runs the real provider on Better Auth's memory adapter, through the consent step. What an
 * app could do before is asserted against the provider ALONE as well as against the repaired server,
 * so nobody who connects today is turned away.
 */
import { aTokenForNoAddressIsMadeForOurOwn } from '@/lib/auth/tokenDefaultResource'
import { oauthProvider } from '@better-auth/oauth-provider'
import { betterAuth, type BetterAuthPlugin } from 'better-auth'
import { memoryAdapter } from 'better-auth/adapters/memory'
import { jwt } from 'better-auth/plugins'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const BASE_URL = 'http://localhost:3000'
const AUTH = `${BASE_URL}/api/auth`
const ADDRESSES = [`${BASE_URL}/api/mcp`]
const FOREIGN = 'https://foreign-app.example.com/api/mcp'
const REDIRECT = 'https://agent.example.com/oauth/callback'
const SCOPES = ['openid', 'offline_access']

type Database = Record<string, Record<string, unknown>[]>

function serverWith(extra: BetterAuthPlugin[], db: Database = {}) {
    const plugins = [
        jwt({ disableSettingJwtHeader: true }),
        oauthProvider({
            scopes: SCOPES,
            resources: ADDRESSES.map(identifier => ({
                identifier,
                allowedScopes: SCOPES,
            })),
            enforcePerClientResources: false,
            allowDynamicClientRegistration: true,
            allowUnauthenticatedClientRegistration: true,
            loginPage: '/signin',
            consentPage: '/oauth/consent',
            silenceWarnings: {
                oauthAuthServerConfig: true,
                openidConfig: true,
            },
        }),
        ...extra,
    ]
    for (const model of ['user', 'session', 'account', 'verification'])
        db[model] ??= []
    for (const plugin of plugins) {
        const { schema } = plugin as { schema?: Record<string, unknown> }
        for (const model of Object.keys(schema ?? {})) db[model] ??= []
    }
    return betterAuth({
        baseURL: BASE_URL,
        secret: 'a-made-up-test-secret-of-more-than-32-characters',
        database: memoryAdapter(db),
        rateLimit: { enabled: false },
        emailAndPassword: { enabled: true },
        plugins,
    })
}
type Server = ReturnType<typeof serverWith>

const repair = aTokenForNoAddressIsMadeForOurOwn({ addresses: () => ADDRESSES })
/** The provider as it answered before. */
const before = () => serverWith([])
const after = () => serverWith([repair])

type Asks = { resource?: string; via?: 'GET' | 'POST'; prompt?: string }
type Person = { client: string; cookie: string }
type Asked = Person & {
    error: string | null
    code: string | null
    verifier: string
    sawConsent: boolean
}

function postJson(
    server: Server,
    path: string,
    body: unknown,
    cookie?: string,
) {
    return server.handler(
        new Request(`${AUTH}${path}`, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                accept: 'application/json',
                origin: BASE_URL,
                ...(cookie ? { cookie } : {}),
            },
            body: JSON.stringify(body),
        }),
    )
}

async function landingOf(response: Response): Promise<URL> {
    const { url } = (await response.json()) as { url?: string }
    return new URL(url ?? '/no-answer', BASE_URL)
}

/** An app registers itself and a person signs up. */
async function newcomer(server: Server): Promise<Person> {
    const registered = await postJson(server, '/oauth2/register', {
        client_name: 'An AI app',
        redirect_uris: [REDIRECT],
        token_endpoint_auth_method: 'none',
    })
    const { client_id: client } = (await registered.json()) as {
        client_id: string
    }
    const signedUp = await postJson(server, '/sign-up/email', {
        email: `person-${randomBytes(4).toString('hex')}@example.com`,
        password: 'a-made-up-long-password-123',
        name: 'Person',
    })
    const cookie = signedUp.headers
        .getSetCookie()
        .map(line => line.split(';', 1)[0])
        .join('; ')
    return { client, cookie }
}

/** The app sends the person to authorize; if the consent screen comes up, they allow it. */
async function connect(
    server: Server,
    asks: Asks = {},
    known?: Person,
): Promise<Asked> {
    const { client, cookie } = known ?? (await newcomer(server))
    const verifier = randomBytes(32).toString('base64url')
    const fields = new URLSearchParams({
        response_type: 'code',
        client_id: client,
        redirect_uri: REDIRECT,
        scope: SCOPES.join(' '),
        state: 's',
        code_challenge: createHash('sha256')
            .update(verifier)
            .digest('base64url'),
        code_challenge_method: 'S256',
        ...(asks.resource === undefined ? {} : { resource: asks.resource }),
        ...(asks.prompt === undefined ? {} : { prompt: asks.prompt }),
    }).toString()
    const headers = { cookie, accept: 'application/json', origin: BASE_URL }
    let landing = await landingOf(
        await server.handler(
            asks.via === 'POST'
                ? new Request(`${AUTH}/oauth2/authorize`, {
                      method: 'POST',
                      headers: {
                          ...headers,
                          'content-type': 'application/x-www-form-urlencoded',
                      },
                      body: fields,
                  })
                : new Request(`${AUTH}/oauth2/authorize?${fields}`, {
                      headers,
                  }),
        ),
    )
    const sawConsent = landing.pathname === '/oauth/consent'
    if (sawConsent) {
        const allowed = { accept: true, oauth_query: landing.search.slice(1) }
        landing = await landingOf(
            await postJson(server, '/oauth2/consent', allowed, cookie),
        )
    }
    const answer = landing.searchParams
    return {
        error: answer.get('error'),
        code: answer.get('code'),
        client,
        cookie,
        verifier,
        sawConsent,
    }
}

type Tokens = { access_token?: string; refresh_token?: string; error?: string }

async function tokenRequest(
    server: Server,
    form: Record<string, string>,
): Promise<Tokens> {
    const response = await server.handler(
        new Request(`${AUTH}/oauth2/token`, {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams(form).toString(),
        }),
    )
    return (await response.json()) as Tokens
}

function redeem(
    server: Server,
    asked: Asked,
    resource?: string,
): Promise<Tokens> {
    return tokenRequest(server, {
        grant_type: 'authorization_code',
        code: asked.code ?? '',
        redirect_uri: REDIRECT,
        client_id: asked.client,
        code_verifier: asked.verifier,
        ...(resource === undefined ? {} : { resource }),
    })
}

/** The addresses a token was made for, without the provider's own userinfo one; none for an unsigned token. */
function addressesOf(token: string | undefined): string[] {
    const parts = (token ?? '').split('.')
    if (parts.length !== 3) return []
    const { aud } = JSON.parse(
        Buffer.from(parts[1] ?? '', 'base64url').toString('utf8'),
    ) as {
        aud: string | string[]
    }
    return [aud]
        .flat()
        .filter(address => address !== `${AUTH}/oauth2/userinfo`)
        .sort()
}

describe('an app that names no resource at authorize or at the token step', () => {
    it('was given a token made for no address, which is the fault this ends', async () => {
        const server = before()
        const tokens = await redeem(server, await connect(server))
        expect(Boolean(tokens.access_token)).toBe(true)
        expect(addressesOf(tokens.access_token)).toEqual([])
    })

    const shapes: { how: string; asks: Asks }[] = [
        { how: 'left out of a GET', asks: { via: 'GET' } },
        { how: 'left out of a form POST', asks: { via: 'POST' } },
    ]
    for (const { how, asks } of shapes) {
        it(`${how}: its token, and the refreshed one, are made for our own address`, async () => {
            const server = after()
            const asked = await connect(server, asks)
            const tokens = await redeem(server, asked)
            expect(addressesOf(tokens.access_token)).toEqual(
                [...ADDRESSES].sort(),
            )
            const refreshed = await tokenRequest(server, {
                grant_type: 'refresh_token',
                client_id: asked.client,
                refresh_token: tokens.refresh_token ?? '',
            })
            expect(addressesOf(refreshed.access_token)).toEqual(
                [...ADDRESSES].sort(),
            )
        })
    }
})

describe('a person who allowed the app BEFORE the repair', () => {
    for (const prompt of [undefined, 'none']) {
        it(`isn't asked again after it (prompt: ${prompt ?? 'left out'}), and gets a token made for our own address`, async () => {
            // One database: the consent is given on the server without the repair, the next sign-in meets it.
            const db: Database = {}
            const allowed = await connect(serverWith([], db))
            expect(allowed.sawConsent).toBe(true)
            const repaired = serverWith([repair], db)
            const again = await connect(
                repaired,
                prompt ? { prompt } : {},
                allowed,
            )
            expect(again.error).toEqual(null)
            expect(again.sawConsent).toEqual(false)
            const tokens = await redeem(repaired, again)
            expect(addressesOf(tokens.access_token)).toEqual(
                [...ADDRESSES].sort(),
            )
        })
    }
})

describe('an app that names one of our addresses on one step only gets that one, as before', () => {
    for (const [when, serverOf] of [
        ['before', before],
        ['after', after],
    ] as const) {
        for (const address of ADDRESSES) {
            it(`${when}: nothing at authorize, ${address} at the token step`, async () => {
                const server = serverOf()
                const tokens = await redeem(
                    server,
                    await connect(server),
                    address,
                )
                expect(addressesOf(tokens.access_token)).toEqual([address])
            })

            it(`${when}: ${address} at authorize, nothing at the token step`, async () => {
                const server = serverOf()
                const tokens = await redeem(
                    server,
                    await connect(server, { resource: address }),
                )
                expect(addressesOf(tokens.access_token)).toEqual([address])
            })
        }
    }
})

describe('an app that names an address only when it refreshes', () => {
    for (const address of ADDRESSES) {
        it(`is given that one: ${address}`, async () => {
            const server = after()
            const asked = await connect(server)
            const tokens = await redeem(server, asked)
            const refreshed = await tokenRequest(server, {
                grant_type: 'refresh_token',
                client_id: asked.client,
                refresh_token: tokens.refresh_token ?? '',
                resource: address,
            })
            expect(addressesOf(refreshed.access_token)).toEqual([address])
        })
    }
})

describe('an address that is not ours stays refused', () => {
    for (const [when, serverOf] of [
        ['before', before],
        ['after', after],
    ] as const) {
        it(`${when}: an empty field at authorize gets no code`, async () => {
            const { code } = await connect(serverOf(), { resource: '' })
            expect(code).toEqual(null)
        })
    }

    for (const via of ['GET', 'POST'] as const) {
        it(`at authorize, as a ${via}: invalid_target and no code`, async () => {
            const { error, code } = await connect(after(), {
                via,
                resource: FOREIGN,
            })
            expect(error).toEqual('invalid_target')
            expect(code).toEqual(null)
        })
    }

    it('at the token step, after an authorize that named nothing: invalid_target and no token', async () => {
        const server = after()
        const tokens = await redeem(server, await connect(server), FOREIGN)
        expect(tokens.error).toEqual('invalid_target')
        expect(tokens.access_token).toEqual(undefined)
    })
})

describe('the shipped sign-in', () => {
    it('carries the rule', () => {
        const source = readFileSync(
            join(process.cwd(), 'src/lib/auth/auth.ts'),
            'utf8',
        )
        expect(
            /aTokenForNoAddressIsMadeForOurOwn\(\{\s*addresses: \(\) => \[MCP_RESOURCE\]/.test(
                source,
            ),
        ).toBe(true)
    })
})
