import { hashOauthToken } from '@/lib/auth/oauthRefreshGuard'
import type { BetterAuthPlugin } from 'better-auth'
import { createAuthMiddleware } from 'better-auth/api'

/**
 * Which address a token is made for when the app named none.
 *
 * WHY. `resource` (RFC 8707) is optional and an AI app may leave it out of the authorize and the
 * token request. `@better-auth/oauth-provider` then issues a token made for no address, with 200 and
 * no error, and Caramel accepts only a signed token made for one of its own: the person was told
 * "connected" and every request after that answered 401 (found by reading, 2026-12-26).
 *
 * THE RULE. When NEITHER request named an address, the token is made for our MCP endpoint, and the
 * refresh token keeps it.
 *
 * WHY HERE AND NOT AT AUTHORIZE. The token step may only repeat what authorize recorded. An address
 * filled in there would turn away an app that names another of our addresses only at this step,
 * would ask a person again who already said yes, and would end a silent sign-in (`prompt=none`).
 * Here the one request that changes is the one whose token nobody accepts today.
 *
 * LEFT AS SENT: a request that carries the field on either step (a wrong address is still refused
 * with `invalid_target`, an empty one as a malformed request); an unknown code, which the provider
 * refuses; and a refresh. A connection approved before this rule keeps a refresh token made for no
 * address: that person connects once more.
 *
 * It answers with `resource` alone, because Better Auth lays the answers of all before-hooks over
 * the original request.
 */
const TOKEN_PATH = '/oauth2/token'

type Fields = Record<string, unknown>

function fieldsOf(value: unknown): Fields {
    return typeof value === 'object' && value !== null ? (value as Fields) : {}
}

function namesAnAddress(value: unknown): boolean {
    return [value]
        .flat()
        .some(address => typeof address === 'string' && address !== '')
}

export function aTokenForNoAddressIsMadeForOurOwn(options: {
    /** The MCP endpoint, the one address we have. */
    addresses: () => readonly string[]
}) {
    return {
        id: 'caramel-a-token-for-no-address-is-made-for-our-own',
        hooks: {
            before: [
                {
                    matcher: context => context.path === TOKEN_PATH,
                    handler: createAuthMiddleware(async context => {
                        const {
                            grant_type: grant,
                            code,
                            resource,
                        } = fieldsOf(context.body)
                        if (
                            typeof grant !== 'string' ||
                            grant.trim() !== 'authorization_code'
                        )
                            return undefined
                        if (
                            typeof code !== 'string' ||
                            code === '' ||
                            resource !== undefined
                        )
                            return undefined
                        // What the provider recorded at authorize, under the form it stores a code in. It is only
                        // read here; the provider spends it next.
                        const stored =
                            await context.context.internalAdapter.findVerificationValue(
                                hashOauthToken(code),
                            )
                        if (!stored) return undefined
                        const asked = fieldsOf(JSON.parse(stored.value))
                        const query = fieldsOf(asked['query'])
                        if (
                            namesAnAddress(asked['resource']) ||
                            namesAnAddress(query['resource'])
                        )
                            return undefined
                        return {
                            context: {
                                body: { resource: [...options.addresses()] },
                            },
                        }
                    }),
                },
            ],
        },
    } satisfies BetterAuthPlugin
}
