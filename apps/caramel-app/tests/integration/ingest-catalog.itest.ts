import { applyCatalogRows } from '@/lib/catalog/applyCatalogRows'
import type { IngestCatalogPayload } from '@/lib/catalog/ingestSchemas'
import { isReassignedCouponId } from '@/lib/catalog/reassignedCouponIds'
import { VISIBLE_COUPON_STATUSES } from '@/lib/coupons'
import { listStoreCoupons, listStoreSitemapEntries } from '@/lib/couponsRepo'
import prisma from '@/lib/prisma'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'

// W3b integration — applyCatalogRows exercised against the REAL prisma client +
// live local Postgres (:28005), catalog tables migrated (the harness/CI runs
// `prisma migrate deploy` first, which also applies the synthetic seed). Covers
// the three behaviours the route unit test can't reach: only-if-newer, the >20%
// tombstone force-gate, and transaction rollback on a mid-array failure. Test
// rows use a private 8000xxxxx id range so they never collide with the seed
// (900000xxx) or the W1 signal test (999000xxx); all are deleted after each test.

type IngestCoupon = IngestCatalogPayload['coupons'][number]

const VISIBLE_STATUS = [...VISIBLE_COUPON_STATUSES][0]!

function coupon(
    id: string,
    updatedAt: string,
    over: Partial<IngestCoupon> = {},
): IngestCoupon {
    return {
        id,
        code: `CODE-${id}`,
        site: 'ebay.com',
        title: `t-${id}`,
        description: 'd',
        rating: 0,
        discount_type: null,
        discount_amount: null,
        expiry: null,
        expired: false,
        times_used: 0,
        last_time_used: null,
        status: VISIBLE_STATUS,
        verification_message: null,
        updated_at: new Date(updatedAt),
        ...over,
    }
}

function push(coupons: IngestCoupon[], force = false): IngestCatalogPayload {
    return { coupons, storeConfigs: [], sources: [], force }
}

async function countVisible() {
    return prisma.coupon.count({
        where: { expired: false, status: { in: [...VISIBLE_COUPON_STATUSES] } },
    })
}

async function cleanup() {
    await prisma.coupon.deleteMany({ where: { id: { startsWith: '8000' } } })
}

afterEach(cleanup)
afterAll(async () => {
    await cleanup()
    await prisma.$disconnect()
})

describe('applyCatalogRows — only-if-newer (real pg :28005)', () => {
    it('ignores an older-updated_at re-push and applies a newer one', async () => {
        const id = '800000001'

        const r1 = await applyCatalogRows(
            push([coupon(id, '2026-07-14T12:00:00.000Z', { title: 't-v2' })]),
        )
        expect(r1.gated).toBe(false)
        if (r1.gated) return
        expect(r1.coupons.inserted).toBe(1)

        // Same id, OLDER timestamp → skipped, stored row unchanged.
        const r2 = await applyCatalogRows(
            push([coupon(id, '2026-07-14T06:00:00.000Z', { title: 't-OLD' })]),
        )
        expect(r2.gated).toBe(false)
        if (r2.gated) return
        expect(r2.coupons.skippedOlder).toBe(1)
        expect(r2.coupons.updated).toBe(0)
        expect((await prisma.coupon.findUnique({ where: { id } }))?.title).toBe(
            't-v2',
        )

        // Same id, NEWER timestamp → applied.
        const r3 = await applyCatalogRows(
            push([coupon(id, '2026-07-14T18:00:00.000Z', { title: 't-v3' })]),
        )
        expect(r3.gated).toBe(false)
        if (r3.gated) return
        expect(r3.coupons.updated).toBe(1)
        expect((await prisma.coupon.findUnique({ where: { id } }))?.title).toBe(
            't-v3',
        )
    })
})

