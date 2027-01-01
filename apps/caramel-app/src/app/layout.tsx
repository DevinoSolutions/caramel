import {
    CHROME_WEB_STORE_URL,
    DISCORD_INVITE_URL,
    EDGE_ADDONS_URL,
    FIREFOX_ADDONS_URL,
    GITHUB_REPO_URL,
    SAFARI_APP_STORE_URL,
} from '@/lib/brandLinks'
import { BASE_URL } from '@/lib/env.client'
import { HOME_OG_CARD_ID, ogCardMeta } from '@/lib/og/ogCards'
import { LLMS_TXT_ALTERNATE_TYPES } from '@/lib/seo/llmsTxtAlternate'
import { TRANSLATED_PAGE_GUARD_SCRIPT } from '@/lib/translatedPageGuard'
import '@/styles/globals.css'
import type { Metadata, Viewport } from 'next'
import { ReactNode } from 'react'
import Providers from './providers'

// Kept under 160 chars so Google/social cards never truncate it mid-claim; the
// openGraph copy below is the same string on purpose. Title + description are
// query-driven (Search Console, 90 days to 2026-09-11): the home page owns the
// "honey alternative" cluster at position ~2.3 (615 impr on `honey alternative
// extension` alone), so "Honey Alternative" stays in the title; "coupon
// extension" is added for the generic cluster (`coupon extension` 117 impr at
// position 10.2, `coupon extension safari` 63 at 9.7) and "app" + the browser
// list for `caramel app` (67 impr, position 6.0) / `caramel chrome` (28, 4.3).
// "Caramel" stays first: brand queries sit at position 1.3.
const description =
    'Free, open-source coupon extension and app for Chrome, Firefox, Edge & Safari — the privacy-first Honey alternative that tries codes for you at checkout.'

// The home page's own link-preview card. Every other public page declares
// its own (src/lib/og/ogCards.ts); tests/unit/og-cards.test.tsx fails on one
// that falls back to this.
const homeCard = ogCardMeta(HOME_OG_CARD_ID)

export const metadata: Metadata = {
    title: 'Caramel: Free Coupon Extension & Trusted Honey Alternative',
    description,
    metadataBase: new URL(BASE_URL),
    alternates: { types: LLMS_TXT_ALTERNATE_TYPES },
    openGraph: {
        type: 'website',
        title: 'Caramel: Free Coupon Extension & Trusted Honey Alternative',
        description,
        url: '/',
        siteName: 'Caramel',
        images: homeCard.openGraph,
    },
    twitter: {
        card: 'summary_large_image',
        site: '@CaramelOfficial',
        title: 'Caramel: Free Coupon Extension & Trusted Honey Alternative',
        description,
        images: homeCard.twitter,
    },
    other: homeCard.other,
    // Icons reach every edge with rounded corners: Google search crops the
    // favicon to a circle on a white disc (padding there showed as a small
    // boxed tile; corner rounding stays outside the circle), while browser
    // tabs show the rounded tile like the other Devino apps. Google wants a
    // square multiple of 48px, hence the 192px PNG; iOS masks its own
    // corners and paints transparency black, hence the opaque touch icon.
    // Rules pinned in tests/unit/favicon-full-bleed.test.ts.
    icons: {
        icon: [
            { url: '/favicon.ico', sizes: '48x48' },
            {
                url: '/icons/caramel-icon-192.png',
                type: 'image/png',
                sizes: '192x192',
            },
        ],
        apple: '/icons/apple-touch-icon-180.png',
    },
    manifest: '/manifest.json',
    appleWebApp: {
        capable: true,
        title: 'Caramel',
        statusBarStyle: 'default',
    },
}

export const viewport: Viewport = {
    // T-7853: viewport-fit=cover so the app shell's safe-area insets take
    // effect on notched devices (the CSS rules in globals.css read
    // env(safe-area-inset-*)). Browsers ignore viewport-fit on non-app
    // surfaces, so this is harmless for regular visitors.
    viewportFit: 'cover',
    themeColor: [
        { media: '(prefers-color-scheme: light)', color: '#ea6925' },
        { media: '(prefers-color-scheme: dark)', color: '#171210' },
    ],
}

