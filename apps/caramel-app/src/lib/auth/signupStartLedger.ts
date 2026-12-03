// src/lib/auth/signupStartLedger.ts
//
// Which `signup_started` is which, and what this process already sent.
//
// IDENTITY. A signup start has a deterministic event uuid, so the two server
// points that may send it (the start of the flow, and account creation) send
// the SAME event and PostHog collapses them:
//   - social click on /signup: the intent id the sign-up page minted for that
//     click (signupIntent.ts);
//   - email sign-up: the normalised address (the same request carries it to
//     both points). The uuid is a KEYED hash (HMAC under a key derived from the
//     server's auth secret), so it cannot be reversed or tested against
//     candidate addresses from analytics. With no auth secret at runtime the
//     key is a random one made once per process (the two sends of one request,
//     and retries, still share a uuid; only the cross-restart / cross-replica
//     collapse is lost), never an unkeyed hash;
//   - anything else (login-page social, extension, native apps): the new
//     account's id, which exists only at creation: one account, one start.
//
// LEDGER. PostHog's dedupe is eventual, so to avoid sending twice in the first
// place this process remembers each start it sent (the promise, so an
// in-flight send is visible too) and the intents already consumed by an
// account. A start that failed or timed out is NOT a "sent" start: creation
// sends it again, so an account never ends with zero. It is per process, which
// is a best-effort optimisation: with several replicas the second send is the
// same uuid and is collapsed by PostHog, never a second event.
import { deterministicUuidV5, keyedUuid } from '@/lib/analytics/eventUuid'
import { authSecret } from '@/lib/authSecret'
import { hkdfSync, randomBytes } from 'node:crypto'

// Fixed namespace for the v5 UUIDs below. Never change it: it would make every
// start in flight across a deploy a different event.
const SIGNUP_START_UUID_NAMESPACE_HEX = '2c9a4e71b5d84f1c8a36d0e7f19b5a42'

export type SignupStartIdentity =
    { intentId: string } | { email: string } | { userId: string }

// Fixed HKDF label: the key below is for this purpose only (never the auth
// secret itself, never shared with another use).
const EMAIL_KEY_LABEL = 'caramel:signup-start:email-uuid:v1'

let cachedEmailKey: { secret: string; key: Buffer } | null = null

// Used only when there is no auth secret at runtime: unguessable, per process.
const processRandomKey = randomBytes(32)

/**
 * The key the email start uuid is derived under: HKDF of the auth secret the
 * app already requires to boot (no new env var), else a random per-process key.
 * Never empty, never public.
 */
function emailUuidKey(): Buffer {
    let secret: string
    try {
        secret = authSecret()
    } catch {
        return processRandomKey
    }
    if (cachedEmailKey?.secret !== secret) {
        cachedEmailKey = {
            secret,
            key: Buffer.from(
                hkdfSync(
                    'sha256',
                    secret,
                    Buffer.alloc(0),
                    EMAIL_KEY_LABEL,
                    32,
                ),
            ),
        }
    }
    return cachedEmailKey.key
}

export function signupStartUuid(identity: SignupStartIdentity): string {
    if ('email' in identity) {
        return keyedUuid(
            emailUuidKey(),
            `email:${identity.email.trim().toLowerCase()}`,
        )
    }
    const name =
        'intentId' in identity
            ? `intent:${identity.intentId.toLowerCase()}`
            : `user:${identity.userId}`
    return deterministicUuidV5(SIGNUP_START_UUID_NAMESPACE_HEX, name)
}

/** How long a sent start is remembered (longer than the intent cookie lives). */
export const SIGNUP_START_LEDGER_TTL_MS = 3 * 60 * 60 * 1000
const LEDGER_MAX_ENTRIES = 5000

const sent = new Map<
    string,
    { at: number; result: Promise<boolean>; timestamp: Date }
>()
const consumedIntents = new Set<string>()

function evictOldest<K>(collection: {
    keys(): Iterator<K>
    delete(k: K): boolean
    size: number
}) {
    while (collection.size > LEDGER_MAX_ENTRIES) {
        const oldest = collection.keys().next()
        if (oldest.done) return
        collection.delete(oldest.value)
    }
}

/**
 * The send of `uuid` this process started, in flight or done (`result` resolves
 * true when PostHog accepted it), with the event timestamp it carried; undefined
 * when none or expired.
 */
export function priorSignupStart(
    uuid: string,
): { result: Promise<boolean>; timestamp: Date } | undefined {
    const entry = sent.get(uuid)
    if (!entry) return undefined
    if (Date.now() - entry.at > SIGNUP_START_LEDGER_TTL_MS) {
        sent.delete(uuid)
        return undefined
    }
    return { result: entry.result, timestamp: entry.timestamp }
}

export function rememberSignupStart(
    uuid: string,
    result: Promise<boolean>,
    timestamp: Date,
): void {
    sent.set(uuid, { at: Date.now(), result, timestamp })
    evictOldest(sent)
}

/**
 * An account was created from this intent: it can never name another account's
 * start. Per process; the durable half is the creating response expiring the
 * cookie in the browser (signupHook.ts handleSignupFlowFinished), so a restart
 * does not bring a spent intent back.
 */
export function consumeSignupIntent(intentId: string): void {
    consumedIntents.add(intentId.toLowerCase())
    evictOldest(consumedIntents)
}

export function signupIntentConsumed(intentId: string): boolean {
    return consumedIntents.has(intentId.toLowerCase())
}

/** Test seam: forget everything. */
export function resetSignupStartLedger(): void {
    sent.clear()
    consumedIntents.clear()
}
