'use client'

import { listingForBrowser } from '@/app/(marketing)/apps/storeListings'
import {
    type InstallCtaPlacement,
    trackGrowthEvent,
} from '@/lib/analytics/growthEvents'
import { secondaryButtonClasses } from '@/lib/profile/profileStyles'
import { canInstallExtension } from '@/lib/surface/detectPlatform'
import { useSurface } from '@/lib/surface/SurfaceProvider'
import Link from 'next/link'

// "Get the extension" on the profile page. Until 2026-12-25 it always opened
// the Chrome store, also in Firefox and Safari, which cannot install from it.
// Same rule as InstallCallout: a computer goes to its own browser's store,
// everything else to /apps, which shows every build.
export default function ProfileInstallLink({
    placement,
}: {
    placement: InstallCtaPlacement
}) {
    const { platform, browser } = useSurface()
    const listing = canInstallExtension(platform)
        ? listingForBrowser(browser)
        : null

    return listing ? (
        <a
            href={listing.canonicalHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
                trackGrowthEvent('install_cta_click', {
                    store: listing.platform,
                    browser,
                    placement,
                })
            }
            className={secondaryButtonClasses}
        >
            Get the extension
        </a>
    ) : (
        <Link
            href="/apps"
            onClick={() =>
                trackGrowthEvent('install_cta_click', {
                    platform,
                    browser,
                    placement,
                })
            }
            className={secondaryButtonClasses}
        >
            Get the extension
        </Link>
    )
}
