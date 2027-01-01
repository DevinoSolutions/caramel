'use client'

import InstallCallout from '@/components/growth/InstallCallout'
import Loader from '@/components/Loader'
import { STORE_REQUEST_PATH } from '@/lib/seo/storeRequestGuide'
import { isValidUrl } from '@/lib/urlHelper'
import { AnimatePresence, motion } from 'framer-motion'
import debounce from 'lodash.debounce'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import RecentlyAddedSection, {
    type RecentlyAddedStore,
} from './recently-added-section'
import SiteCard from './site-card'
import SuggestionForm from './suggestion-form'

export default function SearchSection({
    initialTopSites,
    recentlyAddedStores,
}: {
    /** Server-rendered "Top Supported Websites" (SEO) — same read as /api/sites/top-sites. */
    initialTopSites: string[]
    /** Server-rendered "Recently added" strip — newest supported stores, freshness labels already formatted. */
    recentlyAddedStores: RecentlyAddedStore[]
}) {
    const [query, setQuery] = useState('')
    const [sites, setSites] = useState<string[]>([])
    // No mount-time fetch: the /supported-stores server component passes the
    // top sites down so they are already in the server-rendered HTML.
    const topSites = initialTopSites
    const [loading, setLoading] = useState(false)
    const [searched, setSearched] = useState(false)
    const [failed, setFailed] = useState(false)
    // Only the newest search may answer: a slow earlier reply must not replace
    // it, nor land in a box that has been cleared since.
    const latestSearch = useRef(0)

    const runSearch = async (q: string) => {
        const thisSearch = ++latestSearch.current
        let found: string[] = []
        let searchFailed = false
        setLoading(true)
        try {
            setSites([])
            const res = await fetch('/api/sites/search-supported', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ query: q }),
            })
            if (!res.ok) throw new Error(`search answered ${res.status}`)
            const data = await res.json()
            found = data.sites || []
        } catch (err) {
            // A failed search says nothing about the store, so it must not end
            // in "We don't support that store yet".
            searchFailed = true
            console.error('[search-supported-sites]', err)
        }
        if (thisSearch !== latestSearch.current) return
        setSites(found)
        setFailed(searchFailed)
        setLoading(false)
        setSearched(true)
    }

    const debouncedSearch = useRef(debounce(runSearch, 400)).current
    useEffect(() => () => debouncedSearch.cancel(), [debouncedSearch])

    useEffect(() => {
        // Any edit makes an unanswered earlier search stale.
        latestSearch.current++
        // The API answers nothing for a one-character term (T-6226), so the
        // box stays idle until there are two characters to look up.
        if (query.trim().length < 2) {
            // A search queued for an earlier, longer value must not land on
            // top of the idle state.
            debouncedSearch.cancel()
            setLoading(false)
            setSites([])
            setSearched(false)
        } else {
            debouncedSearch(query)
        }
    }, [query, debouncedSearch])

    /* ui ------------------------------------------------------ */
    return (
        <>
            <section className="mx-auto w-full max-w-3xl px-4 sm:px-6">
                {/* globals.css .hero-enter: a framer-motion
                `initial={{ opacity: 0 }}` ships as style="opacity:0" in the
                server HTML, so this text could not paint (and could not be
                the LCP) until hydration — mobile LCP 4.7-8.6 s. CSS,
                transform only, paints on the first frame. */}
                <h1 className="hero-enter from-caramel dark:to-caramel mb-10 bg-gradient-to-r to-orange-600 bg-clip-text text-center text-4xl font-extrabold text-transparent md:text-3xl dark:from-orange-400">
                    Is your favourite store supported?
                </h1>

                <input
                    // Not type/inputMode "url": the iPhone's URL keyboard has
                    // no space bar, and shoppers type names like "Best Buy".
                    type="text"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder="Store name or website"
                    aria-label="Search for a supported store"
                    className="border-caramel/30 focus:border-caramel dark:bg-darkSurface w-full rounded-full border-2 bg-white px-6 py-4 text-lg placeholder-gray-400 shadow-md outline-none transition-all focus:shadow-lg sm:text-base dark:text-white dark:placeholder-gray-500 dark:focus:border-orange-400"
                />

                {/* The request form opens only after a search that finds nothing;
                    "Request a Store" links here, so this line says how. */}
                <p className="mt-3 text-center text-sm text-gray-600 dark:text-gray-300">
                    Not on the list? Search for the store first, then you can
                    ask us to add it.{' '}
                    <Link
                        href={STORE_REQUEST_PATH}
                        className="text-caramel font-semibold hover:underline"
                    >
                        How store requests work
                    </Link>
                    .
                </p>

                <InstallCallout
                    placement="supported_stores"
                    lead="Found your store?"
                    body="The Caramel extension tries the codes for you at checkout. Free and open source."
                />

                {/* loader */}
                <AnimatePresence>
                    {loading && (
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            className="my-14 flex justify-center"
                        >
                            <Loader />
                        </motion.div>
                    )}
                </AnimatePresence>

                {/* results / top sites / suggestion */}
                {!loading && (
                    <motion.div
                        // Server-rendered at rest (no opacity 0 in the HTML);
                        // animates in only when a search re-mounts it.
                        initial={searched ? { opacity: 0, y: 20 } : false}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.4 }}
                        className="mb-10 mt-12 space-y-6"
                    >
                        {sites.length ? (
                            <div className="grid grid-cols-2 gap-6 pb-10 md:grid-cols-1">
                                {sites.map(s => (
                                    <motion.div
                                        key={s}
                                        initial={{ opacity: 0, y: 20 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{
                                            duration: 0.3,
                                            delay: 0,
                                        }}
                                    >
                                        <SiteCard site={s} />
                                    </motion.div>
                                ))}
                            </div>
                        ) : (
                            <>
                                {searched && failed && (
                                    <div
                                        role="alert"
                                        className="border-caramel/20 flex flex-col items-center gap-4 rounded-3xl border p-8 text-center text-gray-700 sm:p-6 dark:text-gray-300"
                                    >
                                        <p>
                                            The search didn’t go through. Please
                                            try again.
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => runSearch(query)}
                                            className="bg-caramel focus-visible:ring-caramel dark:focus-visible:ring-offset-darkBg rounded-full px-8 py-3 font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                                        >
                                            Search again
                                        </button>
                                    </div>
                                )}
                                {searched && !failed && (
                                    <SuggestionForm
                                        resetValue={() => {
                                            setQuery('')
                                            setSites([])
                                            setSearched(false)
                                        }}
                                        initialValue={
                                            isValidUrl(query) ? query : ''
                                        }
                                    />
                                )}{' '}
                                {/* Freshest first: this strip is the proof that
                                    requested stores turn into coverage, so it
                                    sits above the (slower-moving) top-sites
                                    grid. Both live in the no-results branch —
                                    a shopper mid-search wants their answer,
                                    not our news. */}
                                <RecentlyAddedSection
                                    stores={recentlyAddedStores}
                                />
                                {topSites.length > 0 && (
                                    <>
                                        <motion.h2
                                            initial={false}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ duration: 0.3 }}
                                            className="border-caramel/15 mb-10 border-b pb-10 text-center text-2xl font-bold text-gray-800 dark:border-white/10 dark:text-gray-200"
                                        >
                                            🏆 Top Supported Websites
                                        </motion.h2>
                                        <div className="grid grid-cols-2 gap-6 pb-10 md:grid-cols-1">
                                            {topSites.map(s => (
                                                <motion.div
                                                    key={s}
                                                    initial={false}
                                                    animate={{
                                                        opacity: 1,
                                                        y: 0,
                                                    }}
                                                    transition={{
                                                        duration: 0.3,
                                                        delay: 0,
                                                    }}
                                                >
                                                    <SiteCard site={s} />
                                                </motion.div>
                                            ))}
                                        </div>
                                    </>
                                )}
                            </>
                        )}
                    </motion.div>
                )}
            </section>
        </>
    )
}
