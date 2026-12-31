'use client'

import InstallSurfaceGate from '@/components/growth/InstallSurfaceGate'
import { trackGrowthEvent } from '@/lib/analytics/growthEvents'
import { FIREFOX_ADDONS_URL } from '@/lib/brandLinks'
import { FIREFOX_GUIDE_BODY } from '@/lib/seo/firefoxExtensionGuide'
import { useSurface } from '@/lib/surface/SurfaceProvider'
import Link from 'next/link'

const buttonClass =
    'from-caramel focus-visible:ring-caramel dark:focus-visible:ring-offset-darkBg inline-block rounded-full bg-gradient-to-r to-orange-600 px-7 py-3.5 text-base font-semibold text-white shadow-md transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2'

// The one button of /firefox-coupon-extension. Unlike InstallCallout it always
// names Firefox: whoever reads that page came for Firefox, whatever browser
// opened it, and Firefox for Android installs from the same listing. Only an
// iPhone or iPad differs: Caramel runs in Safari there, so it goes to /apps.
export default function FirefoxInstallButton() {
    const { platform, browser } = useSurface()
    if (platform === 'ios') {
        return (
            <InstallSurfaceGate className="pt-8">
                <Link
                    href="/apps"
                    className={buttonClass}
                    onClick={() =>
                        trackGrowthEvent('install_cta_click', {
                            platform,
                            browser,
                            placement: 'firefox_guide',
                        })
                    }
                >
                    Get Caramel
                </Link>
            </InstallSurfaceGate>
        )
    }
    return (
        <InstallSurfaceGate className="pt-8">
            <a
                href={FIREFOX_ADDONS_URL}
                target="_blank"
                rel="noopener noreferrer"
                data-store="firefox"
                className={buttonClass}
                onClick={() =>
                    trackGrowthEvent('install_cta_click', {
                        store: 'firefox',
                        platform,
                        browser,
                        placement: 'firefox_guide',
                    })
                }
            >
                {FIREFOX_GUIDE_BODY.installLabel}
            </a>
        </InstallSurfaceGate>
    )
}