describe('applyCatalogRows — an id that holds a different coupon is never overwritten (real pg)', () => {
    // Prod 2026-10-18: the bridge-sync seed (dev coupons DB) and the prod
    // pipeline DB minted the same ids for different coupons, e.g. 103346 is
    // vitabiotics.com GPN10 in the catalog and unbounce.com JhonDodo88 in the
    // pipeline. A newer pipeline row must not replace the stored coupon.
    it('skips a newer push whose site and code differ, and the stored row stays byte-for-byte', async () => {
        const id = '800000095'
        await applyCatalogRows(
            push([
                coupon(id, '2026-08-03T02:33:07.000Z', {
                    site: 'vitabiotics.com',
                    code: 'GPN10',
                    status: 'pending',
                }),
            ]),
        )
        const before = await prisma.coupon.findUnique({ where: { id } })

        const r = await applyCatalogRows(
            push([
                coupon(id, '2026-10-18T10:05:30.000Z', {
                    site: 'unbounce.com',
                    code: 'JhonDodo88',
                    title: 'Unbounce Referral Code',
                    description: 'Refer a friend',
                    status: 'invalid',
                }),
            ]),
        )
        expect(r.gated).toBe(false)
        if (r.gated) return
        expect(r.coupons.skippedIdMismatch).toBe(1)
        expect(r.coupons.updated).toBe(0)
        expect(r.coupons.tombstoned).toBe(0)
        expect(await prisma.coupon.findUnique({ where: { id } })).toEqual(
            before,
        )
    })

    it('still updates the same coupon when only the letter case of the code differs', async () => {
        const id = '800000096'
        await applyCatalogRows(
            push([coupon(id, '2026-07-14T12:00:00.000Z', { code: 'save10' })]),
        )

        const r = await applyCatalogRows(
            push([
                coupon(id, '2026-07-14T18:00:00.000Z', {
                    code: 'SAVE10',
                    site: 'eBay.com',
                    title: 't-v2',
                }),
            ]),
        )
        expect(r.gated).toBe(false)
        if (r.gated) return
        expect(r.coupons.updated).toBe(1)
        expect(r.coupons.skippedIdMismatch).toBe(0)
        const row = await prisma.coupon.findUnique({ where: { id } })
        expect(row?.title).toBe('t-v2')
        expect(row?.code).toBe('SAVE10')
        expect(row?.site).toBe('ebay.com')
    })
})

describe('applyCatalogRows — insertOnly never touches a stored coupon (real pg)', () => {
    // Prod 2026-12-14: the pipeline's listed-pending push carried a fresh scrape
    // updated_at, so the plain upsert turned Verified codes into pending.
    it('keeps a stored verdict byte-for-byte, inserts the new id, and names the mismatched id', async () => {
        const kept = '800000201'
        const clash = '800000202'
        const fresh = '800000203'
        await applyCatalogRows(
            push([
                coupon(kept, '2026-07-26T18:15:26.000Z', {
                    site: 'fwrd.com',
                    code: 'CANDY',
                    status: 'valid',
                    verification_message: 'Discount code applied successfully',
                }),
                coupon(clash, '2026-08-03T02:33:07.000Z', {
                    site: 'vitabiotics.com',
                    code: 'GPN10',
                    status: 'pending',
                }),
            ]),
        )
        const keptBefore = await prisma.coupon.findUnique({
            where: { id: kept },
        })

        const r = await applyCatalogRows({
            ...push([
                coupon(kept, '2026-12-14T20:29:21.000Z', {
                    site: 'fwrd.com',
                    code: 'CANDY',
                    status: 'pending',
                    title: 'scraped wording',
                }),
                coupon(clash, '2026-12-14T20:29:21.000Z', {
                    site: 'splashwines.com',
                    code: 'ADCCJ',
                    status: 'pending',
                }),
                coupon(fresh, '2026-12-14T20:29:21.000Z', {
                    status: 'pending',
                }),
            ]),
            insertOnly: true,
        })
        expect(r.gated).toBe(false)
        if (r.gated) return
        expect(r.coupons.inserted).toBe(1)
        expect(r.coupons.updated).toBe(0)
        expect(r.coupons.skippedExisting).toBe(1)
        expect(r.coupons.skippedIdMismatchIds).toEqual([clash])
        expect(await prisma.coupon.findUnique({ where: { id: kept } })).toEqual(
            keptBefore,
        )
        expect(
            (await prisma.coupon.findUnique({ where: { id: fresh } }))?.status,
        ).toBe('pending')
    })
})

