import AddCodeForm from '@/components/coupons/AddCodeForm'
import CouponsSection from '@/components/coupons/coupons-section'
import NothingProvenNote from '@/components/coupons/nothing-proven-note'
import PopularStores from '@/components/coupons/popular-stores'
import StoreFavoriteStar from '@/components/coupons/store-favorite-star'
import StoreIntentPilotNote from '@/components/coupons/store-intent-pilot-note'
import StoreNeighbours from '@/components/coupons/store-neighbours'
import SuggestionForm from '@/components/supported-site/suggestion-form'
import { isCodesOnlyStore } from '@/lib/codesOnlyStores'
import { attachSignals } from '@/lib/couponSignals'
import {
    type StoreCouponFacts,
    countStoreCodesWorkedWithinDays,
    findKnownStoreByName,
    isKnownStore,
    listStoreCoupons,
} from '@/lib/couponsRepo'
import { BASE_URL } from '@/lib/env.client'
import { faqPageJsonLd, jsonLdString } from '@/lib/jsonLd'
import { HOW_CARAMEL_PICKS } from '@/lib/marketing/howCaramelPicks'
import {
    COUPONS_OG_CARD_ID,
    ogCardMeta,
    storeOgCardMeta,
} from '@/lib/og/ogCards'
import { buildStoreFaq } from '@/lib/seo/storeFaq'
import { evaluateStorePageIndexability } from '@/lib/seo/storeIndexability'
import {
    WORKED_WINDOW_DAYS,
    buildStoreFreshnessLine,
    storeIntentPilotFor,
} from '@/lib/seo/storeIntentPilot'
import {
    buildStoreDescription,
    buildStoreTitle,
    storeDisplayName,
} from '@/lib/seo/storeMetadata'
import { isUkStoreDomain, resolveStoreDomain } from '@/lib/storeDomain'
import type { Coupon } from '@/types/coupon'
import * as Sentry from '@sentry/nextjs'
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'

// Codes server-rendered on a store page, and CouponsSection's page size for
// "load more" (the two must match: see its `pageSize` prop). Was 5, the
// /coupons listing's page size: the pages that outrank Caramel for "<store>
// promo code" (SimplyCodes, CouponFollow, Knoji, WeThrift) list 20-30 codes
// in their HTML, and five codes was a thin page. 20 rows is one LIMIT on the
// store's index plus one signals lookup, the same two reads as before.
const STORE_PAGE_SIZE = 20
const baseUrl = BASE_URL

function safeDecode(value: string): string {
    try {
        return decodeURIComponent(value)
    } catch {
        return value
    }
}

// Registrable domain via the Public Suffix List. The previous local
// "last two labels" helper turned /coupons/mymemory.co.uk into an indexable
// page for a fictional store called "co.uk", listing another brand's codes
// under the H1 "Best co.uk coupon codes today" — 230 store pages did this.
// Empty string keeps this file's existing "not a store" contract.
function getBaseDomain(raw: string): string {
    return resolveStoreDomain(raw) ?? ''
}

type StoreParams = { store: string }

/**
 * The store a bare NAME in the address means: /coupons/nike is nike.com's page.
 * Until 2026-12-26 it said there were no codes while /coupons/nike.com listed
 * five. Only a store Caramel carries counts, so an unknown name keeps the
 * honest empty page. A failed lookup keeps it too, and tells Sentry.
 */
async function findStoreByName(name: string): Promise<string | null> {
    try {
        return await findKnownStoreByName(name)
    } catch (error) {
        Sentry.captureException(error, {
            tags: { area: 'storePage.findStoreByName' },
        })
        return null
    }
}

const NO_FACTS: StoreCouponFacts = {
    percentOffCodes: 0,
    bestPercentOff: null,
    fixedAmountCodes: 0,
    provenCodes: 0,
    indexabilityCodes: 0,
    lastUpdated: null,
}

