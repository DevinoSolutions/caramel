// src/lib/analytics/emailVerified.ts
//
// `email_verified`: one analytics event when a new account confirms its
// address, so the step between `signup_completed` and the first use can be
// counted. Google and Apple accounts arrive confirmed and never send it.
//
// WHERE IT FIRES: better-auth's `emailVerification.afterEmailVerification`
// (auth.ts). better-auth returns before that hook when the address is already
// confirmed, so a link opened twice sends one event; the uuid is derived from
// the account id as well, which PostHog dedupes on.
//
// WHAT IT CARRIES: the user id every server event uses, and the whole minutes
// since the account was created. Never the address.
//
// The capture runs after the response, and every step is caught: a slow or
// failing PostHog can never fail or delay a confirmation.
import { deterministicUuidV5 } from '@/lib/analytics/eventUuid'
import { captureServerEvent } from '@/lib/analytics/posthogServer'
import * as Sentry from '@sentry/nextjs'
import { after } from 'next/server'
import 'server-only'

const EMAIL_VERIFIED_EVENT = 'email_verified'

// Never change: a new namespace would count every account a second time.
const EMAIL_VERIFIED_NAMESPACE = '6f1d0c8a4b7e4e53a2c95d1e7b3f8a60'

export async function recordEmailVerified(user: {
    id: string
    createdAt?: Date | string | null
}): Promise<void> {
    try {
        const createdAt = user.createdAt
            ? new Date(user.createdAt).getTime()
            : Number.NaN
        const minutes = Math.floor((Date.now() - createdAt) / 60_000)
        const capture = async (): Promise<void> => {
            // Reports its own failures to Sentry and resolves to a boolean.
            await captureServerEvent({
                event: EMAIL_VERIFIED_EVENT,
                distinctId: user.id,
                uuid: deterministicUuidV5(EMAIL_VERIFIED_NAMESPACE, user.id),
                properties: Number.isFinite(minutes)
                    ? { minutes_since_signup: Math.max(0, minutes) }
                    : {},
            })
        }
        after(capture)
    } catch (error) {
        Sentry.captureException(error, {
            tags: { operation: 'email_verified_hook' },
        })
    }
}
