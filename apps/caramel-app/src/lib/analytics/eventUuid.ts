// src/lib/analytics/eventUuid.ts
//
// Name-based (RFC 4122 v5) UUIDs for server events a retry or a second code
// path might send twice: PostHog dedupes on the event uuid, so the same
// (namespace, name) is the same event. Used by the paid funnel (one namespace
// per provider event) and by `signup_started` (one per start identity).
import { createHash, createHmac } from 'node:crypto'
import 'server-only'

/**
 * UUID v5 of `name` under the 16-byte namespace given as 32 hex characters.
 * Never change a namespace once events are in production: it would turn every
 * redelivered / re-sent event into a new one.
 */
export function deterministicUuidV5(
    namespaceHex: string,
    name: string,
): string {
    if (!/^[0-9a-f]{32}$/.test(namespaceHex)) {
        throw new Error('namespaceHex must be 32 lower-case hex characters')
    }
    const bytes = createHash('sha1')
        .update(Buffer.from(namespaceHex, 'hex'))
        .update(name)
        .digest()
        .subarray(0, 16)
    bytes[6] = (bytes[6]! & 0x0f) | 0x50
    bytes[8] = (bytes[8]! & 0x3f) | 0x80
    const hex = bytes.toString('hex')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * A UUID derived from `name` under a SECRET key (HMAC-SHA256, first 16 bytes,
 * stamped version 8 / RFC 4122 variant). Same (key, name) is the same uuid, so
 * it dedupes like a v5, but without the key it cannot be reversed or tested
 * against candidate names: use it when `name` is personal data (an email
 * address) that must not be recoverable from analytics.
 */
export function keyedUuid(key: Buffer | string, name: string): string {
    const bytes = createHmac('sha256', key)
        .update(name)
        .digest()
        .subarray(0, 16)
    bytes[6] = (bytes[6]! & 0x0f) | 0x80
    bytes[8] = (bytes[8]! & 0x3f) | 0x80
    const hex = bytes.toString('hex')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