// Pre-hydration theme script. The app is server-rendered (providers.tsx no
// longer hides the whole tree behind `next/dynamic ssr:false`), so the server
// has no way to know a visitor's stored theme — this runs before first paint
// and stamps it on <html>, which is what `html.dark` in globals.css and every
// Tailwind `dark:` variant key off. ThemeContext reads the same class back on
// its first client render, so DOM and React state can never disagree.
const THEME_INIT_SCRIPT = `(function(){var d=false;try{d=localStorage.getItem('theme')==='dark'}catch(e){/* storage blocked (private mode) - fall back to light */}var c=document.documentElement.classList;c.add(d?'dark':'light');c.remove(d?'light':'dark')})()`

// T-7853: detect the native app shell from the user agent BEFORE first paint,
// so the CSS rule `html[data-app-shell] [data-shell-hide] { display: none }`
// hides the marketing chrome without a flash. No server-side UA branching —
// an inline script keeps store pages statically prerendered and CDN-cacheable.
const APP_SHELL_DETECT_SCRIPT = `(function(){var m=navigator.userAgent.match(/(?:^|\\s)CaramelApp\\/\\d+\\.\\d+\\.\\d+ \\((ios|macos|android|fire)\\)(?:\\s|$)/);if(m)document.documentElement.dataset.appShell=m[1]})()`

// Site-wide entity markup (classic rich results / knowledge graph only — the
// facts AI engines quote live in visible copy, per the AEO rule). The bare
// name "Caramel" is hopelessly collided, so the alternateNames anchor the
// entity: "Caramel coupon extension" + the "grabcaramel" handle. The sameAs
// URLs come from src/lib/brandLinks.ts — the same constants the footer and
// llms.txt render, so the graph can't drift from the UI. Price 0 is real
// (free forever, no paid tier — see /pricing). parentOrganization ties the
// entity to the company that ships it (the repo lives under the
// DevinoSolutions GitHub org; devino.ca is the company site, 200 on
// 2026-09-12). Deliberately NO aggregateRating/review markup of any kind.
// The @id / alternateName / sameAs / parentOrganization shape is pinned in
// raw HTML by e2e/seo-regression.spec.ts.
const ENTITY_STRUCTURED_DATA = {
    '@context': 'https://schema.org',
    '@graph': [
        {
            '@type': 'Organization',
            '@id': `${BASE_URL}/#organization`,
            name: 'Caramel',
            alternateName: ['Caramel coupon extension', 'grabcaramel'],
            url: BASE_URL,
            logo: `${BASE_URL}/full-logo.png`,
            sameAs: [
                GITHUB_REPO_URL,
                CHROME_WEB_STORE_URL,
                FIREFOX_ADDONS_URL,
                EDGE_ADDONS_URL,
                SAFARI_APP_STORE_URL,
                DISCORD_INVITE_URL,
            ],
            parentOrganization: {
                '@type': 'Organization',
                name: 'Devino Solutions',
                url: 'https://devino.ca',
            },
        },
        {
            '@type': 'SoftwareApplication',
            '@id': `${BASE_URL}/#software`,
            name: 'Caramel',
            alternateName: ['Caramel coupon extension', 'grabcaramel'],
            description,
            url: BASE_URL,
            applicationCategory: 'BrowserApplication',
            operatingSystem: 'Chrome, Firefox, Microsoft Edge, Safari',
            offers: {
                '@type': 'Offer',
                price: '0',
                priceCurrency: 'USD',
            },
            isAccessibleForFree: true,
            license: `${GITHUB_REPO_URL}/blob/main/LICENSE`,
            downloadUrl: CHROME_WEB_STORE_URL,
            author: { '@id': `${BASE_URL}/#organization` },
        },
    ],
}

export default function RootLayout({ children }: { children: ReactNode }) {
    return (
        // suppressHydrationWarning: the script above mutates <html>'s class
        // list before React hydrates.
        <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
            <head>
                <script
                    dangerouslySetInnerHTML={{
                        __html: TRANSLATED_PAGE_GUARD_SCRIPT,
                    }}
                />
                <script
                    dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
                />
                <script
                    dangerouslySetInnerHTML={{
                        __html: APP_SHELL_DETECT_SCRIPT,
                    }}
                />
            </head>
            <body>
                <Providers>{children}</Providers>
                {/* Static entity graph — JSON.stringify of an in-file const,
                    no user input ever flows in. */}
                <script
                    type="application/ld+json"
                    dangerouslySetInnerHTML={{
                        __html: JSON.stringify(ENTITY_STRUCTURED_DATA),
                    }}
                />
            </body>
        </html>
    )
}
