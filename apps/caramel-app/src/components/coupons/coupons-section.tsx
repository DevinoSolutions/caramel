'use client'

import InstallSurfaceGate from '@/components/growth/InstallSurfaceGate'
import Loader from '@/components/Loader'
import { trackGrowthEvent } from '@/lib/analytics/growthEvents'
import { isCodesOnlyStore } from '@/lib/codesOnlyStores'
import { promptSupportOnFailure } from '@/lib/feedback/promptSupportOnFailure'
import { provenLead } from '@/lib/relativeTime'
import { COUPONS_BODY } from '@/lib/seo/guidePageCopy'
import { storeLogoUrl } from '@/lib/storeLogo'
import type { Coupon, CouponFilters } from '@/types/coupon'
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline'
import { AnimatePresence, motion } from 'framer-motion'
import Image from 'next/image'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FaChrome, FaEdge, FaFirefox, FaSafari } from 'react-icons/fa'
import InfiniteScroll from 'react-infinite-scroll-component'
import { toast } from 'sonner'
import CouponCard from './coupon-card'
import CouponFiltersComponent from './coupon-filters'
import CouponsInstallStrip from './CouponsInstallStrip'
import FailingCodesDisclosure from './FailingCodesDisclosure'
// Tabs temporarily hidden until backed by data
// import CouponTabs from './coupon-tabs'

interface CouponsSectionProps {
    defaultFilters?: Partial<CouponFilters>
    initialCoupons?: Coupon[]
    initialTotal?: number
    disableInitialFetch?: boolean
    heroTitle?: string
    heroSubtitle?: string
    /** Optional control rendered under the hero subtitle — the store page's
     * "follow this store" star. A SLOT rather than a prop the section knows
     * about, so this shared component stays ignorant of accounts and favorites.
     *
     * Omitting it renders NOTHING extra: /coupons (a visual-regression
     * baseline) passes no slot and its DOM is byte-identical to before. Only
     * /coupons/[store], which has no baseline, fills it. */
    heroAction?: React.ReactNode
    /** Optional server-rendered note under the hero (T-7856 store-intent
     *  pilot). Omitted -> renders nothing, like heroAction. */
    heroNote?: React.ReactNode
    /** Codes per page: the server-rendered first page and every "load more"
     *  fetch. MUST equal the number of `initialCoupons` the server rendered,
     *  or page 2's offset re-lists or skips rows. /coupons keeps the default
     *  (a visual-regression baseline); the store page renders more (see
     *  STORE_PAGE_SIZE there). */
    pageSize?: number
    /** The server's clock (ms) when it rendered this page. Every card's
     *  "Worked 3h ago" / "Reported not working 11h ago" line is computed from
     *  it, never from the browser's own clock: a visitor whose clock is off by
     *  an hour got different text than the server HTML and a React hydration
     *  error (CARAMEL-18). */
    renderedAt: number
    /** Store context for the zero-codes empty state. Passed ONLY where the page
     *  renders the "Add a code" form (a known store): the empty state then says
     *  how to add a code and links to `href` (the form's `#add-code` anchor).
     *  Omitted (/coupons, unknown stores) -> the generic "No coupons found". */
    addCode?: { storeName: string; href: string }
    /** Store page: show the code that last worked in the shop above the install
     *  strip and the filters, so it is on the first screen (T-30031). It leaves
     *  the list below, so no code stands on the page twice. */
    leadWithProven?: boolean
}

// How often the relative-time lines move on while the page stays open.
const CLOCK_TICK_MS = 60 * 1000

const DEFAULT_PAGE_SIZE = COUPONS_BODY.pageSize