describe('applyCatalogRows — reassignCollidingIds re-keys a colliding coupon (real pg, T-27546)', () => {
    // A unique site so the re-keyed rows (ids from the real
    // catalog_reassigned_coupon_id_seq, outside the 8000 test range) are
    // found and removed after each test.
    const SITE = 'reassign-itest.example'
    afterEach(async () => {
        await prisma.coupon.deleteMany({ where: { site: SITE } })
    })

    it('inserts the coupon under a sequence id, leaves the seed row untouched, and a second push inserts nothing', async () => {
        const clash = '800000081'
        await applyCatalogRows(
            push([
                coupon(clash, '2026-08-03T02:33:07.000Z', {
                    site: 'vitabiotics.com',
                    code: 'GPN10',
                    status: 'pending',
                }),
            ]),
        )
        const seedBefore = await prisma.coupon.findUnique({
            where: { id: clash },
        })
        const pushed = coupon(clash, '2026-12-14T20:29:21.000Z', {
            site: SITE,
            code: 'NEWYEAR',
            status: 'pending',
        })

        const first = await applyCatalogRows({
            ...push([pushed]),
            insertOnly: true,
            reassignCollidingIds: true,
        })
        expect(first.gated).toBe(false)
        if (first.gated) return
        expect(first.coupons.inserted).toBe(1)
        expect(first.coupons.reassigned).toBe(1)
        expect(first.coupons.skippedIdMismatch).toBe(0)
        expect(first.coupons.reassignedIds).toHaveLength(1)
        const catalogId = first.coupons.reassignedIds[0]?.catalogId ?? ''
        expect(isReassignedCouponId(catalogId)).toBe(true)
        const inserted = await prisma.coupon.findUnique({
            where: { id: catalogId },
        })
        expect(inserted?.site).toBe(SITE)
        expect(inserted?.code).toBe('NEWYEAR')
        expect(inserted?.supplierId).toBe(clash)
        expect(
            await prisma.coupon.findUnique({ where: { id: clash } }),
        ).toEqual(seedBefore)

        const second = await applyCatalogRows({
            ...push([pushed]),
            insertOnly: true,
            reassignCollidingIds: true,
        })
        if (second.gated) return
        expect(second.coupons.inserted).toBe(0)
        expect(second.coupons.skippedExisting).toBe(1)
        expect(second.coupons.reassignedIds).toEqual([{ id: clash, catalogId }])
        expect(await prisma.coupon.count({ where: { site: SITE } })).toBe(1)
    })

    it('leaves a coupon already listed under another id alone (no duplicate)', async () => {
        const clash = '800000082'
        const listed = '800000083'
        await applyCatalogRows(
            push([
                coupon(clash, '2026-08-03T02:33:07.000Z', {
                    site: 'vitabiotics.com',
                    code: 'GPN20',
                }),
                coupon(listed, '2026-08-03T02:33:07.000Z', {
                    site: SITE,
                    code: 'spring',
                }),
            ]),
        )

        const r = await applyCatalogRows({
            ...push([
                coupon(clash, '2026-12-14T20:29:21.000Z', {
                    site: SITE,
                    code: 'SPRING',
                    status: 'pending',
                }),
            ]),
            insertOnly: true,
            reassignCollidingIds: true,
        })
        if (r.gated) return
        expect(r.coupons.inserted).toBe(0)
        expect(r.coupons.skippedIdMismatchIds).toEqual([clash])
        expect(r.coupons.reassignedIds).toEqual([])
        expect(await prisma.coupon.count({ where: { site: SITE } })).toBe(1)
    })
})

