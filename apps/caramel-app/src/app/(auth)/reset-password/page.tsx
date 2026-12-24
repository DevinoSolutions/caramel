import { RESET_TOKEN_COOKIE } from '@/lib/auth/resetLink'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import ResetPasswordPageClient from './ResetPasswordPageClient'

const title = 'Choose a new password | Caramel'
const description = 'Set a new password for your Caramel account.'

export const metadata: Metadata = {
    title,
    description,
    /* Kept out of search: the emailed link opens here, and there is nothing
     * on this page worth crawling. */
    robots: { index: false, follow: false },
}

/* The key of the emailed link arrives in a cookie, never in this page's address
 * (src/lib/auth/resetLink.ts). It is read on the server, like the params of
 * /login and /verify: a client-side read would flash the expired-link screen at
 * every visitor before settling. */
export default async function ResetPassword({
    searchParams,
}: {
    searchParams: Promise<{ error?: string }>
}) {
    const { error } = await searchParams
    const token = (await cookies()).get(RESET_TOKEN_COOKIE)?.value
    return <ResetPasswordPageClient token={token} error={error} />
}
