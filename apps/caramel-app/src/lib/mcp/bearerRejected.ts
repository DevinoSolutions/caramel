// `mcp_bearer_rejected`: one analytics event each time the MCP endpoint turns
// an access token away, so a connection that never gets through shows up in a
// query. A request without a token is how every client starts and isn't recorded.
//
// The token itself never leaves this file: only whether it has the shape of a
// signed one does. There is no verified person at this point, so the event is
// keyed on a digest of the caller and creates no person profile.
import { captureServerEvent } from '@/lib/analytics/posthogServer'
import { authSecret } from '@/lib/authSecret'
import { readClientIp } from '@/lib/clientIp'
import { extractBearerToken } from '@/lib/mcp/principal'
import * as Sentry from '@sentry/nextjs'
import { after } from 'next/server'
import { createHmac } from 'node:crypto'

const MCP_BEARER_REJECTED_EVENT = 'mcp_bearer_rejected'
/** The header is the client's own string; the event carries this much of it. */
const USER_AGENT_MAX_CHARS = 120

/**
 * Schedules the record for after the response. Never throws: analytics can
 * neither delay nor change the 401 (`after` throws outside a Next request).
 */
export function scheduleBearerRejected(
    headers: Headers,
    description: string,
): void {
    try {
        after(() => recordBearerRejected(headers, description))
    } catch (error) {
        Sentry.captureException(error, {
            tags: { operation: 'mcp_bearer_rejected' },
        })
    }
}

/** Records the refusal of the token in `headers`; false when there was none, or nothing was sent. */
export async function recordBearerRejected(
    headers: Headers,
    description: string,
): Promise<boolean> {
    const token = extractBearerToken(headers)
    if (!token) return false
    const userAgent = headers.get('user-agent')
    const digest = createHmac('sha256', authSecret())
        .update(`mcp-bearer|${userAgent ?? ''}|${readClientIp(headers) ?? ''}`)
        .digest('hex')
        .slice(0, 32)
    return captureServerEvent({
        event: MCP_BEARER_REJECTED_EVENT,
        distinctId: `mcp-bearer:${digest}`,
        properties: {
            reason: description,
            token_form: token.split('.').length === 3 ? 'signed' : 'unsigned',
            user_agent: userAgent?.slice(0, USER_AGENT_MAX_CHARS) ?? null,
            $process_person_profile: false,
        },
    })
}
