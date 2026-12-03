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
//     both points; the uuid is a one-way hash, never the address);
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
import { deterministicUuidV5 } from '@/lib/analytics/eventUuid'

// Fixed namespace for the v5 UUIDs below. Never change it: it would make every
// start in flight across a deploy a different event.
const SIGNUP_START_UUID_NAMESPACE_HEX = '2c9a4e71b5d84f1c8a36d0e7f19b5a42'

export type SignupStartIdentity =
    { intentId: string } | { email: string } | { userId: string }

export function signupStartUuid(identity: SignupStartIdentity): string {
    const name =
        'intentId' in identity
            ? `intent:${identity.intentId.toLowerCase()}`
            : 'email' in identity
              ? `email:${identity.email.trim().toLowerCase()}`
              : `user:${identity.userId}`
    return deterministicUuidV5(SIGNUP_START_UUID_NAMESPACE_HEX, name)
}

/** How long a sent start is remembered (longer than the intent cookie lives). */
export const SIGNUP_START_LEDGER_TTL_MS = 3 * 60 * 60 * 1000
const LEDGER_MAX_ENTRIES = 5000

const sent = new Map<string, { at: number; result: Promise<boolean> }>()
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

/** The send of `uuid` this process started, in flight or done (resolves true when PostHog accepted it); undefined when none or expired. */
export function priorSignupStart(uuid: string): Promise<boolean> | undefined {
    const entry = sent.get(uuid)
    if (!entry) return undefined
    if (Date.now() - entry.at > SIGNUP_START_LEDGER_TTL_MS) {
        sent.delete(uuid)
        return undefined
    }
    return entry.result
}

export function rememberSignupStart(
    uuid: string,
    result: Promise<boolean>,
): void {
    sent.set(uuid, { at: Date.now(), result })
    evictOldest(sent)
}

/** An account was created from this intent: it can never name another account's start. */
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
