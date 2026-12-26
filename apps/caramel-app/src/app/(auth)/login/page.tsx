import { auth } from '@/lib/auth/auth'
import { safeReturnPath, VERIFIED_LANDING } from '@/lib/auth/safeReturnPath'
import { oauthAuthorizeContinuation } from '@/lib/mcp/authorizeContinuation'
import { ogCardMeta } from '@/lib/og/ogCards'
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import LoginPageClient from './LoginPageClient'

/* Brand-first title: the query this page can realistically win is "caramel
 * login", and Google renders roughly the first 60 characters, so the
 * distinguishing words go at the front rather than after a "Caramel |" prefix
 * that every other page also carries. */
const title = 'Sign in to Caramel | Coupon Extension Login'
const description =
    'Sign in to your Caramel account to sync saved coupons across browsers and manage the free, open-source coupon extension.'
const canonicalUrl = 'https://grabcaramel.com/login'
const card = ogCardMeta('login')

export const metadata: Metadata = {
    title,
    description,
    alternates: {
        canonical: canonicalUrl,
    },
    /* Belt-and-braces with robots.ts's Disallow: robots.txt only asks a
     * crawler not to FETCH the page; a URL discovered through a link can still
     * be indexed title-only unless the page itself says noindex. */
    robots: { index: false, follow: false },
    openGraph: {
        type: 'website',
        url: canonicalUrl,
        title,
        description,
        siteName: 'Caramel',
        locale: 'en_US',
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

/* Params read on the server, like /verify — see that page for the full note.
 *
 * The client used to pull them out of window.location.search inside an effect
 * with a 100ms timer, so the "Verification link expired" alert and its button
 * could not exist until after hydration. That is what failed CI as
 * `Request New Link button navigates to /verify`: the click waited 5s for a
 * button whose render was gated on JavaScript that had not run yet.
 */
export default async function Login({
    searchParams,
}: {
    searchParams: Promise<{
        verified?: string
        error?: string | string[]
        provider?: string | string[]
        next?: string
        // The rest is an OAuth authorize request the MCP OAuth server bounced
        // here (src/lib/mcp/authorizeContinuation.ts).
        [authorizeParam: string]: string | string[] | undefined
    }>
}) {
    const allParams = await searchParams
    const { verified, error, provider } = allParams
    const next = typeof allParams.next === 'string' ? allParams.next : undefined
    // `?provider=apple|google` is the extension deep-link (Safari/Firefox open
    // the login page preset to a provider). Normalize to the two real values
    // and ignore anything else, so a junk param can never auto-launch.
    const raw = Array.isArray(provider) ? provider[0] : provider
    const autoProvider = raw === 'google' || raw === 'apple' ? raw : undefined
    // An AI app connecting to Caramel (MCP) sent a signed-out visitor here:
    // after sign-in, resume its authorize request instead of the home page.
    const returnPath =
        oauthAuthorizeContinuation(allParams) ?? safeReturnPath(next)
    // A verification link signs the visitor in and leads here: go on to the
    // page they signed up from, or to their account page, instead of asking
    // them to sign in again.
    if (verified === 'true' && !error) {
        const session = await auth.api.getSession({ headers: await headers() })
        if (session) {
            redirect(returnPath === '/' ? VERIFIED_LANDING : returnPath)
        }
    }
    return (
        <LoginPageClient
            verified={verified}
            error={error}
            autoProvider={autoProvider}
            returnPath={returnPath}
        />
    )
}
