import { Prisma } from '@/generated/prisma/client'
import { listStoreSitemapEntries } from '@/lib/couponsRepo'
import prisma from '@/lib/prisma'
import {
    STORE_SITEMAP_ROW_LIMIT,
    storesMeetingTheBar,
} from '@/lib/seo/sitemapStores'
import { KEEP_OPEN_DAYS } from '@/lib/seo/storeIndexability'
import * as Sentry from '@sentry/nextjs'

// When each store page last met the bar of storeIndexability.ts by itself.
//
// The catalog keeps only a code's current state, so once a mark is gone nothing
// there says the page was open yesterday. Every pipeline push notes the pages
// that meet the bar BEFORE its rows are written, at most once per
// NOTE_EVERY_MINUTES. A page that stays open only thanks to this table is not
// noted again, so it still closes KEEP_OPEN_DAYS after it last met the bar.

const NOTE_EVERY_MINUTES = 60

/** The bases whose page met the bar within KEEP_OPEN_DAYS. */
export async function listRecentlyOpenStorePages(): Promise<
    ReadonlySet<string>
> {
    const rows = await prisma.$queryRaw<Array<{ base: string }>>(Prisma.sql`
        SELECT base FROM store_page_openings
        WHERE last_open_at > now() - make_interval(days => ${KEEP_OPEN_DAYS}::int)
    `)
    return new Set(rows.map(row => row.base))
}

/** Note the pages that meet the bar now. Returns how many, 0 when it was not due. */
export async function noteOpenStorePages(): Promise<number> {
    const [due] = await prisma.$queryRaw<Array<{ due: boolean }>>(Prisma.sql`
        SELECT NOT EXISTS (
            SELECT 1 FROM store_page_openings
            WHERE last_open_at > now() - make_interval(mins => ${NOTE_EVERY_MINUTES}::int)
        ) AS due
    `)
    if (due?.due !== true) return 0
    const bases = storesMeetingTheBar(
        await listStoreSitemapEntries(STORE_SITEMAP_ROW_LIMIT),
    )
    if (bases.length === 0) return 0
    // Sorted input, so two pushes at once lock the rows in the same order.
    return prisma.$executeRaw(Prisma.sql`
        INSERT INTO store_page_openings (base, last_open_at)
        SELECT base, now() FROM unnest(${bases}::text[]) AS base
        ON CONFLICT (base) DO UPDATE SET last_open_at = excluded.last_open_at
    `)
}

/**
 * The same, for the ingest route. A failure is reported and the push goes on:
 * shoppers wait for the codes, and the next push notes the pages again.
 */
export async function noteOpenStorePagesBeforeIngest(): Promise<void> {
    try {
        await noteOpenStorePages()
    } catch (error) {
        Sentry.captureException(error, {
            tags: { operation: 'store-page-openings' },
        })
    }
}
