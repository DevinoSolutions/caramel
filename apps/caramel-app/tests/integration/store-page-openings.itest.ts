import { listStoreCoupons } from '@/lib/couponsRepo'
import prisma from '@/lib/prisma'
import { KEEP_OPEN_DAYS } from '@/lib/seo/storeIndexability'
import {
    listRecentlyOpenStorePages,
    noteOpenStorePages,
} from '@/lib/seo/storePageOpenings'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// Real prisma + live Postgres, like sitemap-store-parity.itest.ts.
const OPEN = 'page-opening-open.com'
const THIN = 'page-opening-thin.com'
const IDS = ['990000000001', '990000000002', '990000000003', '990000000004']

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000)

async function clean() {
    await prisma.coupon.deleteMany({ where: { id: { in: IDS } } })
    await prisma.storePageOpening.deleteMany({})
}

describe('the pages that met the bar are remembered (real pg)', () => {
    beforeEach(async () => {
        await clean()
        await prisma.coupon.createMany({
            data: IDS.map((id, i) => ({
                id,
                code: `PAGEOPEN${i}`,
                site: i < 3 ? OPEN : THIN,
                title: '10% off',
                description: '10% off',
                rating: 0,
                status: 'valid',
                expired: false,
            })),
        })
    })
    afterEach(clean)

    it('notes an open page once per hour, and never a page below the bar', async () => {
        expect(await noteOpenStorePages()).toBeGreaterThan(0)
        const noted = await listRecentlyOpenStorePages()
        expect(noted.has(OPEN)).toBe(true)
        expect(noted.has(THIN)).toBe(false)
        expect(await noteOpenStorePages()).toBe(0)
    })

    it('the store page reads the same memory after its marks are gone', async () => {
        await noteOpenStorePages()
        await prisma.coupon.updateMany({
            where: { site: OPEN },
            data: { status: 'invalid' },
        })
        await prisma.coupon.update({
            where: { id: IDS[0]! },
            data: { status: 'unknown' },
        })
        const { facts, total } = await listStoreCoupons(OPEN, 20)
        expect([total, facts.provenCodes, facts.pageWasOpen]).toEqual([
            1,
            0,
            true,
        ])
        expect((await listStoreCoupons(THIN, 20)).facts.pageWasOpen).toBe(false)
    })

    it('forgets a page after KEEP_OPEN_DAYS, and a later note brings it back', async () => {
        await prisma.storePageOpening.create({
            data: { base: OPEN, lastOpenAt: daysAgo(KEEP_OPEN_DAYS + 1) },
        })
        expect((await listRecentlyOpenStorePages()).has(OPEN)).toBe(false)
        expect((await listStoreCoupons(OPEN, 20)).facts.pageWasOpen).toBe(false)
        await noteOpenStorePages()
        expect((await listRecentlyOpenStorePages()).has(OPEN)).toBe(true)
    })
})
