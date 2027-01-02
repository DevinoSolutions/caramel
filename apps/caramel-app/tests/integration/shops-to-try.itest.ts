import { listShopsToTry } from '@/lib/couponsRepo'
import prisma from '@/lib/prisma'
import { REAL_TRIES_COUNT_SINCE } from '@/lib/shopsToTry'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// The read behind the welcome page's "Try it now" block, for REAL against a live
// migrated Postgres: which shops may be shown. Private shops + id range, removed
// afterwards. The clock is the database's own, so every age is relative to now.

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const ago = (ms: number) => new Date(Date.now() - ms)
// A pipeline try counts from REAL_TRIES_COUNT_SINCE on; stay on the right side
// of it on any day this runs.
const AFTER_START = new Date(
    Math.max(Date.now() - HOUR, REAL_TRIES_COUNT_SINCE.getTime() + 1000),
)

type Code = {
    status?: string
    expired?: boolean
    tried?: [Date, 'works' | 'refused']
    worked?: Date
    failed?: Date
    /** What the pipeline's own try had in the cart. */
    cart?: string
}
const SHOPS: Record<string, { config?: boolean; codes: Code[] }> = {
    // Shown: the pipeline's own try worked.
    'try-pipeline.test': { codes: [{ tried: [AFTER_START, 'works'] }] },
    // Shown first, though others worked later: three codes worked at a
    // shopper's checkout.
    'try-shoppers.test': {
        codes: [
            { worked: ago(2 * DAY) },
            { worked: ago(3 * DAY) },
            { worked: ago(3 * DAY) },
        ],
    },
    // Shown too: two codes, though the newest of them is five days old.
    'try-two-codes.test': {
        codes: [{ worked: ago(5 * DAY) }, { worked: ago(6 * DAY) }],
    },
    // Shown before the next one, though it has fewer codes: they worked on two
    // different carts.
    'try-two-carts.test': {
        codes: [
            { tried: [AFTER_START, 'works'], cart: '1 item / 52.00 USD' },
            { tried: [AFTER_START, 'works'], cart: '2 items / 75.50 USD' },
        ],
    },
    // Three codes, all on the same single item.
    'try-one-cart.test': {
        codes: [
            { tried: [AFTER_START, 'works'], cart: '1 item / 45.00 USD' },
            { tried: [AFTER_START, 'works'], cart: '1 item / 45.00 USD' },
            { tried: [AFTER_START, 'works'], cart: '1 item / 45.00 USD' },
        ],
    },
    // Everything fits, but nobody knows the name.
    'nobody-knows-it.test': {
        codes: [
            { worked: ago(HOUR) },
            { worked: ago(HOUR) },
            { worked: ago(HOUR) },
        ],
    },
    // Shown: it was refused once, and worked again since.
    'try-recovered.test': {
        codes: [{ failed: ago(5 * DAY), worked: ago(4 * DAY) }],
    },
    // The extension has no config there, so nothing would happen.
    'no-config.test': { config: false, codes: [{ worked: ago(HOUR) }] },
    // Worked, and refused since: by a shopper, and by the pipeline.
    'refused-shopper.test': {
        codes: [{ worked: ago(3 * HOUR), failed: ago(2 * HOUR) }],
    },
    'refused-pipeline.test': {
        codes: [{ worked: ago(2 * DAY), tried: [ago(DAY), 'refused'] }],
    },
    'too-old.test': { codes: [{ worked: ago(8 * DAY) }] },
    'older-try.test': {
        codes: [
            {
                tried: [
                    new Date(REAL_TRIES_COUNT_SINCE.getTime() - HOUR),
                    'works',
                ],
            },
        ],
    },
    'not-valid.test': {
        codes: [
            { status: 'product_restriction', worked: ago(HOUR) },
            { status: 'invalid', worked: ago(HOUR) },
            { expired: true, worked: ago(HOUR) },
        ],
    },
    'never-tried.test': { codes: [{}] },
}
const SITES = Object.keys(SHOPS)
const KNOWN = SITES.map(site => site.split('.')[0]!).filter(
    label => label !== 'nobody-knows-it',
)
const FIRST_ID = 988292000

async function cleanup() {
    const ids = await prisma.coupon.findMany({
        where: { site: { in: SITES } },
        select: { id: true },
    })
    await prisma.couponSignal.deleteMany({
        where: { couponId: { in: ids.map(c => String(c.id)) } },
    })
    await prisma.coupon.deleteMany({ where: { site: { in: SITES } } })
    await prisma.storeConfig.deleteMany({ where: { storeName: { in: SITES } } })
}

beforeAll(async () => {
    await cleanup()
    let id = FIRST_ID
    for (const [site, { config = true, codes }] of Object.entries(SHOPS)) {
        if (config) {
            await prisma.storeConfig.create({
                data: {
                    storeName: site,
                    couponInputXpath: '#coupon',
                    applyButtonXpath: '#apply',
                },
            })
        }
        for (const code of codes) {
            const couponId = String(++id)
            await prisma.coupon.create({
                data: {
                    id: couponId,
                    site,
                    code: `TRY${couponId}`,
                    title: '10% off',
                    description: 'd',
                    rating: 0,
                    discountType: 'PERCENTAGE',
                    discountAmount: 10,
                    status: code.status ?? 'valid',
                    expired: code.expired ?? false,
                    lastRealTryAt: code.tried?.[0],
                    lastRealTryResult: code.tried?.[1],
                    verificationMessage: code.cart
                        ? `Discount code accepted (Shopify cart.json; cart ${code.cart})`
                        : undefined,
                },
            })
            if (code.worked || code.failed) {
                await prisma.couponSignal.create({
                    data: {
                        couponId,
                        lastWorkedAt: code.worked,
                        lastFailedAt: code.failed,
                    },
                })
            }
        }
    }
})

afterAll(async () => {
    await cleanup()
    await prisma.$disconnect()
})

describe('listShopsToTry (real pg)', () => {
    it('shows only known shops with a config where a valid code worked at the last try: most different carts first, then most codes, then the newest', async () => {
        const rows = await listShopsToTry(10_000, KNOWN)
        expect(rows.map(r => r.site)).toEqual([
            'try-shoppers.test',
            'try-two-carts.test',
            'try-two-codes.test',
            'try-one-cart.test',
            'try-recovered.test',
            'try-pipeline.test',
        ])
        expect(rows[0]!.couponInput).toBe('#coupon')
        // UTC in, UTC out: two days ago, not two days and an offset.
        const age = Date.now() - rows[0]!.lastWorkedAt.getTime()
        expect(Math.abs(age - 2 * DAY)).toBeLessThan(5 * 60 * 1000)
    })

    it('honours the LIMIT', async () => {
        expect(await listShopsToTry(1, KNOWN)).toHaveLength(1)
    })

    it('shows nothing when no shop is known', async () => {
        expect(await listShopsToTry(10, [])).toEqual([])
    })
})
