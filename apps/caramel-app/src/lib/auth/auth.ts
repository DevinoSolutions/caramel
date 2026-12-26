import ResetPasswordTemplate from '@/emails/ResetPasswordTemplate'
import { recordEmailVerified } from '@/lib/analytics/emailVerified'
import {
    ACCOUNT_LINKING,
    unverifiedAccountTakeBack,
} from '@/lib/auth/accountLinking'
import { createAppleSocialProviderConfig } from '@/lib/auth/appleClientSecret'
import { dynamicRegistrationDefaultsToPublicClient } from '@/lib/auth/dcrPublicClient'
import {
    REFRESH_TOKEN_REUSE_INTERVAL_SECONDS,
    oauthRefreshGuard,
} from '@/lib/auth/oauthRefreshGuard'
import { signupAuthHooks, signupDatabaseHooks } from '@/lib/auth/signupHook'
import { aTokenForNoAddressIsMadeForOurOwn } from '@/lib/auth/tokenDefaultResource'
import { sendVerificationEmail } from '@/lib/auth/verificationEmail'
import { authSecret } from '@/lib/authSecret'
import { CLIENT_IP_HEADERS } from '@/lib/clientIp'
import { sendEmail } from '@/lib/email'
import { env } from '@/lib/env'
import { BASE_URL, clientEnv } from '@/lib/env.client'
import { connectorApprovedAnalytics } from '@/lib/mcp/connectorApproved'
import {
    ACCESS_TOKEN_ISSUED_AT_MS_CLAIM,
    ACCESS_TOKEN_TTL_SECONDS,
    AUTHORIZATION_CODE_TTL_SECONDS,
    MCP_RESOURCE,
    MCP_SCOPES,
    OIDC_SCOPES,
    REFRESH_TOKEN_TTL_SECONDS,
} from '@/lib/mcp/oauthConfig'
import prisma from '@/lib/prisma'
import { oauthProvider } from '@better-auth/oauth-provider'
import { render } from '@react-email/render'
import * as Sentry from '@sentry/nextjs'
import bcrypt from 'bcryptjs'
import { betterAuth } from 'better-auth'
import { prismaAdapter } from 'better-auth/adapters/prisma'
import { nextCookies } from 'better-auth/next-js'
import { bearer, jwt } from 'better-auth/plugins'

const saltRounds = env.BCRYPT_SALT_ROUNDS
const appleIdTrustedOrigins = ['https://appleid.apple.com']
const baseURL = env.BETTER_AUTH_URL || BASE_URL
const trustedOrigins = Array.from(
    new Set(
        [
            clientEnv.NEXT_PUBLIC_BASE_URL || '',
            baseURL,
            ...appleIdTrustedOrigins,
        ].filter(Boolean),
    ),
)

// Detect if baseURL uses HTTPS (required for secure cookies with ngrok/tunnels)
const isHTTPS = baseURL.startsWith('https://')
// SameSite=None requires Secure; browsers silently reject None+insecure cookies.
// In non-HTTPS local dev we fall back to Lax (sufficient for GET-redirect providers
// like Google). Apple requires None, but also requires HTTPS anyway (ngrok/tunnel).
const useSecure = isHTTPS || process.env.NODE_ENV === 'production'

