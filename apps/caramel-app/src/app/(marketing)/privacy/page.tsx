import { ogCardMeta } from '@/lib/og/ogCards'
import type { Metadata } from 'next'
import PrivacyPageClient from './PrivacyPageClient'

const title = 'Caramel | Privacy Policy'
const description =
    'Learn how Caramel protects your privacy and handles your data. Our commitment to transparency and security.'
const canonicalUrl = 'https://grabcaramel.com/privacy'
const card = ogCardMeta('privacy')

export const metadata: Metadata = {
    title,
    description,
    alternates: {
        canonical: canonicalUrl,
    },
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

export default function Privacy() {
    return <PrivacyPageClient />
}