// cache(): generateMetadata needs the coupon total too (for the zero-coupon
// noindex below), and React request-level caching makes that share ONE catalog
// read with the page body instead of doubling every store-page query.
const fetchStoreCoupons = cache(async (storeParam: string) => {
    const base = getBaseDomain(storeParam)
    if (!base) {
        return {
            coupons: [] as Coupon[],
            total: 0,
            facts: NO_FACTS,
            base: storeParam,
            hasSupplierRow: false,
        }
    }

    // parseCouponRows's output (CouponListRow) is a strict superset of
    // Coupon's shape except status/verificationMessage, which it types
    // wider (plain string / string|null vs. Coupon's optional narrower
    // union) — deliberately, per couponsDb.ts's schema comments, so this
    // boundary doesn't need updating every time the Python producer adds a
    // status value. The data is already runtime-validated at this point;
    // the cast just reconciles the two independently-declared TS shapes.
    //
    // attachSignals merges the app-owned lastWorkedAt (from coupon_signals in
    // OUR Postgres) onto each row so the SSR HTML and the client fetch agree —
    // the store page must attach it too, or its server-rendered cards would
    // never show "worked Xh ago". Empty signals → lastWorkedAt:null (unshown).
    const { coupons, total, facts, hasSupplierRow } = await listStoreCoupons(
        base,
        STORE_PAGE_SIZE,
    )
    const couponsWithSignals = await attachSignals(coupons)
    return {
        coupons: couponsWithSignals as Coupon[],
        total,
        facts,
        base,
        hasSupplierRow,
    }
})

export async function generateMetadata({
    params,
}: {
    params: Promise<StoreParams> | StoreParams
}): Promise<Metadata> {
    const { store } = await Promise.resolve(params)
    const storeParam = typeof store === 'string' ? safeDecode(store) : ''
    const base = getBaseDomain(storeParam)
    // ONE indexability policy, shared with the sitemap (app/sitemap.ts via
    // src/lib/seo/sitemapStores.ts): a slug naming no registrable store, a
    // store with zero visible coupons, or a store below the thin-page bar
    // (storeIndexability.ts), is `noindex, follow`, and the sitemap omits
    // exactly those pages. fetchStoreCoupons short-circuits (no catalog
    // read) when `base` is empty, and cache() shares the read with the body.
    const { total, facts } = await fetchStoreCoupons(storeParam)
    const verdict = evaluateStorePageIndexability({
        base,
        visibleCouponCount: facts.indexabilityCodes,
        provenCouponCount: facts.provenCodes,
    })
    // `follow` stays on in every noindex case: the links off the page (popular
    // stores, header, footer) are still worth crawling.
    const robots = verdict.indexable
        ? undefined
        : ({ index: false, follow: true } as const)

    if (verdict.reason === 'not-a-store') {
        /* A slug that resolves to no registrable domain is not a store at all,
         * and this route still answers 200 for it (the body renders the honest
         * empty state rather than 404ing). That is the soft-404 bloat the
         * zero-coupon rule exists to keep out of the index — only more so,
         * because there is no store here to have coupons in the first place.
         *
         * It only became reachable when getBaseDomain moved to the Public Suffix
         * List: the old "last two labels" helper always returned SOMETHING, so
         * this branch was effectively dead and inherited no robots directive.
         * Caught by e2e/seo-a11y.spec.ts, which asks for /coupons/…-zz.example —
         * a slug the PSL correctly refuses, since `.example` is reserved and
         * cannot be registered. */
        // No store to name on a card: it takes the coupons section's, not the
        // home card it would inherit from the root layout.
        const sectionCard = ogCardMeta(COUPONS_OG_CARD_ID)
        return {
            title: 'Coupons | Caramel',
            description: 'Find coupons and promo codes on Caramel.',
            robots,
            openGraph: {
                type: 'website',
                title: 'Coupons | Caramel',
                description: 'Find coupons and promo codes on Caramel.',
                siteName: 'Caramel',
                images: sectionCard.openGraph,
            },
            twitter: {
                card: 'summary_large_image',
                site: '@CaramelOfficial',
                images: sectionCard.twitter,
            },
            other: sectionCard.other,
        }
    }
    // Canonical always points at the NORMALIZED base-domain URL: this route
    // serves the same content for /coupons/www.nike.com, /coupons/shop.nike.com
    // and /coupons/nike.com, so every variant must canonicalize to ONE URL or
    // Google treats them as competing duplicates. (The sitemap emits only
    // base-domain URLs — this makes the page agree with it.)
    const canonical = `${baseUrl}/coupons/${encodeURIComponent(base)}`
    // Stores with zero visible coupons stay reachable (the prose section
    // renders an honest empty state) but are noindexed (verdict.reason ===
    // 'no-coupons' | 'thin'): thousands of thin "no codes right now" pages in the
    // index are soft-404 bloat. `total` is the same cached catalog read as the
    // indexability verdict above.
    // Title and description: see storeMetadata.ts for the Search Console
    // numbers behind the wording and what they may claim. Both use only data
    // the page already renders (the store's domain, the live `total`, the
    // best percent-off and last-updated facts the FAQ states). The
    // zero-coupon page keeps a generic title: it is noindexed above and must
    // not advertise codes it does not have. UK stores use UK search
    // vocabulary ("discount code", "voucher"): see isUkStoreDomain.
    const uk = isUkStoreDomain(base)
    const metadataInput = { base, total, facts, uk, now: new Date() }
    const title = buildStoreTitle(metadataInput)
    const description = buildStoreDescription(metadataInput)
    // The link-preview card says what this page lists (store, live count,
    // best percent off), from the same catalog read. Declaring `openGraph`
    // REPLACES the root layout's object wholesale, so the image is stated here.
    const card = storeOgCardMeta({ base, total, facts, uk })

    return {
        title,
        description,
        alternates: { canonical },
        robots,
        openGraph: {
            type: 'website',
            url: canonical,
            title,
            description,
            locale: uk ? 'en_GB' : 'en_US',
            siteName: 'Caramel',
            images: card.openGraph,
        },
        twitter: {
            card: 'summary_large_image',
            site: '@CaramelOfficial',
            title,
            description,
            images: card.twitter,
        },
        other: card.other,
    }
}

