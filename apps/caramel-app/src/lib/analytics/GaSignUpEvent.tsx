'use client'
// Sends the GA4 `sign_up` the server marked for this browser (gaSignUp.ts).
// Rendered by providers.tsx ONLY when a GA measurement id is configured, next
// to the GA scripts, so without GA it does not exist at all.
//
// Checked on every page (email sign-up lands on /verify with a full load, the
// Google / Apple callback redirects to a full load; a client-side navigation
// is covered by the pathname dependency). The GA init script runs after
// hydration, so a pending sign-up found before `window.gtag` exists is retried
// for a few seconds; if GA never comes up (script blocked), the cookie is left
// to expire and nothing is sent.
import { flushPendingGaSignUp } from '@/lib/analytics/gaSignUp'
import { usePathname } from 'next/navigation'
import { useEffect } from 'react'

export const GA_SIGN_UP_RETRY_MS = 500
export const GA_SIGN_UP_MAX_RETRIES = 20

export default function GaSignUpEvent() {
    const pathname = usePathname()
    useEffect(() => {
        if (flushPendingGaSignUp() !== 'waiting') return
        let retries = 0
        const timer = window.setInterval(() => {
            retries += 1
            if (
                flushPendingGaSignUp() !== 'waiting' ||
                retries >= GA_SIGN_UP_MAX_RETRIES
            ) {
                window.clearInterval(timer)
            }
        }, GA_SIGN_UP_RETRY_MS)
        return () => window.clearInterval(timer)
    }, [pathname])
    return null
}
