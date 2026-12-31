'use client'
// The home page's one main button. What it does depends on what the device can
// do, so that nobody is sent to a store that has nothing for them:
//
//   computer, known browser   that browser's own store listing
//   iPhone and iPad           the App Store. The listing runs there (checked
//                             2026-12-25: "iPhone Requires iOS 16.4 or later")
//   Android with Firefox      the Firefox listing (add-ons API, 2026-12-25:
//                             Android from version 120)
//   Android otherwise         the code search. Chrome there takes no extensions
//   not known yet, or other   the four browser buttons further down the page
//
// The server and the first client render show the last one: the browser is only
// known after hydration (SurfaceProvider).
import { listingForBrowser } from '@/app/(marketing)/apps/storeListings'
import InstallSurfaceGate from '@/components/growth/InstallSurfaceGate'
import { trackGrowthEvent } from '@/lib/analytics/growthEvents'
import { SAFARI_APP_STORE_URL } from '@/lib/brandLinks'
import { HOME_HERO_COPY } from '@/lib/marketing/homeContent'
import {
    canInstallExtension,
    type BrowserFamily,
    type DevicePlatform,
} from '@/lib/surface/detectPlatform'
import { useSurface } from '@/lib/surface/SurfaceProvider'
import { m } from 'framer-motion'

type HeroCta = { label: string; href: string; store?: string }

export function heroCtaFor(
    platform: DevicePlatform,
    browser: BrowserFamily,
): HeroCta {
    if (platform === 'ios') {
        return {
            label: HOME_HERO_COPY.installOnIphone,
            href: SAFARI_APP_STORE_URL,
            store: 'safari',
        }
    }
    if (platform === 'android' && browser !== 'firefox') {
        return { label: HOME_HERO_COPY.lookUpCodes, href: '/coupons' }
    }
    const listing =
        canInstallExtension(platform) || platform === 'android'
            ? listingForBrowser(browser)
            : null
    return listing
        ? {
              label: `Add to ${listing.browserLabel}`,
              href: listing.canonicalHref,
              store: listing.platform,
          }
        : { label: HOME_HERO_COPY.install, href: '#install-extension' }
}

export default function HeroInstallCta({
    reduceMotion,
}: {
    reduceMotion: boolean
}) {
    const { surface, platform, browser } = useSurface()
    const { label, href, store } = heroCtaFor(platform, browser)

    return (
        <InstallSurfaceGate className="flex w-full flex-col items-start gap-2 lg:items-center">
            <m.a
                href={href}
                {...(store
                    ? { target: '_blank', rel: 'noopener noreferrer' }
                    : {})}
                data-surface={surface}
                data-testid="hero-install"
                // Only a way to a store is an install click: not the code
                // search, and not the jump to the buttons further down, which
                // count themselves (home_features).
                onClick={() => {
                    if (!store) return
                    trackGrowthEvent('install_cta_click', {
                        store,
                        platform,
                        browser,
                        placement: 'home_hero',
                    })
                }}
                className="from-caramel hover:to-caramel min-w-[14rem] rounded-full bg-gradient-to-r to-orange-600 px-8 py-4 text-center text-base font-semibold text-black shadow-lg hover:from-orange-600 hover:shadow-xl md:w-full"
                initial={{ boxShadow: '0 0 10px rgba(234,105,37,0.5)' }}
                animate={
                    reduceMotion
                        ? { boxShadow: '0 0 18px rgba(234,105,37,0.6)' }
                        : {
                              scale: [1, 1.04, 1],
                              boxShadow: [
                                  '0 0 10px rgba(234,105,37,0.5)',
                                  '0 0 24px rgba(234,105,37,0.85)',
                                  '0 0 10px rgba(234,105,37,0.5)',
                              ],
                          }
                }
                transition={{
                    duration: 2.2,
                    repeat: reduceMotion ? 0 : Infinity,
                    ease: 'easeInOut',
                }}
                whileHover={{ boxShadow: '0 20px 40px rgba(234,105,37,0.35)' }}
                whileTap={{ scale: 0.98 }}
            >
                {label}
            </m.a>
            <p className="text-sm text-gray-600 dark:text-gray-300">
                {HOME_HERO_COPY.note}
                {platform === 'ios' && ` ${HOME_HERO_COPY.worksInSafari}`}
            </p>
        </InstallSurfaceGate>
    )
}
