'use client'

import AuthCard from '@/components/auth/AuthCard'
import {
    inputClasses,
    labelClasses,
    linkClasses,
    primaryButtonClasses,
} from '@/components/auth/authStyles'
import { authClient } from '@/lib/auth/client'
import { verifiedReturnUrl } from '@/lib/auth/safeReturnPath'
import { readVerificationAddress } from '@/lib/auth/verificationAddress'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

export default function VerifyPageClient({
    signup,
    returnPath = '/',
}: {
    signup?: string
    returnPath?: string
}) {
    const [email, setEmail] = useState('')
    const [mailedTo, setMailedTo] = useState('')
    const [resendingEmail, setResendingEmail] = useState(false)
    const isNewSignup = signup === 'success'
    const loginHref =
        returnPath !== '/'
            ? `/login?next=${encodeURIComponent(returnPath)}`
            : '/login'

    useEffect(() => {
        const address = readVerificationAddress()
        setMailedTo(address)
        setEmail(typed => typed || address)
    }, [])

    useEffect(() => {
        // Small delay to ensure Toaster is ready
        const timer = setTimeout(() => {
            if (signup === 'success') {
                toast.success('Almost done. Please check your email.', {
                    duration: 6000,
                })
            }
        }, 100)

        return () => clearTimeout(timer)
    }, [signup])

    const handleResendVerification = async () => {
        if (!email) {
            toast.error('Please enter your email address')
            return
        }

        setResendingEmail(true)
        try {
            const result = await authClient.sendVerificationEmail({
                email: email.trim().toLowerCase(),
                callbackURL: verifiedReturnUrl(returnPath),
            })
            // The Better Auth client RETURNS { error } instead of throwing, so
            // the try/catch alone never saw a failure: every call reported
            // "Verification email sent!" including the ones that did not send.
            // That is precisely the failure mode the 2026-08-08 cutover hid on
            // the server side, repeated on the client.
            if (result?.error) {
                toast.error(
                    'Failed to send verification email. Please try again.',
                )
                return
            }
            // The server answers the same for an address that is already
            // verified or unknown, and sends nothing then. So this cannot
            // promise a mail.
            toast.success(
                'If this email still needs verifying, a new link is on its way. Check your spam folder too.',
                { duration: 5000 },
            )
        } catch {
            toast.error('Failed to send verification email. Please try again.')
        } finally {
            setResendingEmail(false)
        }
    }

    return (
        <AuthCard
            title="Verify your email"
            subtitle={
                isNewSignup ? (
                    <>
                        If{' '}
                        {mailedTo ? (
                            <strong className="ph-sensitive break-words font-semibold text-gray-900 dark:text-white">
                                {mailedTo}
                            </strong>
                        ) : (
                            'this email'
                        )}{' '}
                        is new to Caramel, a verification link is on its way.
                        Didn&apos;t get it? Look in your spam folder first, then
                        send another one below.
                    </>
                ) : (
                    'Please verify your email address to continue. Enter your email below to receive a new verification link.'
                )
            }
            footer={
                <p className="text-center text-sm text-gray-600 dark:text-gray-400">
                    {isNewSignup
                        ? 'Already have an account with this email? No link is sent then.'
                        : 'Already verified?'}{' '}
                    <Link className={linkClasses} href={loginHref}>
                        Sign in
                    </Link>
                    {isNewSignup && (
                        <>
                            {' or '}
                            <Link
                                className={linkClasses}
                                href="/forgot-password"
                            >
                                reset your password
                            </Link>
                        </>
                    )}
                </p>
            }
        >
            <div className="space-y-5">
                <div>
                    <label htmlFor="verify-email" className={labelClasses}>
                        Email
                    </label>
                    <input
                        id="verify-email"
                        type="email"
                        required
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={event => setEmail(event.target.value)}
                        className={inputClasses}
                    />
                </div>
                <button
                    type="button"
                    onClick={handleResendVerification}
                    disabled={resendingEmail}
                    className={primaryButtonClasses}
                >
                    {resendingEmail
                        ? 'Sending…'
                        : isNewSignup
                          ? 'Send another email'
                          : 'Send verification email'}
                </button>
            </div>
        </AuthCard>
    )
}