describe('applyCatalogRows — adoptCollidingIds brings a tested code to the row that lists it (real pg, T-5016)', () => {
    const SITE = 'adopt-itest.example'
    const CLASH = '800000085'
    const TWIN = '80086' // inside the colliding band
    const verdict = (over: Partial<Parameters<typeof coupon>[2]> = {}) =>
        coupon(CLASH, '2026-12-20T09:00:00.000Z', {
            site: SITE,
            code: 'NEWYEAR',
            status: 'valid',
            ...over,
        })
    const read = (id: string) => prisma.coupon.findUnique({ where: { id } })
    beforeEach(async () => {
        await applyCatalogRows(
            push([
                coupon(CLASH, '2026-08-03T02:33:07.000Z', {
                    site: 'vitabiotics.com',
                    code: 'GPN10',
                    status: 'pending',
                }),
                coupon(TWIN, '2026-08-03T02:33:07.000Z', {
                    site: SITE,
                    code: 'NewYear',
                    status: 'pending',
                }),
            ]),
        )
    })
    afterEach(async () => {
        await prisma.coupon.deleteMany({ where: { site: SITE } })
    })

    it('a dry run answers the counts and leaves both rows byte-for-byte', async () => {
        const before = [await read(CLASH), await read(TWIN)]

        const dry = await applyCatalogRows({
            ...push([verdict()]),
            adoptCollidingIds: true,
            dryRun: true,
        })

        expect(dry.gated).toBe(false)
        if (dry.gated) return
        expect(dry.coupons).toMatchObject({ updated: 1, adopted: 1 })
        expect([await read(CLASH), await read(TWIN)]).toEqual(before)
    })

    it('updates the listing row, keeps the row that holds the id, and a later push without the flag reaches it too', async () => {
        const holder = await read(CLASH)

        const first = await applyCatalogRows({
            ...push([verdict()]),
            adoptCollidingIds: true,
        })

        expect(first.gated).toBe(false)
        if (first.gated) return
        expect(first.coupons).toMatchObject({
            updated: 1,
            adopted: 1,
            reassigned: 0,
            reassignedIds: [{ id: CLASH, catalogId: TWIN }],
        })
        expect(await read(TWIN)).toMatchObject({
            status: 'valid',
            supplierId: CLASH,
        })
        expect(await read(CLASH)).toEqual(holder)

        // force: one hidden code is more than 20 % of this small catalog.
        await applyCatalogRows(
            push(
                [
                    coupon(CLASH, '2026-12-21T09:00:00.000Z', {
                        site: SITE,
                        code: 'NEWYEAR',
                        status: 'invalid',
                    }),
                ],
                true,
            ),
        )
        expect(await read(TWIN)).toMatchObject({ status: 'invalid' })
        expect(await read(CLASH)).toEqual(holder)
        expect(await prisma.coupon.count({ where: { site: SITE } })).toBe(1)
    })

    it("never takes over a shopper's code", async () => {
        await prisma.coupon.update({
            where: { id: TWIN },
            data: { submissionSource: 'manual' },
        })

        const result = await applyCatalogRows({
            ...push([verdict()]),
            adoptCollidingIds: true,
        })

        expect(result.gated).toBe(false)
        if (result.gated) return
        expect(result.coupons).toMatchObject({
            updated: 0,
            adopted: 0,
            skippedIdMismatchIds: [CLASH],
        })
        expect(await read(TWIN)).toMatchObject({
            status: 'pending',
            supplierId: null,
        })
    })
})

describe('applyCatalogRows — new_customers_only survives a push that omits it (real pg)', () => {
    // Owner decision 2026-10-19 (T-2956): the app labels kept referral codes
    // "New customers only". The pipeline does not send the flag, so its pushes
    // must leave a stored flag alone; only an explicit true/false changes it.
    it('keeps a stored true across a newer push without the flag, and clears it only on an explicit false', async () => {
        const id = '800000094'
        await applyCatalogRows(
            push([
                coupon(id, '2026-10-19T08:00:00.000Z', {
                    new_customers_only: true,
                }),
            ]),
        )
        expect(
            (await prisma.coupon.findUnique({ where: { id } }))
                ?.newCustomersOnly,
        ).toBe(true)

        const r = await applyCatalogRows(
            push([coupon(id, '2026-10-19T09:00:00.000Z', { title: 't-v2' })]),
        )
        expect(r.gated).toBe(false)
        if (r.gated) return
        expect(r.coupons.updated).toBe(1)
        const kept = await prisma.coupon.findUnique({ where: { id } })
        expect(kept?.title).toBe('t-v2')
        expect(kept?.newCustomersOnly).toBe(true)

        await applyCatalogRows(
            push([
                coupon(id, '2026-10-19T10:00:00.000Z', {
                    new_customers_only: false,
                }),
            ]),
        )
        expect(
            (await prisma.coupon.findUnique({ where: { id } }))
                ?.newCustomersOnly,
        ).toBe(false)
    })

    it('a row inserted without the flag stores NULL (unknown), which reads as no label', async () => {
        const id = '800000093'
        await applyCatalogRows(
            push([
                coupon(id, '2026-10-19T08:00:00.000Z', { site: 'kikoff.com' }),
            ]),
        )
        expect(
            (await prisma.coupon.findUnique({ where: { id } }))
                ?.newCustomersOnly,
        ).toBeNull()
        const { coupons } = await listStoreCoupons('kikoff.com', 50)
        expect(coupons.find(c => c.id === id)?.newCustomersOnly).toBe(false)
    })
})

