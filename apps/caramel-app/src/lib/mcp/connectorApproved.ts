// src/lib/mcp/connectorApproved.ts
//
// `mcp_connector_approved`: one analytics event each time a signed-in person
// approves an AI app on /oauth/consent, so connections can be counted and
// split by assistant.
//
// WHERE IT FIRES: a better-auth `after` hook on POST /oauth2/consent (the
// oauthProvider endpoint ConsentForm.tsx posts to), never the browser. It
// fires only when the body said `accept: true` AND the endpoint answered with
// the client's callback carrying an authorization `code`. A denial, a refused
// request (expired or tampered signed query) and a bounce back to /login all
// send nothing.
//
// WHAT IT CARRIES: the OAuth client id, the registered client name (cleaned),
// the assistant family resolved from the STORED registration through the
// fleet registry (knownMcpClients.ts), and how many scopes were granted.
// Nothing about the person beyond the distinct id every server event uses
// (the user id), no IP, no user agent, no scope names.
//
// The capture is scheduled after the response (`after()`), and every step is
// caught: a slow or failing PostHog, a failed client lookup or a missing
// session can never fail or delay an approval.
import { captureServerEvent } from '@/lib/analytics/posthogServer'
import prisma from '@/lib/prisma'
import * as Sentry from '@sentry/nextjs'
import type { BetterAuthPlugin } from 'better-auth'
import { createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { after } from 'next/server'
import 'server-only'
import { matchKnownMcpClient } from './knownMcpClients'

const MCP_CONNECTOR_APPROVED_EVENT = 'mcp_connector_approved'

const OAUTH_CONSENT_PATH = '/oauth2/consent'
const RELATIVE_URL_BASE = 'http://relative.invalid'

/** The assistants the fleet funnel splits by; every other client is `other`. */
const CONNECTOR_FAMILIES = [
    'chatgpt',
    'claude',
    'claude-code',
    'cursor',
] as const

type ConnectorFamily = (typeof CONNECTOR_FAMILIES)[number] | 'other'

/**
 * The assistant family of a STORED client registration. Decided by the fleet
 * registry's own rule (hosted callbacks, or a known local client's name with
 * loopback/scheme callbacks), so a client that only calls itself "ChatGPT"
 * is `other`.
 */
export function connectorFamilyFor(registration: {
    clientName: string | null | undefined
    redirectUris: readonly string[]
}): ConnectorFamily {
    const id = matchKnownMcpClient(registration).client?.id
    return CONNECTOR_FAMILIES.find(family => family === id) ?? 'other'
}

const CLIENT_NAME_MAX_LENGTH = 200

function isInvisibleOrControl(codePoint: number): boolean {
    return (
        codePoint <= 0x1f ||
        (codePoint >= 0x7f && codePoint <= 0x9f) ||
        (codePoint >= 0x200b && codePoint <= 0x200f) ||
        (codePoint >= 0x202a && codePoint <= 0x202e) ||
        (codePoint >= 0x2066 && codePoint <= 0x2069) ||
        codePoint === 0xfeff
    )
}

/**
 * The self-reported registration name as an event property: line breaks and
 * tabs become a space, control, zero-width and bidi-override characters are
 * dropped, then it is trimmed and capped at 200.
 */
export function connectorClientName(raw: string | null | undefined): string {
    return Array.from((raw ?? '').replace(/\s+/g, ' '))
        .filter(ch => !isInvisibleOrControl(ch.codePointAt(0) ?? 0))
        .join('')
        .replace(/ +/g, ' ')
        .trim()
        .slice(0, CLIENT_NAME_MAX_LENGTH)
        .trim()
}

type ConnectorApproval = {
    clientId: string
    grantedScopeCount: number
}

function scopeCount(scope: unknown): number | null {
    return typeof scope === 'string'
        ? scope.split(' ').filter(Boolean).length
        : null
}

/**
 * Read one finished /oauth2/consent call: the approval it granted, or null
 * when it granted none (denied, refused, or sent back to sign in).
 */
export function approvalFromConsentCall(call: {
    body: unknown
    returned: unknown
}): ConnectorApproval | null {
    const body = call.body as
        | { accept?: unknown; scope?: unknown; oauth_query?: unknown }
        | null
        | undefined
    if (!body || body.accept !== true) return null

    // A refused request comes back as an APIError (an Error); a grant is
    // `{ redirect: true, url }` with the client's callback in `url`.
    const returned = call.returned
    if (!returned || returned instanceof Error || typeof returned !== 'object')
        return null
    const url = (returned as { url?: unknown }).url
    if (typeof url !== 'string') return null
    // Callbacks are absolute; the base only lets a relative /login bounce
    // parse, and that never carries a code.
    if (!URL.canParse(url, RELATIVE_URL_BASE)) return null
    const target = new URL(url, RELATIVE_URL_BASE)
    if (!target.searchParams.get('code') || target.searchParams.has('error'))
        return null

    if (typeof body.oauth_query !== 'string') return null
    const query = new URLSearchParams(body.oauth_query)
    const clientId = query.get('client_id')
    if (!clientId) return null

    return {
        clientId,
        // The scopes the person left ticked; when the body names none the
        // endpoint grants everything originally requested.
        grantedScopeCount:
            scopeCount(body.scope) ?? scopeCount(query.get('scope')) ?? 0,
    }
}

/**
 * Capture one approval. Resolves true when PostHog accepted it. Never throws:
 * a failure is reported to Sentry and resolves false.
 */
export async function recordConnectorApproved(
    input: ConnectorApproval & { userId: string },
): Promise<boolean> {
    try {
        const client = await prisma.oauthClient.findUnique({
            where: { clientId: input.clientId },
            select: { name: true, redirectUris: true },
        })
        const clientName = connectorClientName(client?.name)
        return await captureServerEvent({
            event: MCP_CONNECTOR_APPROVED_EVENT,
            distinctId: input.userId,
            properties: {
                oauth_client_id: input.clientId,
                oauth_client_family: connectorFamilyFor({
                    clientName: client?.name,
                    redirectUris: client?.redirectUris ?? [],
                }),
                ...(clientName ? { oauth_client_name: clientName } : {}),
                granted_scope_count: input.grantedScopeCount,
            },
        })
    } catch (error) {
        Sentry.captureException(error, {
            tags: { operation: 'mcp_connector_approved' },
        })
        return false
    }
}

/** The slice of better-auth's hook context `handleConsentCall` reads. */
type ConsentHookContext = {
    body?: unknown
    context: { returned?: unknown }
}

/**
 * The `after` hook body: schedule the capture for an approved consent after
 * the response (`after()`) and return at once. `resolveUserId` reads the
 * approving session. Never throws: a failure to read the call or to schedule
 * is reported to Sentry and the approval goes through.
 */
export function handleConsentCall(
    context: ConsentHookContext,
    resolveUserId: () => Promise<string | null | undefined>,
): void {
    try {
        const approval = approvalFromConsentCall({
            body: context.body,
            returned: context.context.returned,
        })
        if (!approval) return
        const capture = async (): Promise<void> => {
            try {
                const userId = await resolveUserId()
                if (!userId) {
                    // The endpoint requires a session, so this is a defect.
                    Sentry.captureMessage(
                        'mcp_connector_approved: approval without a session user',
                        {
                            level: 'warning',
                            tags: { operation: 'mcp_connector_approved' },
                        },
                    )
                    return
                }
                await recordConnectorApproved({ ...approval, userId })
            } catch (error) {
                Sentry.captureException(error, {
                    tags: { operation: 'mcp_connector_approved' },
                })
            }
        }
        after(capture)
    } catch (error) {
        Sentry.captureException(error, {
            tags: { operation: 'mcp_connector_approved_hook' },
        })
    }
}

export function connectorApprovedAnalytics() {
    return {
        id: 'caramel-mcp-connector-approved',
        hooks: {
            after: [
                {
                    matcher: context => context.path === OAUTH_CONSENT_PATH,
                    handler: createAuthMiddleware(async context => {
                        handleConsentCall(
                            context,
                            async () =>
                                (await getSessionFromCtx(context))?.user.id,
                        )
                    }),
                },
            ],
        },
    } satisfies BetterAuthPlugin
}
