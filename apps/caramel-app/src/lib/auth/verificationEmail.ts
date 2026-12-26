// src/lib/auth/verificationEmail.ts
//
// better-auth `emailVerification.sendVerificationEmail` (wired in auth.ts).
//
// Better Auth swallows errors thrown here on sign-up and sign-in (they run
// through runInBackgroundOrAwait), which during the 2026-08-08 prod cutover hid
// a completely broken verification-email path for hours. So every failure is
// LOUD: reported to Sentry with enough context to act on.
//
// The one route that does NOT swallow it is `POST /send-verification-email`
// (the "Resend" button on /verify): better-auth awaits this function there and
// rethrows, so a thrown error becomes an empty HTTP 500. That is right for a
// broken mailer, and is kept. It is wrong for a recipient on Sendly's
// suppression list (an earlier hard bounce or complaint, CARAMEL-52): nothing
// on our side is broken and no retry can deliver. Such a send is reported to
// Sentry as a warning and NOT rethrown, so the route answers exactly what it
// answers for an address with no account. better-auth keeps that response
// constant on purpose (it pads it to a 500 ms floor) so the route cannot tell a
// caller which addresses have an unverified account; a 500 for suppressed
// addresses only would have told them.
import VerificationRequestTemplate from '@/emails/VerificationRequestTemplate'
import { EmailRecipientSuppressedError, sendEmail } from '@/lib/email'
import { render } from '@react-email/render'
import * as Sentry from '@sentry/nextjs'

export async function sendVerificationEmail({
    user,
    url,
}: {
    user: { id: string; email: string }
    url: string
}): Promise<void> {
    try {
        const html = await render(VerificationRequestTemplate({ url }))
        await sendEmail({
            to: user.email,
            subject: 'Confirm your email, then see all the codes',
            html,
        })
    } catch (error) {
        const suppressed = error instanceof EmailRecipientSuppressedError
        console.error(
            suppressed
                ? 'verification email not sent: recipient is suppressed'
                : 'verification email send failed:',
            error,
        )
        Sentry.captureException(error, {
            level: suppressed ? 'warning' : 'error',
            tags: {
                surface: 'auth-verification-email',
                ...(suppressed ? { reason: 'recipient_suppressed' } : {}),
            },
            extra: { userId: user.id, userEmail: user.email },
        })
        // Not flushed for a suppressed recipient: the route answers it like an
        // address with no account, and waiting up to 2 s on Sentry would make
        // it measurably slower than that answer. The server is long-running,
        // so the queued warning is still delivered.
        if (suppressed) return
        await Sentry.flush(2000)
        throw error
    }
}