describe('applyCatalogRows — a partial store_config never deletes a selector', () => {
    // The producer's served rows are SPARSE (measured 2026-08-14 over 2,132 stores:
    // dismiss_button_xpath null on 97.8%, show_input_xpath on 74.6%), and the schema
    // explicitly allows "a producer may push a partial config (only the fields it
    // re-derived)". The upsert used to write every column verbatim, so those absent
    // fields DELETED what this table was serving — 8 domains lost a field that day,
    // and nothing else writes this table, so the value never came back.
    const store = 'itest-null-preserve.example'

    it('leaves a column alone when the push omits it, and clears it only on an explicit empty string', async () => {
        // Full config first.
        const r1 = await applyCatalogRows({
            coupons: [],
            sources: [],
            force: false,
            storeConfigs: [
                {
                    store_name: store,
                    coupon_input_xpath: 'input#code',
                    apply_button_xpath: 'button#apply',
                    show_input_xpath: 'a#reveal',
                    price_container_xpath: '.total',
                    updated_at: new Date('2026-07-14T12:00:00.000Z'),
                },
            ],
        })
        expect(r1.gated).toBe(false)

        // A later, PARTIAL push: it re-derived the two required selectors and has no
        // opinion on the rest. The omitted columns must survive.
        const r2 = await applyCatalogRows({
            coupons: [],
            sources: [],
            force: false,
            storeConfigs: [
                {
                    store_name: store,
                    coupon_input_xpath: 'input#code-v2',
                    apply_button_xpath: 'button#apply',
                    updated_at: new Date('2026-07-14T18:00:00.000Z'),
                },
            ],
        })
        expect(r2.gated).toBe(false)

        const kept = await prisma.storeConfig.findUnique({
            where: { storeName: store },
        })
        expect(kept?.couponInputXpath).toBe('input#code-v2') // re-derived → applied
        expect(kept?.showInputXpath).toBe('a#reveal') // omitted → PRESERVED
        expect(kept?.priceContainerXpath).toBe('.total') // omitted → PRESERVED

        // Deleting is still possible, but it has to be SAID: '' is the tombstone.
        const r3 = await applyCatalogRows({
            coupons: [],
            sources: [],
            force: false,
            storeConfigs: [
                {
                    store_name: store,
                    coupon_input_xpath: 'input#code-v2',
                    apply_button_xpath: 'button#apply',
                    show_input_xpath: '',
                    updated_at: new Date('2026-07-15T00:00:00.000Z'),
                },
            ],
        })
        expect(r3.gated).toBe(false)

        const cleared = await prisma.storeConfig.findUnique({
            where: { storeName: store },
        })
        expect(cleared?.showInputXpath).toBeNull() // explicit '' → cleared
        expect(cleared?.priceContainerXpath).toBe('.total') // still untouched
    })

    afterEach(async () => {
        await prisma.storeConfig.deleteMany({
            where: { storeName: { startsWith: 'itest-' } },
        })
    })
})