export default async function StoreCouponsPage({
    params,
}: {
    params: Promise<StoreParams> | StoreParams
}) {
    const { store } = await Promise.resolve(params)
    const storeParam = typeof store === 'string' ? safeDecode(store) : ''
    if (!storeParam) {
        notFound()
    }
    if (!getBaseDomain(storeParam)) {
        const named = await findStoreByName(storeParam)
        if (named) redirect(`/coupons/${named}`)
    }

    // ONE catalog read, plus the known-store EXISTS probe only when needed. The
    // known-store check gates the "Add a code" form: the API answers 422
    // 'not-a-store' for a domain with no supplier coupon and no store_configs
    // row, so the form must not be offered there. It cannot reuse `total`: that
    // counts shopper rows too, which prove nothing about a store being real. A
    // supplier row among the rows already read DOES prove it (hasSupplierRow), so
    // the probe, an extra table scan, runs only when the list does not. Skipped
    // when the slug resolves to no registrable domain (`base` is the raw slug
    // then).
    const { coupons, total, facts, base, hasSupplierRow } =
        await fetchStoreCoupons(storeParam)
    const resolvedBase = getBaseDomain(storeParam)
    // The form is a nicety on a page that is otherwise fine: a failed probe
    // degrades LOUDLY (Sentry) to "no form", it must never 500 the store page
    // (same stance as attachSignals).
    let knownStoreProbeFailed = false
    const knownStore =
        hasSupplierRow ||
        (resolvedBase
            ? await isKnownStore(resolvedBase).catch((error: unknown) => {
                  Sentry.captureException(error, {
                      tags: { area: 'storePage.isKnownStore' },
                  })
                  knownStoreProbeFailed = true
                  return false
              })
            : false)
    // A real domain Caramel does not cover (no supplier coupon, no store
    // config): the page used to end at "No coupons found" with no way forward
    // (support ticket 81148a07, 2026-11-24, tryquinn.com). Offer the same
    // "request support" form /supported-stores shows. Not on a failed probe:
    // a DB hiccup must not invite shoppers to request a store we already cover.
    const unknownStore =
        Boolean(resolvedBase) && !knownStore && !knownStoreProbeFailed
    // The body speaks the same vocabulary as the title (see generateMetadata):
    // Google rewrites titles from the h1, and "discount code" must appear in
    // the visible page for a UK store to be relevant to the search.
    const uk = isUkStoreDomain(base)
    const codeNoun = uk ? 'discount' : 'coupon'
    // Per-store questions answered from the catalog read above (see
    // storeFaq.ts for what may and may not be claimed). Empty when the store
    // has no active codes, and for a slug that names no store.
    //
    // Codes that keep failing (keepsFailing) are collapsed on the page, so
    // neither the "ranked first" claim nor the structured data below may point
    // at one: they use the non-flagged codes only.
    const listedCoupons = coupons.filter(coupon => !coupon.keepsFailing)
    const topListed = listedCoupons[0]
    const faqItems = base
        ? buildStoreFaq({
              base,
              total,
              facts,
              topCoupon: topListed
                  ? { title: topListed.title, code: topListed.code }
                  : null,
              uk,
          })
        : []

    // Same normalized URL the canonical uses — structured data pointing at a
    // slug variant would contradict the canonical it sits next to.
    const storeUrl = `${baseUrl}/coupons/${encodeURIComponent(base)}`

    // The brand name shoppers search by ("Coursera" for coursera.org), as the
    // title says it (storeMetadata.ts). The domain stays in the prose below.
    const name = storeDisplayName(base)

    // T-7856 store-intent pilot (storeIntentPilot.ts): four stores get a
    // query-matched H1 and a freshness note. Every other store renders exactly
    // what it did. The note needs listed codes: a zero-coupon page (noindexed)
    // says nothing about freshness.
    const pilot = total > 0 ? storeIntentPilotFor(base) : null
    let workedInWindow = 0
    if (pilot) {
        // Same stance as isKnownStore above: a failed count drops the "k
        // worked" clause LOUDLY (Sentry), it must never 500 the store page.
        workedInWindow = await countStoreCodesWorkedWithinDays(
            base,
            WORKED_WINDOW_DAYS,
        ).catch((error: unknown) => {
            Sentry.captureException(error, {
                tags: { area: 'storePage.workedCount' },
            })
            return 0
        })
    }

    // Every coupon lives on this one page, so a ListItem carries no `url` (the
    // same URL twenty times made the list read as a broken carousel), and an
    // empty description is left out rather than published as "".
    const structuredData = {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: uk
            ? `${name} discount codes and voucher codes`
            : `${name} promo codes and coupons`,
        url: storeUrl,
        numberOfItems: total,
        itemListElement: listedCoupons.map((coupon: Coupon, idx: number) => ({
            '@type': 'ListItem',
            position: idx + 1,
            name: coupon.title,
            ...(coupon.description.trim()
                ? { description: coupon.description }
                : {}),
        })),
    }

    // `indexabilityCodes` is 0 when the counts could not be read (NO_FACTS): then
    // nothing is known, and nothing is said.
    const nothingProven =
        total > 0 && facts.indexabilityCodes > 0 && facts.provenCodes === 0

    // Amazon: the extension shows the codes and never tries them.
    const codesOnly = isCodesOnlyStore(base)

    // BreadcrumbList mirrors the crumb trail Google shows in the snippet; the
    // final item carries no `item` URL per the spec (it IS the current page).
    const breadcrumbData = {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
            {
                '@type': 'ListItem',
                position: 2,
                name: 'Coupons',
                item: `${baseUrl}/coupons`,
            },
            { '@type': 'ListItem', position: 3, name: `${name} coupons` },
        ],
    }

    return (
        <main className="dark:bg-darkBg relative min-h-screen px-6 pt-32 sm:pt-8 lg:px-8">
            <CouponsSection
                defaultFilters={{ site: base }}
                initialCoupons={coupons}
                initialTotal={total}
                disableInitialFetch
                pageSize={STORE_PAGE_SIZE}
                // Only a known store renders the add-code form below, so only
                // then can the zero-codes empty state point at it.
                addCode={
                    knownStore
                        ? { storeName: name, href: '#add-code' }
                        : undefined
                }
                // The cards' "Xh ago" lines run on the server's clock (CARAMEL-18).
                renderedAt={new Date().getTime()}
                // `base` — not the raw slug — because that is the normalized
                // store key favorites are filed under (the same value the
                // canonical URL uses), so /coupons/www.nike.com and
                // /coupons/nike.com star ONE row rather than two.
                //
                // The star renders nothing at all for signed-out visitors, so
                // this route's server HTML — the thing SEO and the AEO prose
                // below depend on — is unchanged for crawlers.
                //
                // No star when `base` is empty: this route answers 200 for a
                // slug that names no registrable store (the noindexed branch in
                // generateMetadata above), and there is nothing there to follow.
                heroAction={
                    base ? <StoreFavoriteStar store={base} /> : undefined
                }
                heroTitle={pilot?.h1 ?? `Best ${name} ${codeNoun} codes today`}
                heroSubtitle={
                    codesOnly
                        ? `Codes for ${base} from Caramel, the privacy-first coupon finder. They only work for specific products, so copy the one that matches your item.`
                        : `Save at ${base} with Caramel—the privacy-first coupon finder that applies the top deals automatically at checkout.`
                }
                heroNote={
                    pilot || nothingProven ? (
                        <>
                            {pilot ? (
                                <StoreIntentPilotNote
                                    line={buildStoreFreshnessLine({
                                        total,
                                        lastUpdated: facts.lastUpdated,
                                        workedInWindow,
                                        now: new Date(),
                                    })}
                                    confusedWith={pilot.confusedWith}
                                />
                            ) : null}
                            {nothingProven ? <NothingProvenNote /> : null}
                        </>
                    ) : undefined
                }
            />
            {/* Client-only (renders nothing until the session is known), so the
                server HTML crawlers and the AEO prose below see is unchanged. */}
            {/* The #add-code anchor lives on this server-rendered wrapper so the
                empty state's link works before hydration and on direct loads. */}
            {knownStore && (
                <div id="add-code" className="scroll-mt-24">
                    <AddCodeForm store={base} />
                </div>
            )}
            {unknownStore && (
                <section
                    aria-label={`Request support for ${base}`}
                    className="mx-auto max-w-4xl pb-8"
                >
                    <SuggestionForm initialValue={`https://${base}`} />
                </section>
            )}
            {/* AEO citable prose — server-rendered visible copy (AI engines
                extract visible HTML, not JSON-LD). The count is the same
                server-side `total` the list uses; the mechanics paragraph is
                generic and truthful (no per-store invented facts). The FAQ
                below states the store's newest updated_at as "last updated"
                (storeFaq.ts), never a "last verified" date: no verification
                timestamp exists in the row data. */}
            <section
                aria-labelledby="how-caramel-works-heading"
                className="mx-auto max-w-4xl pb-24 pt-16"
            >
                <h2
                    id="how-caramel-works-heading"
                    className="mb-4 text-2xl font-bold tracking-tight text-gray-900 dark:text-white"
                >
                    How Caramel finds {base} {codeNoun} codes
                </h2>
                <p className="mb-4 leading-relaxed text-gray-600 dark:text-gray-400">
                    {total > 0
                        ? `Caramel's catalog currently lists ${total.toLocaleString('en-US')} active ${codeNoun} ${total === 1 ? 'code' : 'codes'} for ${base}.`
                        : `Caramel's catalog has no active ${codeNoun} codes for ${base} right now — new codes are added automatically as they are found.`}{' '}
                    The Caramel coupon extension is free, open source, and
                    available for Chrome, Firefox, Edge, and Safari.
                </p>
                {codesOnly ? (
                    <p className="leading-relaxed text-gray-600 dark:text-gray-400">
                        On {base}, Caramel shows you its codes but doesn&apos;t
                        try them, because they only work for specific products.
                        Copy one if it matches your item. Caramel never replaces
                        affiliate links.
                    </p>
                ) : (
                    <p className="leading-relaxed text-gray-600 dark:text-gray-400">
                        When you tap Caramel&apos;s prompt at checkout on {base}
                        , {HOW_CARAMEL_PICKS} It never replaces affiliate links,
                        and it reports back whether a code worked (linked to
                        your account only when you're signed in) so code
                        rankings stay accurate for every shopper.
                    </p>
                )}
            </section>
            {faqItems.length > 0 && (
                // Visible questions and answers, not a collapsed accordion:
                // answer engines quote visible text, and FAQPage markup must
                // match what the page shows.
                <section
                    aria-labelledby="store-faq-heading"
                    className="mx-auto max-w-4xl pb-16"
                >
                    <h2
                        id="store-faq-heading"
                        className="mb-6 text-2xl font-bold tracking-tight text-gray-900 dark:text-white"
                    >
                        {base} {codeNoun} code questions
                    </h2>
                    <div className="space-y-6">
                        {faqItems.map(item => (
                            <div key={item.question}>
                                <h3 className="mb-2 text-lg font-semibold text-gray-900 dark:text-white">
                                    {item.question}
                                </h3>
                                <p className="leading-relaxed text-gray-600 dark:text-gray-400">
                                    {item.answer}
                                </p>
                            </div>
                        ))}
                    </div>
                </section>
            )}
            <PopularStores currentSite={base} />
            {/* Alphabetical neighbours + this store's directory letter page:
                the crawl chain that reaches every store page (PopularStores
                links the same 4 stores site-wide; this links the nearest). */}
            <StoreNeighbours base={base} />
            <script
                type="application/ld+json"
                suppressHydrationWarning
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(structuredData),
                }}
            />
            <script
                type="application/ld+json"
                suppressHydrationWarning
                dangerouslySetInnerHTML={{
                    __html: jsonLdString(breadcrumbData),
                }}
            />
            {faqItems.length > 0 && (
                <script
                    type="application/ld+json"
                    suppressHydrationWarning
                    dangerouslySetInnerHTML={{
                        __html: jsonLdString(faqPageJsonLd(faqItems)),
                    }}
                />
            )}
        </main>
    )
}