export default function CouponsSection({
    defaultFilters,
    initialCoupons,
    initialTotal,
    disableInitialFetch = false,
    heroTitle = 'All Coupons',
    heroSubtitle = 'Browse coupon codes, promo codes, and offers.',
    heroAction,
    heroNote,
    pageSize = DEFAULT_PAGE_SIZE,
    renderedAt,
    addCode,
    leadWithProven = false,
}: CouponsSectionProps) {
    // The server's render time until the page has hydrated, so the first
    // client render matches the server HTML exactly. After that it keeps
    // ticking on the server's clock: the browser's clock is read only for the
    // time elapsed since mount, so a wrong clock cannot shift the labels.
    const [now, setNow] = useState(renderedAt)
    useEffect(() => {
        const mountedAt = Date.now()
        const id = setInterval(() => {
            setNow(renderedAt + (Date.now() - mountedAt))
        }, CLOCK_TICK_MS)
        return () => clearInterval(id)
    }, [renderedAt])
    const ITEMS_PER_PAGE = pageSize
    const MIN_LOADING_DELAY_MS = 350

    const initialFiltersState: CouponFilters = {
        search: '',
        site: '',
        type: 'all',
        ...defaultFilters,
    }

    const hasPrefetched = Array.isArray(initialCoupons)
    const initialHasMore =
        hasPrefetched && typeof initialTotal === 'number'
            ? (initialCoupons?.length || 0) < initialTotal
            : hasPrefetched
              ? (initialCoupons?.length || 0) >= ITEMS_PER_PAGE
              : true

    const [coupons, setCoupons] = useState<Coupon[]>(initialCoupons || [])
    const [loading, setLoading] = useState(!hasPrefetched)
    const [hasMore, setHasMore] = useState(initialHasMore)
    const [page, setPage] = useState(1)
    const [isLoadingMore, setIsLoadingMore] = useState(false)
    const [filters, setFilters] = useState<CouponFilters>(initialFiltersState)
    const [storeOptions, setStoreOptions] = useState<string[]>([])
    const [discountOptions, setDiscountOptions] = useState<string[]>([])
    const couponsLengthRef = useRef(initialCoupons?.length || 0)
    const initialFetchDone = useRef(disableInitialFetch)
    const lastFetchedFiltersRef = useRef(JSON.stringify(initialFiltersState))
    const sentinelRef = useRef<HTMLDivElement | null>(null)

    const storeDomain = (defaultFilters?.site || filters.site || '').trim()
    const storeLogo = storeDomain ? storeLogoUrl(storeDomain) : '/full-logo.png'
    const codesOnly = isCodesOnlyStore(storeDomain)
    const sidebarTitle = storeDomain || 'Caramel'
    const sidebarDescription = storeDomain
        ? codesOnly
            ? `Coupon codes for ${storeDomain}. They only work for specific products, so copy the one that matches your item.`
            : `Save at ${storeDomain} with coupon codes. The Caramel extension tries them for you at checkout.`
        : COUPONS_BODY.sidebarDescription

    useEffect(() => {
        couponsLengthRef.current = coupons.length
    }, [coupons.length])

    // Codes shoppers keep reporting as not working (coupons.ts keepsFailing,
    // flagged server-side) are collapsed behind a disclosure at the END of a
    // STORE's list instead of mixed into it (DESIGN.md §2(q)). Every list is
    // ordered so they come last (couponsRepo storeRankingOrderSql); only a
    // store's list collapses them.
    //
    // The collapsed codes loaded so far are ALWAYS rendered (inside the
    // disclosure's hidden region, so they are in the server HTML too); while more
    // pages remain its count reads "N+", exact once the last page is in. "Load
    // more" runs off the unchanged `coupons`/`hasMore` state.
    //
    // Deduped by id first (first occurrence wins): the order depends on signals
    // that can change between two page fetches, so a row can come back on page 2
    // after page 1 already had it. That would duplicate a card and a React key.
    const groupFailing = filters.site.trim() !== ''
    // Zero codes AND nothing filtered out: the store simply has none, so say
    // how to add one. A search/type filter that matches nothing keeps the
    // "adjust your filters" text. The site filter is the store itself.
    const showAddCodeEmpty =
        Boolean(addCode) &&
        filters.search.trim() === '' &&
        filters.type === 'all' &&
        filters.site.trim() === (defaultFilters?.site ?? '').trim()
    const { mainCoupons, failingCoupons } = useMemo(() => {
        const seen = new Set<string>()
        const unique = coupons.filter(coupon => {
            if (seen.has(coupon.id)) return false
            seen.add(coupon.id)
            return true
        })
        if (!groupFailing) {
            return { mainCoupons: unique, failingCoupons: [] as Coupon[] }
        }
        return {
            mainCoupons: unique.filter(coupon => !coupon.keepsFailing),
            failingCoupons: unique.filter(coupon => coupon.keepsFailing),
        }
    }, [coupons, groupFailing])

    // Prefetch filter metadata (stores and discount types)
    useEffect(() => {
        const loadFiltersMeta = async () => {
            try {
                const res = await fetch(
                    '/api/coupons/filters?includeSites=true',
                )
                if (!res.ok) throw new Error('Failed to load filter options')
                const data = await res.json()
                if (Array.isArray(data.sites)) {
                    setStoreOptions(data.sites)
                }
                if (Array.isArray(data.discountTypes)) {
                    setDiscountOptions(data.discountTypes)
                }
            } catch (err) {
                console.error('Failed to load filter metadata:', err)
            }
        }
        loadFiltersMeta()
    }, [])

    const fetchCoupons = useCallback(
        async (pageNum: number, reset = false) => {
            const startedAt = Date.now()
            if (reset) {
                setLoading(true)
            }

            try {
                const params = new URLSearchParams({
                    page: pageNum.toString(),
                    limit: ITEMS_PER_PAGE.toString(),
                })

                if (filters.search.trim()) {
                    params.set('search', filters.search.trim())
                }
                if (filters.site.trim()) {
                    params.set('site', filters.site.trim())
                }
                if (filters.type !== 'all') {
                    params.set('type', filters.type)
                }

                const res = await fetch(`/api/coupons?${params}`)
                if (!res.ok) {
                    throw new Error(`Request failed with status ${res.status}`)
                }

                const data = await res.json()
                const incomingCoupons: Coupon[] = data.coupons || []
                const hasMoreFromApi =
                    typeof data.hasMore === 'boolean' ? data.hasMore : undefined
                const totalFromApi =
                    typeof data.total === 'number' ? data.total : undefined
                const previousCount = couponsLengthRef.current

                const nextHasMore =
                    hasMoreFromApi ??
                    (typeof totalFromApi === 'number'
                        ? pageNum * ITEMS_PER_PAGE < totalFromApi
                        : incomingCoupons.length === ITEMS_PER_PAGE)
                const nextCount = reset
                    ? incomingCoupons.length
                    : incomingCoupons.length + previousCount

                if (incomingCoupons.length > 0) {
                    setCoupons(prev =>
                        reset ? incomingCoupons : [...prev, ...incomingCoupons],
                    )
                    couponsLengthRef.current = nextCount
                    setHasMore(nextHasMore)
                } else {
                    setHasMore(false)
                    if (reset) {
                        couponsLengthRef.current = 0
                    }
                }
            } catch (err) {
                toast.error('Failed to load coupons')
                console.error('Failed to load coupons:', err)
                setHasMore(false)
                // A blocked, user-visible action → offer the feedback prompt
                // (Sentry + PostHog once per session; rate-limited internally).
                promptSupportOnFailure({
                    error: err,
                    operation: 'coupons_fetch',
                })
            } finally {
                const wrapUp = () => {
                    setIsLoadingMore(false)
                    if (reset) {
                        setLoading(false)
                    }
                }
                const elapsed = Date.now() - startedAt
                const remaining =
                    !reset && elapsed < MIN_LOADING_DELAY_MS
                        ? MIN_LOADING_DELAY_MS - elapsed
                        : 0
                if (remaining > 0) {
                    setTimeout(wrapUp, remaining)
                } else {
                    wrapUp()
                }
            }
        },
        [filters, ITEMS_PER_PAGE],
    )

    // Trigger fetch when filters change. Keyed on the last-FETCHED filter
    // values, not effect timing: on an SSR page (disableInitialFetch +
    // initialCoupons) this effect used to refire on hydration mount and wipe
    // the server-rendered list with a loader + duplicate /api/coupons fetch.
    // The ref starts at the initial filter state — already satisfied by the
    // server render (or by the initial-fetch effect below) — so the effect
    // fetches exactly when the filters differ from what's on screen, and a
    // StrictMode double-invoke sees the ref already updated and no-ops.
    useEffect(() => {
        const filtersJson = JSON.stringify(filters)
        if (filtersJson === lastFetchedFiltersRef.current) return
        lastFetchedFiltersRef.current = filtersJson
        setPage(1)
        setCoupons([])
        setHasMore(true)
        setLoading(true)
        fetchCoupons(1, true)
    }, [filters, fetchCoupons])

    // Initial fetch (guarded to avoid React StrictMode double-invoke)
    useEffect(() => {
        if (initialFetchDone.current) return
        initialFetchDone.current = true
        setLoading(true)
        setPage(1)
        setCoupons([])
        setHasMore(true)
        fetchCoupons(1, true)
    }, [fetchCoupons])

    const loadMore = useCallback(() => {
        if (!hasMore || isLoadingMore || loading) {
            return
        }

        const nextPage = page + 1
        setIsLoadingMore(true)
        setPage(nextPage)

        fetchCoupons(nextPage, false)
    }, [fetchCoupons, hasMore, isLoadingMore, loading, page])

    const handleNext = useCallback(() => {
        loadMore()
    }, [hasMore, isLoadingMore, loading, loadMore, page])

    // List reset + refetch live in the filter effect above (keyed on the
    // last-fetched values) — clearing here too would blank the list even when
    // a re-selected value changes nothing.
    const handleFilterChange = (newFilters: Partial<CouponFilters>) => {
        setFilters(prev => ({ ...prev, ...newFilters }))
    }

    // IntersectionObserver fallback to trigger loadMore when the sentinel hits the viewport
    useEffect(() => {
        const target = sentinelRef.current
        if (!target) return

        const observer = new IntersectionObserver(
            entries => {
                entries.forEach(entry => {
                    if (entry.isIntersecting) {
                        loadMore()
                    }
                })
            },
            { rootMargin: '200px 0px' },
        )

        observer.observe(target)
        return () => observer.disconnect()
    }, [loadMore])

    // Only on the untouched list: once the shopper searches or filters, the
    // results are what they asked for, and nothing else stands above them.
    const lead =
        leadWithProven &&
        filters.search === '' &&
        filters.type === 'all' &&
        filters.site === (defaultFilters?.site ?? '')
            ? provenLead(mainCoupons, now)
            : null
    const listedCoupons = lead
        ? mainCoupons.filter(coupon => coupon.id !== lead.id)
        : mainCoupons

    return (
        <div className="mx-auto w-full max-w-7xl">
            {/* globals.css .hero-enter: a framer-motion
                `initial={{ opacity: 0 }}` ships as style="opacity:0" in the
                server HTML, so this text could not paint (and could not be
                the LCP) until hydration — mobile LCP 4.7-8.6 s. CSS,
                transform only, paints on the first frame. */}
            <div className="hero-enter mb-8 text-center">
                <h1 className="from-caramel dark:to-caramel mb-3 bg-gradient-to-r to-orange-600 bg-clip-text pb-1 text-5xl font-extrabold text-transparent sm:text-3xl md:text-4xl dark:from-orange-400">
                    {heroTitle}
                </h1>
                {heroSubtitle ? (
                    <p className="mx-auto max-w-2xl text-gray-600 dark:text-gray-300">
                        {heroSubtitle}
                    </p>
                ) : null}
                {heroAction ?? null}
                {heroNote ?? null}
            </div>

            <div className="flex gap-8 md:flex-col">
                {/* Main Content */}
                <div className="flex-1">
                    {/* Tabs removed until we have distinct categories backed by data */}

                    {lead && (
                        <section
                            aria-label="Latest proven code"
                            data-testid="proven-lead"
                            className="mb-6"
                        >
                            {/* initial={false}: the server sends the card visible,
                                never with opacity 0 until the scripts run. */}
                            <AnimatePresence initial={false}>
                                <CouponCard
                                    key={lead.id}
                                    coupon={lead}
                                    index={0}
                                    now={now}
                                />
                            </AnimatePresence>
                        </section>
                    )}

                    <CouponsInstallStrip codesOnly={codesOnly} />

                    <CouponFiltersComponent
                        filters={filters}
                        onChange={handleFilterChange}
                        storeOptions={storeOptions}
                        discountOptions={discountOptions}
                        onClearAll={() => {
                            // If a store filter is set via defaultFilters (store page), clearing should send back to all coupons
                            if (defaultFilters?.site) {
                                window.location.href = '/coupons'
                            }
                        }}
                    />

                    {loading && coupons.length === 0 ? (
                        <div className="flex min-h-[400px] items-center justify-center">
                            <Loader label="Loading coupons..." />
                        </div>
                    ) : coupons.length === 0 ? (
                        <motion.div
                            // Server-rendered for a store with no coupons:
                            // never opacity 0 in the HTML (see the header note).
                            initial={false}
                            animate={{ opacity: 1 }}
                            className="border-caramel/25 dark:border-caramel/30 dark:bg-darkSurface flex min-h-[400px] flex-col items-center justify-center rounded-3xl border-2 border-dashed bg-white p-12 text-center shadow-sm"
                        >
                            <div className="bg-caramel/10 dark:bg-caramel/20 mb-6 flex h-16 w-16 items-center justify-center rounded-2xl text-3xl">
                                <MagnifyingGlassIcon className="text-caramel h-8 w-8" />
                            </div>
                            <p className="from-caramel mb-2 bg-gradient-to-r to-orange-600 bg-clip-text text-3xl font-bold text-transparent sm:text-2xl">
                                {showAddCodeEmpty && addCode
                                    ? `No codes for ${addCode.storeName} yet`
                                    : COUPONS_BODY.emptyHeading}
                            </p>
                            <p className="text-gray-600 dark:text-gray-400">
                                {showAddCodeEmpty
                                    ? COUPONS_BODY.noCodesBody
                                    : COUPONS_BODY.emptyBody}
                            </p>
                            {showAddCodeEmpty && addCode ? (
                                <a
                                    href={addCode.href}
                                    className="bg-caramel focus-visible:ring-caramel mt-6 inline-flex rounded-full px-6 py-2.5 font-semibold text-white shadow-sm hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                                >
                                    {COUPONS_BODY.noCodesCta}
                                </a>
                            ) : null}
                        </motion.div>
                    ) : (
                        <InfiniteScroll
                            key={JSON.stringify(filters)}
                            dataLength={coupons.length}
                            next={handleNext}
                            hasMore={hasMore}
                            style={{ overflow: 'visible' }}
                            scrollThreshold={0.95}
                            loader={
                                <div className="flex justify-center py-8">
                                    <Loader label="Loading more coupons..." />
                                </div>
                            }
                            endMessage={
                                <motion.div
                                    // Server-rendered when every coupon fits
                                    // the first page: start at rest.
                                    initial={false}
                                    animate={{ opacity: 1 }}
                                    className="from-caramel mt-8 rounded-3xl bg-gradient-to-r to-orange-600 p-8 text-center text-white shadow-xl"
                                >
                                    <p className="text-lg font-semibold">
                                        {COUPONS_BODY.endHeading}
                                    </p>
                                    <p className="mt-2 text-sm opacity-90">
                                        {COUPONS_BODY.endBody}
                                    </p>
                                </motion.div>
                            }
                        >
                            <div className="space-y-4 pb-12">
                                {/* initial={false}: the server-rendered
                                    cards must not ship at opacity 0 (see the
                                    header note above); cards appended by
                                    infinite scroll still animate in. */}
                                <AnimatePresence
                                    mode="popLayout"
                                    initial={false}
                                >
                                    {listedCoupons.map((coupon, index) => (
                                        <CouponCard
                                            key={`${coupon.id}-${index}`}
                                            coupon={coupon}
                                            index={index}
                                            now={now}
                                            showStore={!groupFailing}
                                        />
                                    ))}
                                </AnimatePresence>
                            </div>
                            <FailingCodesDisclosure
                                coupons={failingCoupons}
                                startIndex={mainCoupons.length}
                                now={now}
                                moreToLoad={hasMore}
                                allFlagged={
                                    !hasMore && mainCoupons.length === 0
                                }
                            />
                            {isLoadingMore && hasMore ? (
                                <div className="flex justify-center py-6">
                                    <Loader label="Loading more coupons..." />
                                </div>
                            ) : null}
                            <div ref={sentinelRef} className="h-px w-full" />
                        </InfiniteScroll>
                    )}
                </div>

                {/* Sidebar */}
                <aside className="w-80 space-y-4 md:w-full">
                    <div className="dark:bg-darkSurface rounded-2xl border border-gray-100 bg-white p-6 shadow-lg dark:border-white/10">
                        <div className="mb-4 flex items-center justify-center">
                            <Image
                                src={storeLogo}
                                alt={`${sidebarTitle} logo`}
                                width={storeDomain ? 56 : 200}
                                height={storeDomain ? 56 : 80}
                                className={
                                    storeDomain
                                        ? 'h-14 w-14 rounded-md'
                                        : 'h-auto w-auto max-w-[180px]'
                                }
                                priority
                            />
                        </div>
                        {storeDomain ? (
                            <p className="text-center text-sm font-semibold text-gray-800 dark:text-gray-100">
                                {sidebarTitle}
                            </p>
                        ) : null}
                        <p className="mt-2 text-center text-sm text-gray-600 dark:text-gray-300">
                            {sidebarDescription}
                        </p>
                    </div>

                    <InstallSurfaceGate>
                        <div className="dark:bg-darkSurface rounded-2xl border border-gray-100 bg-white p-6 shadow-lg dark:border-white/10">
                            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                                {COUPONS_BODY.browserHeading}
                            </p>
                            <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
                                {COUPONS_BODY.browserBody}
                            </p>
                            <div className="mt-3 grid grid-cols-2 gap-2 text-sm font-medium text-gray-800 dark:text-gray-100">
                                {[
                                    {
                                        ...COUPONS_BODY.browsers[0],
                                        icon: <FaChrome />,
                                        available: true,
                                    },
                                    {
                                        ...COUPONS_BODY.browsers[1],
                                        icon: <FaSafari />,
                                        available: true,
                                    },
                                    {
                                        ...COUPONS_BODY.browsers[2],
                                        icon: <FaFirefox />,
                                        available: true,
                                    },
                                    {
                                        ...COUPONS_BODY.browsers[3],
                                        icon: <FaEdge />,
                                        available: true,
                                    },
                                ].map(browser => (
                                    <a
                                        key={browser.name}
                                        href={browser.href}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={() =>
                                            trackGrowthEvent(
                                                'install_cta_click',
                                                {
                                                    store: browser.name.toLowerCase(),
                                                    placement:
                                                        'coupons_section',
                                                },
                                            )
                                        }
                                        className="focus-visible:ring-caramel dark:focus-visible:ring-offset-darkSurface inline-flex items-center gap-2 rounded-full bg-gray-50 px-6 py-3 text-center shadow-sm transition hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:bg-white/5 dark:hover:bg-white/10"
                                    >
                                        {browser.icon}
                                        {browser.name}
                                    </a>
                                ))}
                            </div>
                        </div>
                    </InstallSurfaceGate>

                    <div className="dark:bg-darkSurface rounded-2xl border border-gray-100 bg-white p-6 shadow-lg dark:border-white/10">
                        <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">
                            {COUPONS_BODY.supportedHeading}
                        </p>
                        <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
                            {COUPONS_BODY.supportedBody}
                        </p>
                        <Link
                            href="/supported-stores"
                            className="from-caramel focus-visible:ring-caramel dark:focus-visible:ring-offset-darkSurface mt-4 inline-flex items-center justify-center rounded-full bg-gradient-to-r to-orange-600 px-4 py-2 text-xs font-semibold text-white shadow-md transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                        >
                            {COUPONS_BODY.supportedLink}
                        </Link>
                    </div>
                </aside>
            </div>
        </div>
    )
}
