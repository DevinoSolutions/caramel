'use client'

import { listingForBrowser } from '@/app/(marketing)/apps/storeListings'
import InstallSurfaceGate from '@/components/growth/InstallSurfaceGate'
import { trackGrowthEvent } from '@/lib/analytics/growthEvents'
import { PRICING_COPY } from '@/lib/marketing/pricingContent'
import { canInstallExtension } from '@/lib/surface/detectPlatform'
import { useSurface } from '@/lib/surface/SurfaceProvider'
import Link from 'next/link'

const buttonClass =
    'bg-caramel focus-visible:ring-caramel dark:focus-visible:ring-offset-darkBg mx-auto flex w-full max-w-md items-center justify-center rounded-full px-10 py-5 text-center text-lg font-bold text-white shadow-lg transition-shadow hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 sm:px-6 sm:py-4 sm:text-base lg:px-8 lg:py-4 lg:text-lg'

// The pricing card's main button. Until 2026-12-25 it opened the GitHub
// repository, so a shopper who had just read that Caramel is free landed on
// source code, and the page body had no way to install it. Same rule as
// InstallCallout: a computer goes to its own browser's store, everything else
// (phones, an unknown browser, the render before hydration) to /apps, which
// shows every build. Hidden where the extension is already installed.
export default function PricingInstallCta() {
    const { surface, platform, browser } = useSurface()
    const listing = canInstallExtension(platform)
        ? listingForBrowser(browser)
        : null

    return (
        <InstallSurfaceGate>
            <div data-surface={surface} data-testid="pricing-install">
                {listing ? (
                    <a
                        href={listing.canonicalHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonClass}
                        onClick={() =>
                            trackGrowthEvent('install_cta_click', {
                                store: listing.platform,
                                browser,
                                placement: 'pricing_card',
                            })
                        }
                    >
                        {PRICING_COPY.cta}
                    </a>
                ) : (
                    <Link
                        href="/apps"
                        className={buttonClass}
                        onClick={() =>
                            trackGrowthEvent('install_cta_click', {
                                platform,
                                browser,
                                placement: 'pricing_card',
                            })
                        }
                    >
                        {PRICING_COPY.cta}
                    </Link>
                )}
            </div>
        </InstallSurfaceGate>
    )
}