describe('applyCatalogRows — >20% tombstone force-gate', () => {
    it('refuses a >20% tombstoning push without force, applies it with force', async () => {
        // M = before + 3 visible test coupons guarantees expiring all of them
        // exceeds 20% of the whole visible catalog (seed + these) regardless of
        // the seed size: M > 0.2 * (before + M) ⟺ 0.8M > 0.2·before, and
        // M = before + 3 > 0.25·before always holds.
        const before = await countVisible()
        const m = before + 3
        const ids = Array.from(
            { length: m },
            (_, i) => `800010${String(i).padStart(3, '0')}`,
        )

        const seeded = await applyCatalogRows(
            push(ids.map(id => coupon(id, '2026-07-14T12:00:00.000Z'))),
        )
        expect(seeded.gated).toBe(false)
        if (seeded.gated) return
        expect(seeded.coupons.inserted).toBe(m)

        const tombstone = ids.map(id =>
            coupon(id, '2026-07-14T18:00:00.000Z', {
                expired: true,
                status: 'expired',
            }),
        )

        // Without force → gated, nothing applied (all still visible).
        const gated = await applyCatalogRows(push(tombstone, false))
        expect(gated.gated).toBe(true)
        if (!gated.gated) return
        expect(gated.gate.wouldTombstone).toBe(m)
        expect(
            await prisma.coupon.count({
                where: { id: { in: ids }, expired: false },
            }),
        ).toBe(m)

        // With force → applied.
        const forced = await applyCatalogRows(push(tombstone, true))
        expect(forced.gated).toBe(false)
        if (forced.gated) return
        expect(forced.coupons.tombstoned).toBe(m)
        expect(
            await prisma.coupon.count({
                where: { id: { in: ids }, expired: true },
            }),
        ).toBe(m)
    })
})

describe('applyCatalogRows — transaction atomicity', () => {
    it('rolls back the whole push when a row fails mid-array (int4 overflow)', async () => {
        const goodId = '800000101'
        const badId = '800000102'
        const payload = push([
            coupon(goodId, '2026-07-14T12:00:00.000Z'),
            // times_used overflows int4 (max 2147483647): passes zod (a valid JS
            // non-negative int) but fails the INSERT inside the transaction.
            coupon(badId, '2026-07-14T12:00:00.000Z', {
                times_used: 3_000_000_000,
            }),
        ])

        await expect(applyCatalogRows(payload)).rejects.toThrow()
        // The good row must NOT have persisted — the transaction rolled back.
        expect(
            await prisma.coupon.findUnique({ where: { id: goodId } }),
        ).toBeNull()
    })
})

describe('applyCatalogRows — site is stored lowercase, so the canonical (lowercase) store page finds it', () => {
    // Prod 2026-09-11: `eNasco.com` rows were unreachable from /coupons/enasco.com
    // AND /coupons/eNasco.com (case-sensitive `site = $base` on a lowercased
    // base). A private `.example`-free but still made-up host so it cannot
    // collide with the seed or any other suite's rows.
    const mixedCase = 'ITest-MixedCase-Store.test'
    const lower = 'itest-mixedcase-store.test'

    it('stores the lowercase site, and listStoreCoupons/listStoreSitemapEntries see it under the lowercase base', async () => {
        const id = '800000090'
        const r = await applyCatalogRows(
            push([coupon(id, '2026-07-14T12:00:00.000Z', { site: mixedCase })]),
        )
        expect(r.gated).toBe(false)

        expect((await prisma.coupon.findUnique({ where: { id } }))?.site).toBe(
            lower,
        )

        // The page read: a mixed-case caller is lowercased before binding.
        const viaMixed = await listStoreCoupons(mixedCase, 5)
        const viaLower = await listStoreCoupons(lower, 5)
        expect(viaLower.total).toBe(1)
        expect(viaMixed.total).toBe(1)
        expect(viaLower.coupons[0]?.id).toBe(id)

        // The sitemap read groups it under the lowercase site.
        const entries = await listStoreSitemapEntries(5000)
        expect(entries.find(e => e.site === lower)?.coupon_count).toBe(1)
        expect(entries.find(e => e.site === mixedCase)).toBeUndefined()
    })

    it('a null site stays null (the column is nullable; nothing is invented)', async () => {
        const id = '800000091'
        await applyCatalogRows(
            push([coupon(id, '2026-07-14T12:00:00.000Z', { site: null })]),
        )
        expect(
            (await prisma.coupon.findUnique({ where: { id } }))?.site,
        ).toBeNull()
    })
})