export const auth = betterAuth({
    database: prismaAdapter(prisma, {
        provider: 'postgresql',
    }),
    emailAndPassword: {
        enabled: true,
        requireEmailVerification: true,
        // A reset ends every session of the account: website, extension and
        // phone apps sign in again with the new password. The library leaves
        // them alone unless told. A connected AI assistant is not a session
        // and stays (oauthRefreshGuard.ts). Pinned by
        // tests/integration/password-reset-sessions.itest.ts.
        revokeSessionsOnPasswordReset: true,
        // Until this landed there was NO password recovery at all: no
        // sendResetPassword here, no /forgot-password route, and no client
        // call to forgetPassword — so an email+password user who forgot their
        // password was permanently locked out of their account with no
        // self-serve way back in and no support flow to hand them.
        //
        // The send failure is reported like the verification email's
        // (verificationEmail.ts), and for the same reason: Better Auth
        // swallows what this callback throws, so a broken mailer would
        // otherwise look like a successful request to both the shopper and to
        // us.
        sendResetPassword: async ({ user, url }) => {
            try {
                const html = await render(ResetPasswordTemplate({ url }))
                await sendEmail({
                    to: user.email,
                    subject: 'Reset your Caramel password',
                    html,
                })
            } catch (error) {
                console.error('reset password email send failed:', error)
                Sentry.captureException(error, {
                    tags: { surface: 'auth-reset-password-email' },
                    extra: { userEmail: user.email },
                })
                await Sentry.flush(2000)
                throw error
            }
        },
        password: {
            hash: async (password: string) => bcrypt.hash(password, saltRounds),
            verify: async ({
                hash,
                password,
            }: {
                hash: string
                password: string
            }) => bcrypt.compare(password, hash),
        },
    },
    emailVerification: {
        sendOnSignUp: true,
        autoSignInAfterVerification: true,
        // Every send failure is reported to Sentry; a broken mailer is
        // rethrown, a suppressed recipient is not (verificationEmail.ts).
        sendVerificationEmail,
        // `email_verified`, sent after the response (emailVerified.ts).
        afterEmailVerification: recordEmailVerified,
    },
    socialProviders: {
        google: {
            clientId: env.GOOGLE_CLIENT_ID as string,
            clientSecret: env.GOOGLE_CLIENT_SECRET as string,
            prompt: 'select_account',
        },
        // Apple's client secret is an ES256 JWT we SIGN at runtime (capped at
        // ~6 months; the old static APPLE_CLIENT_SECRET env value expired
        // 2026-09-27 — see src/lib/auth/appleClientSecret.ts).
        //
        // better-auth 1.6.23 resolves the Apple config ONCE (createAuthContext,
        // dist/context/create-context.mjs:97-102) and hands that same object,
        // unspread, to its Apple provider, which reads `options.clientSecret`
        // at every token exchange. So the config exposes `clientSecret` as a
        // getter that re-signs (synchronously) when under 30 days remain: the
        // web path stays fresh for the life of the process, like the extension
        // route that calls getAppleClientSecret() per request. Do not spread
        // or clone this object (a copy would freeze the secret).
        //
        // Apple unset = disabled: the provider is still registered with no
        // credentials and better-auth refuses to start a sign-in
        // (CLIENT_ID_AND_SECRET_REQUIRED) because the empty secret is falsy.
        apple: createAppleSocialProviderConfig({
            // Use production domain for Apple redirect URI (Apple doesn't accept localhost)
            // The callback will be handled on production, then redirect back to localhost
            redirectURI:
                env.APPLE_REDIRECT_URI ||
                'https://grabcaramel.com/api/auth/callback/apple',
        }),
    },
    user: {
        additionalFields: {
            username: {
                type: 'string',
                required: false,
            },
            firstName: {
                type: 'string',
                required: false,
            },
            lastName: {
                type: 'string',
                required: false,
            },
            role: {
                type: 'string',
                required: false,
                defaultValue: 'USER',
                input: false,
            },
            status: {
                type: 'string',
                required: false,
                defaultValue: 'NOT_VERIFIED',
                input: false,
            },
            encodedPictureUrl: {
                type: 'string',
                required: false,
            },
            // Read-only on the session user so the growth-prompt host can
            // honour Settings > "Show tips and prompts" on every page without
            // a fetch. Written ONLY by PATCH /api/account/prompts.
            growthPromptsEnabled: {
                type: 'boolean',
                required: false,
                defaultValue: true,
                input: false,
            },
        },
    },
    session: {
        // Saved logins (Demofy renders, returning users) must not expire under the user:
        // 30 days, renewed daily on use.
        expiresIn: 60 * 60 * 24 * 30,
        updateAge: 60 * 60 * 24,
        // No cookie cache: with it a session that was ended (a password reset,
        // a deleted account) kept answering for up to 5 minutes in another
        // browser, which could mint a fresh extension session in that time
        // (T-27403). Every check reads the sessions row instead: one indexed
        // read, and only for a request that carries a session.
        cookieCache: { enabled: false },
    },
    secret: authSecret(),
    baseURL,
    trustedOrigins,
    // Where better-auth sends a failed Google/Apple sign-in (and its own
    // /api/auth/error page) as `?error=<code>`. Without it, production sends
    // them to `/?error=<code>`, which the homepage never read: the shopper was
    // dropped on the landing page with no word about what went wrong. /login
    // turns every code into a notice (src/lib/auth/authErrors.ts).
    onAPIError: { errorURL: '/login' },
    advanced: {
        // Better Auth's per-IP rate limit keys on the client IP it reads from
        // these headers. Its default is `x-forwarded-for` alone, which behind
        // Cloudflare + Traefik is a multi-hop list it refuses to parse, so
        // every visitor shared ONE bucket per auth path (#256). Same trusted
        // order as our own limiter (CF-Connecting-IP first): src/lib/clientIp.ts.
        ipAddress: { ipAddressHeaders: [...CLIENT_IP_HEADERS] },
        // Enable secure cookies when using HTTPS (required for ngrok/tunnels)
        // This ensures cookies are properly sent during OAuth redirects
        useSecureCookies: useSecure,
        // SameSite=None so state cookie is sent when OAuth provider POSTs back to our callback.
        // Apple (and some others) use a cross-site POST; Lax would block cookies on that request.
        // Only use None when Secure is true (spec requirement); fall back to Lax for HTTP dev.
        defaultCookieAttributes: {
            sameSite: useSecure ? 'none' : 'lax',
        },
    },
    // Provider access/refresh tokens are stored encrypted (XChaCha20-Poly1305,
    // keyed by `secret`). Apple's refresh token is kept for the revoke call at
    // account deletion (T-5065); oauthTokenCrypto.ts reads and writes the same
    // format for the extension/app mint. Rows written before this was enabled
    // stay readable (plain text is passed through).
    //
    // Same email = same account, whatever the sign-in method (owner rule
    // 2026-10-27): policy and the take-back of an unverified account in
    // src/lib/auth/accountLinking.ts.
    account: { encryptOAuthTokens: true, accountLinking: ACCOUNT_LINKING },
    // Every account created THROUGH better-auth (email sign-up, Google, Apple)
    // is recorded once: `users.acquisition` + the `signup_completed` event.
    // The extension's own OAuth mint creates users with raw Prisma (this hook
    // never fires for it) and calls the same recorder itself, see
    // extensionOAuthSession.ts. The handler never throws (signupHook.ts).
    //
    // `signup_started` for the flows the visitor begins on /signup is recorded
    // at the START of the request (server-side, so a blocker cannot eat it);
    // every other account creation gets its start from recordSignup. Never
    // throws, never alters the request (signupHook.ts handleSignupFlowStarting).
    hooks: signupAuthHooks,
    databaseHooks: {
        ...signupDatabaseHooks,
        account: {
            create: {
                // A Google/Apple sign-in proving the address of an UNVERIFIED
                // account takes it back first: every session revoked, the
                // password cleared (accountLinking.ts).
                before: unverifiedAccountTakeBack(event => {
                    Sentry.captureMessage(
                        'auth: unverified account taken back on link',
                        {
                            level: 'warning',
                            tags: {
                                area: 'auth',
                                event: 'account-link-take-back',
                            },
                            extra: { ...event },
                        },
                    )
                }),
            },
        },
    },
    // The jwt plugin's own `/token` route hands the browser a SESSION JWT
    // signed with the same key as MCP access tokens. Nothing here uses it,
    // and the OAuth provider docs require it off (OAuth Provider Mode).
    disabledPaths: ['/token'],
    plugins: [
        bearer(),
        /**
         * OAuth 2.1 authorization server for the Caramel MCP server
         * (src/app/api/mcp/route.ts). `jwt()` signs the access tokens and
         * publishes the JWKS at /api/auth/jwks; `disableSettingJwtHeader`
         * keeps session JWTs out of the browser (see disabledPaths above).
         * PKCE (S256) is the plugin default and always enforced for public
         * clients. Loopback redirect URIs with ephemeral ports (Claude Code)
         * are accepted port-insensitively (RFC 8252) by the plugin itself.
         */
        jwt({ disableSettingJwtHeader: true }),
        oauthProvider({
            // Claude, ChatGPT and Claude Code register themselves (RFC 7591)
            // without credentials: both flags are required for that.
            allowDynamicClientRegistration: true,
            allowUnauthenticatedClientRegistration: true,
            // One protected resource: the MCP endpoint, which is the JWT
            // `aud`. `allowedScopes` is spelled out: left unset the plugin
            // seeds NULL, which a Prisma String[] column cannot store.
            resources: [
                {
                    identifier: MCP_RESOURCE,
                    allowedScopes: [...OIDC_SCOPES, ...MCP_SCOPES],
                },
            ],
            // The plugin stores the list above in the database. Its default
            // ("insertOnly") writes it once and never again, so a permission
            // added later would never reach a connection although the person
            // allowed it. "merge" writes it again on every start.
            resourceSeedMode: 'merge',
            // Claude Code and Cursor register an http://127.0.0.1 callback
            // without `application_type`; 1.7 would validate it as `web`
            // (https only) and refuse it. `infer` treats loopback and
            // private-use callbacks as native.
            clientRegistrationDefaultApplicationType: 'infer',
            // One resource, no per-client resource policy. The 1.7 default
            // (true) refuses every dynamically registered client at
            // /oauth2/token with `invalid_target`.
            enforcePerClientResources: false,
            // The full allow-list; `offline_access` must stay or no client
            // ever gets a refresh token.
            scopes: [...OIDC_SCOPES, ...MCP_SCOPES],
            loginPage: '/login',
            consentPage: '/oauth/consent',
            // Fleet auth window (src/lib/mcp/oauthConfig.ts). A 30-day
            // stateless JWT is safe only because every MCP call re-checks
            // the grant behind it (src/lib/mcp/principal.ts).
            accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS,
            refreshTokenExpiresIn: REFRESH_TOKEN_TTL_SECONDS,
            // Many sessions share one token file: a refresh token rotated
            // <=120 s ago and presented again gets the stored response back
            // instead of a family wipe (see oauthRefreshGuard.ts).
            refreshTokenReuseInterval: REFRESH_TOKEN_REUSE_INTERVAL_SECONDS,
            codeExpiresIn: AUTHORIZATION_CODE_TTL_SECONDS,
            // Millisecond issue time for the Disconnect watermark: `iat`
            // alone cannot order a token against a Disconnect in the same
            // second.
            customAccessTokenClaims: () => ({
                [ACCESS_TOKEN_ISSUED_AT_MS_CLAIM]: Date.now(),
            }),
        }),
        // A registration that omits token_endpoint_auth_method stays a public
        // PKCE client instead of being minted an unrequested secret.
        dynamicRegistrationDefaultsToPublicClient(),
        // An app that names no `resource` on either request gets a token made
        // for /api/mcp; without this it was told "connected" and then refused
        // on every request (tokenDefaultResource.ts).
        aTokenForNoAddressIsMadeForOurOwn({
            addresses: () => [MCP_RESOURCE],
        }),
        // A stale refresh token is refused alone (no family wipe) and agent
        // refresh tokens are unbound from the web session.
        oauthRefreshGuard(),
        // `mcp_connector_approved`: one event per approved consent, captured
        // after the response is sent (src/lib/mcp/connectorApproved.ts).
        connectorApprovedAnalytics(),
        // Must stay last: it copies Better Auth's Set-Cookie onto Next's cookie store, so a
        // session refreshed inside a server action or route reaches the browser.
        nextCookies(),
    ],
})
