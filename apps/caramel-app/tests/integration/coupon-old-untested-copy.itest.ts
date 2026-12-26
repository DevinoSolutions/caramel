import {
    countCouponsForStores,
    getVisibleCoupon,
    listCoupons,
    listNeighbourStoreRows,
    listStoreCoupons,
    listStoreSitemapEntries,
} from '@/lib/couponsRepo'
import prisma from '@/lib/prisma'
import { STORE_SITEMAP_ROW_LIMIT } from '@/lib/seo/sitemapStores'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// A store's code can sit in the catalog twice: the untested row a source listed
// and the row the checker tested (T-29375). Run for REAL against a live
// migrated Postgres: the untested copy is left out of every list and every
// shown number, and still counted where only Google's index decision reads it.
//
// Private sites + id range (988300xxx), removed afterwards.

const SITE = 'old-copies.example'
const OTHER_SITE = 'old-copies-other.example'

type Fixture = {
    id: string
    code: string
    status: string
    site?: string
    expired?: boolean
    submissionSource?: string
    lastRealTryResult?: string
    shown: boolean
}

const FIXTURES: Fixture[] = [
    // refused by the checker: the untested copy goes with it
    { id: '988300001', code: 'REFUSED', status: 'invalid', shown: false },
    { id: '988300002', code: 'refused', status: 'pending', shown: false },
    // proven: one row, not two
    { id: '988300003', code: 'PROVEN', status: 'valid', shown: true },
    { id: '988300004', code: 'PROVEN', status: 'pending', shown: false },
    // ran out: the untested copy is as dead as the row that says so
    {
        id: '988300005',
        code: 'RANOUT',
        status: 'pending',
        expired: true,
        shown: false,
    },
    { id: '988300006', code: 'RANOUT', status: 'pending', shown: false },
    // a check that proved nothing keeps the code on the page, once
    { id: '988300007', code: 'NOVERDICT', status: 'retry', shown: true },
    { id: '988300008', code: 'NOVERDICT', status: 'pending', shown: false },
    // never tested at all
    { id: '988300009', code: 'UNTESTED', status: 'pending', shown: true },
    // a shopper's own submission stays
    { id: '988300010', code: 'SHOPPER', status: 'invalid', shown: false },
    {
        id: '988300011',
        code: 'SHOPPER',
        status: 'pending',
        submissionSource: 'manual',
        shown: true,
    },
    // the shop took it on its last real try: that outranks an older refusal
    { id: '988300012', code: 'TOOKIT', status: 'invalid', shown: false },
    {
        id: '988300013',
        code: 'TOOKIT',
        status: 'pending',
        lastRealTryResult: 'works',
        shown: true,
    },
    // the same code refused at ANOTHER store says nothing about this one
    { id: '988300014', code: 'ELSEWHERE', status: 'pending', shown: true },
    {
        id: '988300015',
        code: 'ELSEWHERE',
        status: 'invalid',
        site: OTHER_SITE,
        shown: false,
    },
]
const IDS = FIXTURES.map(f => f.id)
const SHOWN = FIXTURES.filter(f => f.shown).map(f => f.id)
/** Every row whose own status is visible: what the index decision counts. */
const STATUS_VISIBLE = FIXTURES.filter(
    f => !f.site && !f.expired && f.status !== 'invalid',
)

const cleanup = () => prisma.coupon.deleteMany({ where: { id: { in: IDS } } })

beforeAll(async () => {
    await cleanup()
    await prisma.coupon.createMany({
        data: FIXTURES.map(f => ({
            id: f.id,
            code: f.code,
            site: f.site ?? SITE,
            title: `Old-copy fixture ${f.id}`,
            description: 'fixture',
            rating: 1,
            status: f.status,
            expired: f.expired ?? false,
            submissionSource: f.submissionSource ?? null,
            lastRealTryResult: f.lastRealTryResult ?? null,
        })),
    })
})
afterAll(cleanup)

const sorted = (ids: string[]) => [...ids].sort()

describe('an untested copy of a tested code (real pg :28005)', () => {
    it('is on neither the store page nor in the extension listing', async () => {
        const page = await listStoreCoupons(SITE, 50)
        expect(sorted(page.coupons.map(c => c.id))).toEqual(sorted(SHOWN))
        expect(page.total).toBe(SHOWN.length)

        const listing = await listCoupons({
            baseSite: SITE,
            limit: 50,
            skip: 0,
        })
        expect(sorted(listing.coupons.map(c => c.id))).toEqual(sorted(SHOWN))
        expect(listing.total).toBe(SHOWN.length)
    })

    it('cannot be opened by its id, while the shown one can', async () => {
        expect(await getVisibleCoupon('988300002')).toBeNull()
        expect((await getVisibleCoupon('988300003'))?.id).toBe('988300003')
    })

    it('is in no shown count, and in the one Google is decided by', async () => {
        const { facts } = await listStoreCoupons(SITE, 1)
        expect(facts.indexabilityCodes).toBe(STATUS_VISIBLE.length)
        expect(facts.indexabilityCodes).toBeGreaterThan(SHOWN.length)
        expect((await countCouponsForStores([SITE])).get(SITE)).toBe(
            SHOWN.length,
        )

        const rows = [
            ...(await listStoreSitemapEntries(STORE_SITEMAP_ROW_LIMIT)),
            ...(await listNeighbourStoreRows('old-copies.exampla', 5)).after,
            ...(await listNeighbourStoreRows('old-copies.examplf', 5)).before,
        ].filter(row => row.site === SITE)
        expect(rows).toHaveLength(3)
        for (const row of rows) {
            expect(row.coupon_count).toBe(SHOWN.length)
            expect(row.indexability_count).toBe(STATUS_VISIBLE.length)
            expect(row.proven_count).toBe(1)
        }
    })
})
