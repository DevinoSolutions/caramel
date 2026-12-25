'use client'
// src/components/coupons/CouponsInstallStrip.tsx
//
// One line of install buttons directly under the hero of /coupons and every
// /coupons/<store> page, ABOVE the filters and the code list. Until
// 2026-12-03 the only install CTA was the sidebar card, which sits below the
// whole list on every viewport under 768 px (the section is `flex md:flex-col`)
// and below the fold elsewhere: 0.4% of store-page sessions clicked install
// (PostHog, 2026-11, report_3). Same event as the sidebar, new placement, so
// the two can be compared.
import InstallSurfaceGate from '@/components/growth/InstallSurfaceGate'
import { trackGrowthEvent } from '@/lib/analytics/growthEvents'
import { COUPONS_BODY } from '@/lib/seo/guidePageCopy'
import { phoneBrowserFor } from '@/lib/surface/detectPlatform'
import { useSurface } from '@/lib/surface/SurfaceProvider'
import type { ReactNode } from 'react'
import { FaChrome, FaEdge, FaFirefox, FaSafari } from 'react-icons/fa'

// Same order as COUPONS_BODY.browsers (Chrome, Safari, Firefox, Edge).
const BROWSER_ICONS: ReadonlyArray<ReactNode> = [
    <FaChrome key="chrome" />,
    <FaSafari key="safari" />,
    <FaFirefox key="firefox" />,
    <FaEdge key="edge" />,
]

// A phone is shown the one browser that can run the extension there. The server
// and the first client render hold all four links, but until the device is known a
// small screen keeps the room of ONE button free (md: is BELOW 768 px here), so the
// codes underneath do not jump when the other three go.
const WHILE_UNKNOWN = (index: number) =>
    index === 0 ? 'md:invisible' : 'md:hidden'

export default function CouponsInstallStrip({
    codesOnly = false,
}: {
    /** A store whose codes the extension shows but never tries. */
    codesOnly?: boolean
}) {
    const { surface, platform } = useSurface()
    const only = phoneBrowserFor(platform)

    return (
        <InstallSurfaceGate className="mb-4">
            <div
                data-testid="coupons-install-strip"
                className="dark:bg-darkSurface flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-gray-100 bg-white px-4 py-3 shadow-sm dark:border-white/10"
            >
                <p className="mr-2 text-sm font-semibold text-gray-800 dark:text-gray-100">
                    {codesOnly
                        ? 'Add the free extension and see these codes while you shop:'
                        : 'Add the free extension and Caramel tries these codes at checkout:'}
                </p>
                {COUPONS_BODY.browsers.map((browser, index) =>
                    only !== null &&
                    browser.name.toLowerCase() !== only ? null : (
                        <a
                            key={browser.name}
                            href={browser.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                                trackGrowthEvent('install_cta_click', {
                                    store: browser.name.toLowerCase(),
                                    placement: 'coupons_inline',
                                })
                            }
                            className={`focus-visible:ring-caramel dark:focus-visible:ring-offset-darkSurface inline-flex items-center gap-2 rounded-full bg-gray-50 px-4 py-2 text-sm font-medium text-gray-800 shadow-sm transition hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 md:min-h-11 dark:bg-white/5 dark:text-gray-100 dark:hover:bg-white/10 ${surface === 'unknown' ? WHILE_UNKNOWN(index) : ''}`}
                        >
                            {BROWSER_ICONS[index]}
                            {browser.name}
                        </a>
                    ),
                )}
            </div>
        </InstallSurfaceGate>
    )
}
