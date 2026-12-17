import {
    isPrivateOrLoopbackIp,
    stampCaptureBody,
} from '@/lib/analytics/telemetryCapture'
import {
    buildTelemetryCaptureRewrites,
    resolveTelemetryOrigin,
    TELEMETRY_CAPTURE_ROUTE,
    TELEMETRY_PATH,
} from '@/lib/analytics/telemetryProxy.mjs'
import { gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'

// PostHog (self-hosted) ignores X-Forwarded-For from our proxy hop, so the
// capture route stamps `properties.$ip` itself. These pin the pure body logic.
const IP = '102.27.4.9'
const enc = (s: string) => new TextEncoder().encode(s)
const stampedEvents = (json: string | null) => {
    const parsed = JSON.parse(json ?? 'null') as unknown
    return (Array.isArray(parsed) ? parsed : [parsed]) as {
        properties: Record<string, unknown>
    }[]
}

describe('a capture body gets the visitor IP stamped on every event', () => {
    it('stamps a plain JSON single event', () => {
        const r = stampCaptureBody(
            enc(JSON.stringify({ event: 'a', properties: { x: 1 } })),
            IP,
        )
        expect(r.outcome).toBe('stamped')
        expect(stampedEvents(r.json)[0]?.properties).toEqual({ x: 1, $ip: IP })
    })

    it('stamps every event of a gzip-compressed array (detected by its magic bytes)', () => {
        const body = gzipSync(
            JSON.stringify([{ event: 'a', properties: {} }, { event: 'b' }]),
        )
        const r = stampCaptureBody(new Uint8Array(body), IP)
        expect(r.outcome).toBe('stamped')
        expect(stampedEvents(r.json).map(e => e.properties.$ip)).toEqual([
            IP,
            IP,
        ])
    })

    it('stamps the events of a {batch:[...]} body', () => {
        const r = stampCaptureBody(
            enc(JSON.stringify({ batch: [{ event: 'a', properties: {} }] })),
            IP,
        )
        expect(r.outcome).toBe('stamped')
        const out = JSON.parse(r.json ?? '') as {
            batch: { properties: Record<string, unknown> }[]
        }
        expect(out.batch[0]?.properties.$ip).toBe(IP)
    })

    it('stamps a base64 data= form-encoded body', () => {
        const data = Buffer.from(
            JSON.stringify({ event: 'a', properties: {} }),
        ).toString('base64')
        const r = stampCaptureBody(
            enc(`data=${encodeURIComponent(data)}&ver=1`),
            IP,
        )
        expect(r.outcome).toBe('stamped')
        expect(stampedEvents(r.json)[0]?.properties.$ip).toBe(IP)
    })

    it('keeps an $ip the event already carries', () => {
        const r = stampCaptureBody(
            enc(JSON.stringify({ event: 'a', properties: { $ip: '8.8.8.8' } })),
            IP,
        )
        expect(stampedEvents(r.json)[0]?.properties.$ip).toBe('8.8.8.8')
    })
})

describe('a capture body that cannot be stamped is left for the caller to forward unchanged', () => {
    it.each([
        '10.1.2.3',
        '172.20.0.5',
        '192.168.1.9',
        '127.0.0.1',
        '::1',
        'fc00::1',
        'fe80::1',
        '::ffff:10.0.0.1',
    ])('never stamps the private or loopback address %s', ip => {
        expect(isPrivateOrLoopbackIp(ip)).toBe(true)
        const r = stampCaptureBody(enc('{"event":"a"}'), ip)
        expect(r).toEqual({ outcome: 'no-ip', json: null })
    })

    it('reports no-ip when the request names no client', () => {
        expect(stampCaptureBody(enc('{"event":"a"}'), null).outcome).toBe(
            'no-ip',
        )
    })

    it('reports unparsed for a body that is not JSON', () => {
        expect(stampCaptureBody(enc('not json'), IP)).toEqual({
            outcome: 'unparsed',
            json: null,
        })
    })

    it('reports unparsed for a corrupt gzip body', () => {
        const bad = new Uint8Array([0x1f, 0x8b, 1, 2, 3])
        expect(stampCaptureBody(bad, IP).outcome).toBe('unparsed')
    })
})

describe('the capture rewrites', () => {
    const HOST = 'https://posthog.devino.ca'
    it('send /e and /i/v0/e (either slash form) to the stamping route, only for a real production host', () => {
        expect(
            buildTelemetryCaptureRewrites({
                dataset: 'production',
                host: HOST,
            }),
        ).toEqual([
            {
                source: `${TELEMETRY_PATH}/i/v0/e`,
                destination: TELEMETRY_CAPTURE_ROUTE,
            },
            {
                source: `${TELEMETRY_PATH}/e`,
                destination: TELEMETRY_CAPTURE_ROUTE,
            },
        ])
        expect(
            buildTelemetryCaptureRewrites({ dataset: 'e2e', host: HOST }),
        ).toEqual([])
        expect(
            buildTelemetryCaptureRewrites({
                dataset: 'production',
                host: 'https://x.invalid',
            }),
        ).toEqual([])
        expect(
            resolveTelemetryOrigin({ dataset: 'production', host: HOST }),
        ).toBe(HOST)
    })
})
