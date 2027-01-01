import ShopsToTry from '@/components/ShopsToTry'
import { getShopsToTry } from '@/lib/shopsToTryCache'
import * as Sentry from '@sentry/nextjs'

// The server half of the welcome page's "Try it now" block. The page puts it in
// a <Suspense> without a placeholder: the rest of the page never waits for this
// read, and a read that fails or finds no shop leaves the page as it is.
export default async function ShopsToTrySection() {
    let read: Awaited<ReturnType<typeof readWithTimestamp>>
    try {
        read = await readWithTimestamp()
    } catch (error) {
        Sentry.captureException(error, {
            tags: { area: 'welcome.shops-to-try' },
        })
        return null
    }
    if (read.shops.length === 0) return null
    return <ShopsToTry shops={read.shops} renderedAt={read.readAt} />
}

// The clock the "worked ..." labels are first rendered against, so the browser
// starts with the same words as the server.
async function readWithTimestamp() {
    const shops = await getShopsToTry()
    return { shops, readAt: Date.now() }
}
