'use client'

import { promptSupportOnFailure } from '@/lib/feedback/promptSupportOnFailure'
import {
    DEPLOY_GAP_MESSAGE,
    postJsonThroughDeploy,
} from '@/lib/postThroughDeploy'
import { isValidUrl } from '@/lib/urlHelper'
import { usePageIsReady } from '@/lib/usePageIsReady'
import * as Sentry from '@sentry/nextjs'
import { motion } from 'framer-motion'
import { useState } from 'react'
import { toast } from 'sonner'

export default function SuggestionForm({
    initialValue,
    resetValue,
}: {
    initialValue: string
    /** Clears the caller's search after a send; the store page has none. */
    resetValue?: () => void
}) {
    const pageIsReady = usePageIsReady()
    const [url, setUrl] = useState(initialValue)
    // Optional "tell me when it's supported" contact. Sent ONLY when filled in;
    // a signed-in visitor's session email overrides it server-side, so this is
    // the anonymous visitor's one way of being answered.
    const [email, setEmail] = useState('')
    const [loading, setLoading] = useState(false)

    const submit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!url.trim()) return
        if (!isValidUrl(url)) {
            toast.warning('Please enter the store’s website, like store.com.')
            return
        }
        setLoading(true)
        try {
            const res = await postJsonThroughDeploy(
                '/api/sites/suggest',
                email.trim() ? { url, email: email.trim() } : { url },
                {
                    onGap: report =>
                        Sentry.captureMessage(
                            report.recovered
                                ? 'Site suggestion rode out a deploy gap'
                                : 'Site suggestion not sent: deploy gap outlasted the retries',
                            { level: 'warning', extra: { ...report } },
                        ),
                },
            )
            if (!res) {
                // Nothing reached Caramel (a deploy was swapping it). Keep
                // what was typed; the input was fine.
                toast.error(DEPLOY_GAP_MESSAGE)
                setLoading(false)
                return
            }
            if (!res.ok) {
                // The server refused the INPUT (a host that is not a store, a
                // malformed email) — not a failure to send, so no support
                // prompt and no reset: keep what was typed so it can be fixed.
                const { error } = (await res.json().catch(() => ({}))) as {
                    error?: string
                }
                toast.warning(
                    error ??
                        'Please enter a store URL (e.g. https://store.com)',
                )
                setLoading(false)
                return
            }
            toast.success(
                email.trim()
                    ? `Thanks! We’ll email ${email.trim()} once ${url} is supported`
                    : `Thanks! We’ll look into supporting ${url} soon`,
            )
        } catch (err) {
            toast.error('Failed to send suggestion. Please try again later.')
            console.error(err)
            // A blocked, user-visible action → offer the feedback prompt
            // (rate-limited to once per session by reportUserVisibleFailure).
            promptSupportOnFailure({
                error: err,
                operation: 'site_suggestion_submit',
            })
        }
        resetValue?.()
        setLoading(false)
    }

    return (
        <form
            method="post"
            onSubmit={submit}
            className="border-caramel/20 from-caramel/5 to-caramel/5 dark:border-caramel/30 dark:from-caramel/10 dark:to-caramel/10 flex w-full flex-col items-center gap-6 rounded-3xl border bg-gradient-to-br via-orange-50/20 p-8 shadow-md sm:p-6 dark:via-orange-900/10"
        >
            <p className="text-center leading-relaxed text-gray-700 dark:text-gray-300">
                We don’t support that store yet. Let us know and we’ll look into
                it.
            </p>
            <input
                // Not type "url": the browser would refuse `store.com`, which
                // the form accepts.
                type="text"
                inputMode="url"
                autoCapitalize="none"
                value={url}
                onChange={e => setUrl(e.target.value)}
                placeholder="https://example.com"
                aria-label="Store URL"
                className="border-caramel/30 focus:border-caramel dark:bg-darkSurface w-full rounded-full border-2 bg-white px-6 py-3 text-center placeholder-gray-400 shadow-sm outline-none transition-all dark:text-white dark:placeholder-gray-500 dark:focus:border-orange-400"
            />
            <input
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@example.com (optional — we’ll email you when it’s supported)"
                aria-label="Email me when this store is supported (optional)"
                className="border-caramel/30 focus:border-caramel dark:bg-darkSurface w-full rounded-full border-2 bg-white px-6 py-3 text-center placeholder-gray-400 shadow-sm outline-none transition-all dark:text-white dark:placeholder-gray-500 dark:focus:border-orange-400"
            />
            <motion.button
                type="submit"
                disabled={loading || !pageIsReady}
                whileTap={{ scale: 0.95 }}
                className="from-caramel focus-visible:ring-caramel dark:focus-visible:ring-offset-darkBg max-w-full truncate rounded-full bg-gradient-to-r to-orange-600 px-8 py-3 font-semibold text-white shadow transition-all hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-70"
            >
                {loading ? (
                    'Sending…'
                ) : url.trim() ? (
                    <>
                        Request Support for{' '}
                        <span className="font-bold">{url}</span>
                    </>
                ) : (
                    'Request Support'
                )}
            </motion.button>
        </form>
    )
}
