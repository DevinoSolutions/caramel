'use client'

import { trackGrowthEvent } from '@/lib/analytics/growthEvents'
import { formatWorkedAgo } from '@/lib/relativeTime'
import type { ShopToTry } from '@/lib/shopsToTry'
import { storeLogoUrl } from '@/lib/storeLogo'
import Image from 'next/image'
import { useEffect } from 'react'
import { FiArrowUpRight } from 'react-icons/fi'

// "Try it now" on the welcome page: the way from "installed" to the first
// checkout. Plain links to the shops, no affiliate tag, and no promise about a
// saving: what a visitor's own cart gets depends on the cart.
export default function ShopsToTry({
    shops,
    renderedAt,
}: {
    shops: ReadonlyArray<ShopToTry>
    /** The server's clock, so the browser's first render matches the HTML. */
    renderedAt: number
}) {
    const shopCount = shops.length
    useEffect(() => {
        trackGrowthEvent('welcome_shops_shown', { shop_count: shopCount })
    }, [shopCount])

    return (
        <section aria-labelledby="try-heading">
            <h2
                id="try-heading"
                className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white"
            >
                Try it now
            </h2>
            <p className="mx-auto mt-2 max-w-lg text-gray-600 dark:text-gray-400">
                {shopCount === 1
                    ? 'A code worked in this shop in the last 7 days.'
                    : 'Codes worked in these shops in the last 7 days.'}{' '}
                Put something in your cart and go to the checkout: Caramel looks
                for one that fits.
            </p>
            <ul className="mt-5 flex justify-center gap-4 sm:flex-col sm:gap-3">
                {shops.map((shop, index) => {
                    const worked = formatWorkedAgo(
                        shop.lastWorkedAt,
                        renderedAt,
                    )?.toLowerCase()
                    return (
                        <li
                            key={shop.domain}
                            className="min-w-0 max-w-56 flex-1 sm:max-w-none"
                        >
                            <a
                                href={`https://${shop.domain}`}
                                target="_blank"
                                rel="nofollow noopener noreferrer"
                                onClick={() =>
                                    trackGrowthEvent('welcome_shop_opened', {
                                        shop: shop.domain,
                                        position: index + 1,
                                    })
                                }
                                className="border-caramel/20 hover:border-caramel focus-visible:ring-caramel dark:border-caramel/30 dark:hover:border-caramel dark:bg-darkSurface group flex h-full flex-col items-center gap-3 rounded-3xl border bg-white p-5 shadow-sm transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 sm:flex-row sm:p-4 sm:text-left"
                            >
                                {/* Decorative: the name beside it says which shop. */}
                                <Image
                                    src={storeLogoUrl(shop.domain)}
                                    alt=""
                                    width={48}
                                    height={48}
                                    className="h-12 w-12 shrink-0 rounded-xl border border-gray-100 bg-white p-1.5 dark:border-transparent"
                                />
                                <span className="min-w-0 sm:flex-1">
                                    <span className="block break-words font-semibold text-gray-900 dark:text-white">
                                        {shop.name}
                                    </span>
                                    {worked && (
                                        <span className="mt-0.5 block text-xs font-medium text-green-700 dark:text-green-400">
                                            Code {worked}
                                        </span>
                                    )}
                                </span>
                                <span className="text-caramel mt-auto inline-flex shrink-0 items-center gap-1 text-sm font-semibold group-hover:underline sm:mt-0">
                                    <span>
                                        Open
                                        <span className="sm:sr-only">
                                            {' '}
                                            shop
                                        </span>
                                    </span>
                                    <FiArrowUpRight aria-hidden="true" />
                                </span>
                            </a>
                        </li>
                    )
                })}
            </ul>
        </section>
    )
}
