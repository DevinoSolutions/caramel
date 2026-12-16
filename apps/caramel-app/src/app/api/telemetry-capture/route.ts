import {
    FORWARDED_CAPTURE_HEADERS,
    stampCaptureBody,
} from '@/lib/analytics/telemetryCapture'
import { resolveTelemetryOrigin } from '@/lib/analytics/telemetryProxy.mjs'
import { readClientIp } from '@/lib/clientIp'
import { clientEnv as env } from '@/lib/env.client'
import * as Sentry from '@sentry/nextjs'
import { type NextRequest, NextResponse } from 'next/server'

// PostHog event-capture POSTs (`/_t/k3v/e`, `/_t/k3v/i/v0/e`, rewritten here by
// next.config.mjs): stamp the real visitor IP as `properties.$ip`, then forward
// to PostHog as plain JSON. See lib/analytics/telemetryCapture.ts for why.
// Not a withRoute route: it is a transparent proxy for the PostHog SDK (no
// CORS, bearer, zod body, or rate limit of ours), allowlisted in
// tests/unit/api-routes-use-withRoute.test.ts.
export const runtime = 'nodejs'

const HEADER = 'x-caramel-analytics-ip'

export async function POST(req: NextRequest): Promise<Response> {
    const origin = resolveTelemetryOrigin({
        dataset: env.NEXT_PUBLIC_POSTHOG_DATASET,
        host: env.NEXT_PUBLIC_POSTHOG_HOST,
    })
    if (origin === null) {
        return new NextResponse(null, { status: 404 })
    }
    const bytes = new Uint8Array(await req.arrayBuffer())
    const stamped = stampCaptureBody(bytes, readClientIp(req.headers))

    const headers = new Headers()
    for (const name of FORWARDED_CAPTURE_HEADERS) {
        const value = req.headers.get(name)
        if (value) headers.set(name, value)
    }
    const query = new URLSearchParams(req.nextUrl.search)
    let body: BodyInit
    if (stamped.json !== null) {
        // Re-sent as plain JSON: the SDK's compression marker no longer applies.
        query.delete('compression')
        headers.set('content-type', 'application/json')
        body = stamped.json
    } else {
        // Unparseable or no usable IP: forward the original bytes unchanged.
        const type = req.headers.get('content-type')
        const encoding = req.headers.get('content-encoding')
        if (type) headers.set('content-type', type)
        if (encoding) headers.set('content-encoding', encoding)
        body = bytes
    }
    const qs = query.toString()
    const upstream = `${origin}/i/v0/e/${qs ? `?${qs}` : ''}`
    try {
        const res = await fetch(upstream, {
            method: 'POST',
            headers,
            body,
            cache: 'no-store',
        })
        const out = new Headers()
        const type = res.headers.get('content-type')
        if (type) out.set('content-type', type)
        out.set(HEADER, stamped.outcome)
        return new NextResponse(res.body, { status: res.status, headers: out })
    } catch (error) {
        Sentry.captureException(error, {
            tags: { route: '/api/telemetry-capture', outcome: stamped.outcome },
        })
        return new NextResponse(null, {
            status: 502,
            headers: { [HEADER]: stamped.outcome },
        })
    }
}
