// src/lib/analytics/telemetryCapture.ts
//
// Pure helpers behind /api/telemetry-capture: stamp the real visitor IP on
// PostHog capture events before they leave for self-hosted PostHog.
//
// Why: PostHog (posthog.devino.ca) ignores X-Forwarded-For from our proxy hop
// and records the SERVER's IP on every browser event. It DOES honour an
// event's own `properties.$ip`, so we put the visitor's IP there. The IP comes
// from clientIp.ts (the one home for client-IP headers), never from here.
import { gunzipSync } from 'node:zlib'

export type CaptureOutcome = 'stamped' | 'unparsed' | 'no-ip'

export interface StampedCapture {
    outcome: CaptureOutcome
    /** The JSON body to forward when outcome is `stamped`; null otherwise
     * (the caller then forwards the ORIGINAL bytes untouched). */
    json: string | null
}

// A decompressed capture batch is a few hundred KB at most; refuse to inflate
// a bomb. A body that exceeds it is reported `unparsed` and forwarded as-is.
const MAX_DECODED_BYTES = 8 * 1024 * 1024

/** True for loopback / private / link-local addresses, which never identify a
 * visitor and must not be stamped. */
export function isPrivateOrLoopbackIp(ip: string): boolean {
    const v = ip.trim().toLowerCase()
    const mapped = v.startsWith('::ffff:') ? v.slice(7) : v
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(mapped)
    if (m) {
        const a = Number(m[1])
        const b = Number(m[2])
        return (
            a === 10 ||
            a === 127 ||
            a === 0 ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) ||
            (a === 169 && b === 254)
        )
    }
    if (v === '::1' || v === '::') return true
    return /^f[cd][0-9a-f]{2}:/.test(v) || /^fe[89ab][0-9a-f]:/.test(v)
}

/** A syntactically plausible, public IPv4/IPv6 literal, else false. */
export function isStampableIp(ip: string | null): ip is string {
    if (!ip) return false
    const v = ip.trim()
    const looksIp =
        /^\d{1,3}(\.\d{1,3}){3}$/.test(v) ||
        (v.includes(':') && /^[0-9a-fA-F:.]+$/.test(v))
    return looksIp && !isPrivateOrLoopbackIp(v)
}

function decodeBody(bytes: Uint8Array): string | null {
    let raw = bytes
    if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
        try {
            raw = gunzipSync(raw, { maxOutputLength: MAX_DECODED_BYTES })
        } catch {
            return null
        }
    }
    const text = new TextDecoder('utf-8', { fatal: false }).decode(raw)
    if (!text.startsWith('data=')) return text
    // posthog-js's legacy form body: `data=<base64 or url-encoded JSON>`.
    const value = new URLSearchParams(text).get('data')
    if (value === null) return null
    const trimmed = value.trim()
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) return trimmed
    try {
        return Buffer.from(trimmed, 'base64').toString('utf8')
    } catch {
        return null
    }
}

function eventsOf(parsed: unknown): Record<string, unknown>[] | null {
    const list = Array.isArray(parsed)
        ? parsed
        : isRecord(parsed) && Array.isArray(parsed.batch)
          ? parsed.batch
          : isRecord(parsed)
            ? [parsed]
            : null
    if (!list || !list.every(isRecord)) return null
    return list
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * Decode a capture body (gzip / form `data=` / plain JSON; one event, an array
 * or `{batch}`) and set `properties.$ip` on every event that lacks one.
 * Never throws: anything it cannot read comes back `unparsed`.
 */
export function stampCaptureBody(
    bytes: Uint8Array,
    ip: string | null,
): StampedCapture {
    const text = decodeBody(bytes)
    if (text === null) return { outcome: 'unparsed', json: null }
    let parsed: unknown
    try {
        parsed = JSON.parse(text)
    } catch {
        return { outcome: 'unparsed', json: null }
    }
    const events = eventsOf(parsed)
    if (!events) return { outcome: 'unparsed', json: null }
    if (!isStampableIp(ip)) return { outcome: 'no-ip', json: null }
    for (const event of events) {
        const props = event.properties
        if (isRecord(props)) {
            if (props.$ip === undefined || props.$ip === null) {
                props.$ip = ip.trim()
            }
        } else if (props === undefined || props === null) {
            event.properties = { $ip: ip.trim() }
        }
    }
    return { outcome: 'stamped', json: JSON.stringify(parsed) }
}

/** The only inbound headers forwarded to PostHog (an allowlist: cookies,
 * referer, authorization, hop-by-hop and every `cf-*` / `cdn-loop` header are
 * dropped by omission; Cloudflare 403s a request carrying its own
 * cf-connecting-ip). */
export const FORWARDED_CAPTURE_HEADERS = [
    'user-agent',
    'accept',
    'accept-language',
] as const
