import {
    PROVEN_COUPON_STATUSES,
    RESTRICTED_COUPON_STATUSES,
    VISIBLE_COUPON_STATUSES,
} from '@/lib/coupons'
import {
    countCouponsForStores,
    getCouponStats,
    listActiveSources,
    listCoupons,
    listNeighbourStoreRows,
    listStoreCoupons,
    listStoreOptions,
    listStoreSitemapEntries,
    listSupportedStoreConfigs,
    searchSupportedSites,
} from '@/lib/couponsRepo'
import prisma from '@/lib/prisma'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// W4 integration — the flipped coupon READS exercised against the REAL prisma
// client + live local Postgres (:28005), catalog tables migrated + seeded (the
// harness/CI runs `prisma migrate deploy` first, which applies the synthetic
// catalog seed: 30 coupons in the 900000xxx id range across ebay/amazon/
// codecademy/walmart/target, 3 store_configs, 3 sources). This is the real
// proof the verbatim `$queryRaw` SQL actually runs and its rows parse back
// through couponsDb.ts's zod schemas (the `::int` casts return JS numbers, not
// the BigInt that z.number() would reject) — something the mocked unit tests
// can't reach.
//
// Robustness: this suite asserts against the deterministic seed, and is
// READ-ONLY except for the last describe, which inserts its own rows in a
// private 700072xxx id range and deletes them when it ends. Where a seeded value can be perturbed by a concurrently-running
// integration file, the assertion is scoped so it can't flake:
//   * ingest-catalog.itest.ts transiently inserts coupons on site 'ebay.com'
//     with ids in the 8000xxxxx range (times_used 0), deleted after each test.
//   * So coupon-level assertions filter to the seed's 9000000xx ids, and
//     source aggregates are asserted exactly only for the codecademy source
//     (which no other suite touches) and as lower bounds for the ebay/amazon
//     source. store_configs and the ACTIVE source set are never written by any
//     suite, so those are asserted exactly.

const VISIBLE = new Set<string>(VISIBLE_COUPON_STATUSES)

// The 25 seeded coupons that are VISIBLE (expired=false AND a visible status)
// and the 5 that are not — hand-derived from the seed migration.
const SEEDED_VISIBLE_IDS = [
    '900000001',
    '900000002',
    '900000003',
    '900000004',
    '900000006',
    '900000007',
    '900000009',
    '900000010',
    '900000011',
    '900000012',
    '900000013',
    '900000014',
    '900000016',
    '900000017',
    '900000018',
    '900000019',
    '900000020',
    '900000021',
    '900000023',
    '900000024',
    '900000025',
    '900000027',
    '900000028',
    '900000029',
    '900000030',
]
const SEEDED_NON_VISIBLE_IDS = [
    '900000005', // expired (status expired)
    '900000008', // invalid
    '900000015', // expired
    '900000022', // invalid
    '900000026', // expired
]

afterAll(async () => {
    await prisma.$disconnect()
})

describe('listCoupons — visible seed, ranking, exact row shape (real pg :28005)', () => {
    it('returns every visible seeded coupon (and no non-visible one) tested codes first, with the coerced row shape', async () => {
        // Large limit so a concurrent ebay insert can never push a seeded row
        // off the page; then filter to the seed's own id range.
        const { coupons } = await listCoupons({ limit: 500, skip: 0 })
        const seeded = coupons.filter(c => c.id.startsWith('9000000'))
        const seededIds = seeded.map(c => c.id)

        for (const id of SEEDED_VISIBLE_IDS) {
            expect(seededIds).toContain(id)
        }
        for (const id of SEEDED_NON_VISIBLE_IDS) {
            expect(seededIds).not.toContain(id)
        }

        // Every returned row carries a visible status and is not expired — the
        // predicate held for real.
        for (const c of seeded) {
            expect(VISIBLE.has(c.status)).toBe(true)
            expect(c.expired).toBe(false)
        }

        // Tested codes lead, then the restricted ones, then the unverified
        // rest, and rating decides among the unverified: the seeded subset
        // preserves the DB's relative order after filtering.
        const tier = (c: (typeof seeded)[number]) => {
            if (
                (PROVEN_COUPON_STATUSES as readonly string[]).includes(
                    c.status,
                ) ||
                c.minimumOrder !== null
            )
                return 0
            return (RESTRICTED_COUPON_STATUSES as readonly string[]).includes(
                c.status,
            )
                ? 1
                : 2
        }
        const tiers = seeded.map(tier)
        expect(new Set(tiers).size).toBeGreaterThan(1)
        expect(tiers).toEqual([...tiers].sort((a, b) => a - b))
        const unverified = seeded.filter(c => tier(c) === 2).map(c => c.rating)
        expect(unverified).toEqual([...unverified].sort((a, b) => b - a))

        // Exact coerced shape of a known row (LEARN40): TEXT id stays a
        // string, DOUBLE PRECISION rating/discount_amount are numbers,
        // INTEGER times_used is a number, discount_type upper-normalized.
        const learn40 = seeded.find(c => c.id === '900000017')
        expect(learn40).toEqual({
            id: '900000017',
            code: 'LEARN40',
            site: 'codecademy.com',
            title: '40% off Pro annual',
            description: 'Save 40% on a Codecademy Pro annual plan.',
            rating: 4.9,
            discount_type: 'PERCENTAGE',
            discount_amount: 40,
            expiry: '2026-12-31',
            expired: false,
            timesUsed: 415,
            status: 'valid',
            // The seeded row carries 'Verified working on 2026-07-13'; a valid
            // coupon's verifier text is never served (couponVerificationText.ts).
            verificationMessage: null,
            // No producer has flagged the seed row (NULL reads as false).
            newCustomersOnly: false,
            minimumOrder: null,
            minimumOrderCurrency: null,
        })
    })
})

describe('getCouponStats — verified census (real pg :28005)', () => {
    it("counts status='valid' coupons as plain numbers (the ::int cast, not BigInt) with the 7 seeded valid rows present", async () => {
        const stats = await getCouponStats()
        // ::int-cast aggregates come back as JS numbers; a dropped cast would
        // return BigInt and StatsRowSchema's z.number() would have thrown.
        expect(typeof stats.total).toBe('number')
        expect(typeof stats.expired).toBe('number')
        // 7 seeded coupons have status='valid' (001/009/010/016/017/023/027),
        // all non-expired. A concurrent suite may add more 'valid' rows, never
        // fewer, and never a valid+expired one — so total >= 7 and expired 0.
        expect(stats.total).toBeGreaterThanOrEqual(7)
        expect(stats.expired).toBe(0)
    })
})

describe('listSupportedStoreConfigs — flattened store_configs (real pg :28005)', () => {
    it('returns the 3 seeded stores in store_name order, with nullable xpaths preserved', async () => {
        const configs = await listSupportedStoreConfigs()
        expect(configs.map(c => c.store_name)).toEqual([
            'amazon.com',
            'codecademy.com',
            'ebay.com',
        ])

        // codecademy.com deliberately seeds two NULL xpaths (dismiss + remove)
        // to exercise the nullable columns end-to-end.
        const codecademy = configs.find(c => c.store_name === 'codecademy.com')
        expect(codecademy).toEqual({
            store_name: 'codecademy.com',
            show_input_xpath: '//button[@data-testid="add-coupon"]',
            dismiss_button_xpath: null,
            coupon_input_xpath: '//input[@name="couponCode"]',
            apply_button_xpath: '//button[@data-testid="apply-coupon"]',
            price_container_xpath: '//div[@data-testid="summary-total"]',
            success_indicator_xpath: '//div[@data-testid="coupon-success"]',
            error_indicator_xpath: '//div[@data-testid="coupon-error"]',
            coupon_remove_xpath: null,
            origin: null,
        })
    })
})

describe('listActiveSources — sources ⋈ coupons aggregates (real pg :28005)', () => {
    it('returns only ACTIVE sources with their JOIN aggregates as numbers', async () => {
        const sources = await listActiveSources()
        const byId = new Map(sources.map(s => [s.id, s]))

        // Exactly the 2 ACTIVE seeded sources — the REQUESTED one is excluded.
        expect(sources.map(s => s.id).sort()).toEqual([
            'seed-source-001',
            'seed-source-002',
        ])
        expect(byId.has('seed-source-003')).toBe(false)

        // codecademy source is untouched by any other suite → exact aggregates.
        // 6 coupons (900000017-022), SUM(times_used)=415+128+22+40+9+3=617,
        // none expired.
        const feedB = byId.get('seed-source-002')!
        expect(feedB.source).toBe('Caramel Sample Feed B')
        expect(feedB.websites).toEqual(['codecademy.com'])
        expect(feedB.status).toBe('ACTIVE')
        expect(feedB.total_coupons).toBe(6)
        expect(feedB.total_used).toBe(617)
        expect(feedB.total_expired).toBe(0)

        // ebay+amazon source: a concurrent suite can only ADD ebay coupons
        // (times_used 0), so assert lower bounds on the seeded aggregates and
        // that they are plain numbers (the ::int cast).
        const feedA = byId.get('seed-source-001')!
        expect(feedA.websites).toEqual(['ebay.com', 'amazon.com'])
        expect(typeof feedA.total_coupons).toBe('number')
        expect(feedA.total_coupons).toBeGreaterThanOrEqual(16)
        expect(feedA.total_used).toBeGreaterThanOrEqual(2357)
        expect(feedA.total_expired).toBeGreaterThanOrEqual(2)
    })
})

describe('listStoreSitemapEntries — per-site visible aggregates for the sitemap (real pg :28005)', () => {
    it('returns one row per visible site, sorted by site, with an ::int count that matches listCoupons and a real Date last_updated', async () => {
        const rows = await listStoreSitemapEntries(5000)

        // Non-null sites only, ascending — the GROUP BY / ORDER BY held for real.
        const sites = rows.map(r => r.site)
        for (const site of sites) expect(site).toBeTruthy()
        expect(sites).toEqual([...sites].sort())

        // codecademy.com is the store no other suite writes to, so its
        // aggregate is asserted exactly against the SAME visibility predicate
        // listCoupons applies: the sitemap count must equal the page count.
        const codecademy = rows.find(r => r.site === 'codecademy.com')
        expect(codecademy).toBeDefined()
        expect(Number.isInteger(codecademy!.coupon_count)).toBe(true)
        expect(codecademy!.coupon_count).toBeGreaterThan(0)
        expect(codecademy!.last_updated).toBeInstanceOf(Date)
        expect(Number.isNaN(codecademy!.last_updated.getTime())).toBe(false)
        const { total } = await listCoupons({
            baseSite: 'codecademy.com',
            limit: 1,
            skip: 0,
        })
        // listCoupons also matches subdomain rows (`*.codecademy.com`),
        // so compare against the sum over every raw site under that base.
        const underBase = rows
            .filter(
                r =>
                    r.site === 'codecademy.com' ||
                    r.site.endsWith('.codecademy.com'),
            )
            .reduce((sum, r) => sum + r.coupon_count, 0)
        expect(underBase).toBe(total)

        // LIMIT is bound (the sitemap's 5000 cap is a real bound, not decoration).
        expect(await listStoreSitemapEntries(2)).toHaveLength(2)
    })
})

describe('listStoreCoupons — the store page count and its FAQ facts in one aggregate (real pg :28005)', () => {
    it('counts percent-off and fixed-amount codes by the coupon-card badge rule, and agrees with listCoupons and the sitemap', async () => {
        // codecademy.com is written by no other suite. Its visible seed rows
        // mix upper-case 'PERCENTAGE' rows with a lower-case 'fixed' row
        // (PROMO7, $7 off), so the aggregate's UPPER() rule runs for real.
        const { total, facts } = await listStoreCoupons('codecademy.com', 5)

        // The expected facts, derived independently in JS from the rows
        // listCoupons serves (discount_type already upper-normalized there).
        const { coupons } = await listCoupons({
            baseSite: 'codecademy.com',
            limit: 500,
            skip: 0,
        })
        const hasAmount = (c: (typeof coupons)[number]) =>
            c.discount_amount !== null && c.discount_amount > 0
        const percentOff = coupons.filter(
            c =>
                c.discount_type === 'PERCENTAGE' &&
                hasAmount(c) &&
                c.discount_amount! < 100,
        )
        expect(total).toBe(coupons.length)
        expect(facts.percentOffCodes).toBe(percentOff.length)
        expect(facts.fixedAmountCodes).toBe(
            coupons.filter(
                c => c.discount_type !== 'PERCENTAGE' && hasAmount(c),
            ).length,
        )
        expect(facts.bestPercentOff).toBe(
            Math.max(...percentOff.map(c => c.discount_amount!)),
        )
        // Seed-pinned: LEARN40 is the best, PROMO7 the one fixed-amount code.
        expect(facts.bestPercentOff).toBe(40)
        expect(facts.fixedAmountCodes).toBe(1)
        // The thin-page bar's verified count, SQL-counted over ALL the store's
        // visible rows (not the 5 the page lists), and the same number the
        // sitemap's per-site aggregate carries.
        expect(facts.provenCodes).toBe(
            coupons.filter(c => c.status === 'valid').length,
        )

        // The "last updated" date is the sitemap's lastModified for the store.
        const sitemapRow = (await listStoreSitemapEntries(5000)).find(
            r => r.site === 'codecademy.com',
        )
        expect(sitemapRow!.proven_count).toBe(facts.provenCodes)
        expect(facts.lastUpdated).toBeInstanceOf(Date)
        expect(facts.lastUpdated!.getTime()).toBe(
            sitemapRow!.last_updated.getTime(),
        )
    })

    it('returns zero facts and nulls, not a parse error, for a store with no visible codes', async () => {
        const { total, facts } = await listStoreCoupons(
            'no-such-store.example',
            5,
        )
        expect(total).toBe(0)
        expect(facts).toEqual({
            percentOffCodes: 0,
            bestPercentOff: null,
            fixedAmountCodes: 0,
            provenCodes: 0,
            indexabilityCodes: 0,
            pageWasOpen: false,
            lastUpdated: null,
        })
    })
})

describe('listNeighbourStoreRows — alphabetical windows around a store (real pg :28005)', () => {
    it('returns the visible sites strictly before (nearest first) and after (nearest first) the base, each bounded by limit, as parsed aggregate rows', async () => {
        // The seed's visible sites, in order: amazon.com, codecademy.com,
        // ebay.com, target.com, walmart.com. Around ebay.com with limit 2 the
        // windows are exact — no other suite writes a site between them
        // (ingest-catalog only touches ebay.com itself, and files run serially).
        const { before, after } = await listNeighbourStoreRows('ebay.com', 2)

        expect(before.map(r => r.site)).toEqual([
            'codecademy.com',
            'amazon.com',
        ])
        expect(after.map(r => r.site)).toEqual(['target.com', 'walmart.com'])

        for (const row of [...before, ...after]) {
            // ::int count as a JS number ≥ 1 (a neighbour is always a store
            // with visible coupons), and a real Date for the newest updated_at.
            expect(Number.isInteger(row.coupon_count)).toBe(true)
            expect(row.coupon_count).toBeGreaterThan(0)
            expect(row.last_updated).toBeInstanceOf(Date)
        }

        // The window counts agree with the sitemap aggregate for the same site.
        const sitemapRows = await listStoreSitemapEntries(5000)
        const codecademy = sitemapRows.find(r => r.site === 'codecademy.com')
        expect(before[0]!.coupon_count).toBe(codecademy!.coupon_count)

        // The catalog's first site has an empty `before` window; the limit is
        // a real bound.
        const edge = await listNeighbourStoreRows('amazon.com', 1)
        expect(edge.before).toEqual([])
        expect(edge.after.map(r => r.site)).toEqual(['codecademy.com'])
    })
})

describe('searchSupportedSites — ranked store search (real pg :28005)', () => {
    const SEEDED_SITES = new Set([
        'amazon.com',
        'codecademy.com',
        'ebay.com',
        'target.com',
        'walmart.com',
    ])

    it('ranks an exact store first, then prefix matches, then shortest name', async () => {
        // The ranking is what keeps a short store (`on.com`) from losing its
        // slot under LIMIT 20 to longer names that contain it; the outer
        // SELECT around the DISTINCT is what makes that ORDER BY legal in
        // Postgres, which only a real query proves.
        const exact = (await searchSupportedSites('ebay.com')).map(r => r.site)
        expect(exact[0]).toBe('ebay.com')

        const rows = await searchSupportedSites('a')
        const seeded = rows
            .map(r => r.site)
            .filter((site): site is string => SEEDED_SITES.has(site ?? ''))
        expect(seeded).toEqual([
            'amazon.com',
            'ebay.com',
            'target.com',
            'walmart.com',
            'codecademy.com',
        ])
    })
})

// The public search boxes (/api/coupons `search` and `key_words`, the store
// autocomplete, the extension's supported-store search) put what was typed
// straight into an ILIKE pattern, so `%` and `_` were wildcards and `\`
// escaped the next character: a search for `%` listed every code, and `e_ay`
// found ebay.com (2026-09-27, fleet ILIKE sweep).
describe('search terms are matched literally, never as an ILIKE pattern (real pg :28005)', () => {
    const SEEDED_SITES = new Set([
        'amazon.com',
        'codecademy.com',
        'ebay.com',
        'target.com',
        'walmart.com',
    ])
    const seededSites = (rows: { site: string | null }[]) =>
        rows.map(r => r.site).filter(site => SEEDED_SITES.has(site ?? ''))

    // 900000001 says "10% off"; 900000002 is free shipping over $25 and holds
    // no `%` in its site, title, description or code.
    it('a coupon search for `%` finds the codes whose text holds a percent sign, not every code', async () => {
        const { coupons } = await listCoupons({
            search: '%',
            limit: 500,
            skip: 0,
        })
        const ids = coupons.map(c => c.id)
        expect(ids).toContain('900000001')
        expect(ids).not.toContain('900000002')
    })

    it('a keyword of `%` keeps only descriptions that hold a percent sign', async () => {
        const { coupons } = await listCoupons({
            keyWords: '%',
            limit: 500,
            skip: 0,
        })
        const ids = coupons.map(c => c.id)
        expect(ids).toContain('900000001')
        expect(ids).not.toContain('900000002')
    })

    it('a coupon search for `e_ay` finds no ebay.com code', async () => {
        const { coupons } = await listCoupons({
            search: 'e_ay',
            limit: 500,
            skip: 0,
        })
        expect(coupons.filter(c => c.id.startsWith('9000000'))).toEqual([])
    })

    it('the store autocomplete matches `%`, `e_ay` and `eb\\ay` literally, and still finds `bay`', async () => {
        expect(seededSites(await listStoreOptions('%', 50))).toEqual([])
        expect(seededSites(await listStoreOptions('e_ay', 50))).toEqual([])
        expect(seededSites(await listStoreOptions('eb\\ay', 50))).toEqual([])
        expect(seededSites(await listStoreOptions('bay', 50))).toEqual([
            'ebay.com',
        ])
    })

    it('the supported-store search matches `%`, `e_ay` and `eb\\ay` literally, and still finds `bay`', async () => {
        expect(seededSites(await searchSupportedSites('%'))).toEqual([])
        expect(seededSites(await searchSupportedSites('e_ay'))).toEqual([])
        expect(seededSites(await searchSupportedSites('eb\\ay'))).toEqual([])
        expect(seededSites(await searchSupportedSites('bay'))).toEqual([
            'ebay.com',
        ])
    })
})

// Two places the literal-match fix has to hold that the seed cannot reach,
// because no seeded site holds an `_`. The rows are this describe's own, in a
// private 700072xxx range, inserted when it starts and deleted when it ends,
// so the describes above never see them.
describe('prefix ranking and store matching read `_` literally (real pg :28005)', () => {
    const ROWS = [
        { id: '700072001', site: 'a_shopping.com' },
        { id: '700072002', site: 'ab_a_x.com' },
        { id: '700072003', site: 'shop.abcd.com' },
    ]

    beforeAll(async () => {
        await prisma.coupon.createMany({
            data: ROWS.map(({ id, site }) => ({
                id,
                code: `LITERAL-ITEST-${id}`,
                site,
                title: 'literal-match itest coupon',
                description: 'synthetic row for the literal-match itest',
                // Visible, but NOT 'valid': stays out of getCouponStats' census.
                status: 'pending',
                expired: false,
            })),
        })
    })

    afterAll(async () => {
        await prisma.coupon.deleteMany({
            where: { id: { in: ROWS.map(r => r.id) } },
        })
    })

    it('ranks a site that starts with `a_` ahead of a shorter one that only matches `a_` as a pattern', async () => {
        // Both hold a literal `a_`, so both pass the filter, but only
        // a_shopping.com starts with it. Read as a pattern, the prefix test
        // `a_%` also takes ab_a_x.com ("a", then any character), and the
        // shorter name then wins the length tie-break. The lengths differ on
        // purpose: at equal length the order falls to `site ASC`, which
        // depends on the database collation.
        const sites = (await searchSupportedSites('a_')).map(r => r.site)
        expect(
            sites.filter(s => s === 'a_shopping.com' || s === 'ab_a_x.com'),
        ).toEqual(['a_shopping.com', 'ab_a_x.com'])
    })

    it('files a subdomain under its store, and nothing under a store name whose `_` would match it as a pattern', async () => {
        // `%.a_cd.com` matches shop.abcd.com. Callers bind a
        // resolveStoreDomain result today, which cannot hold an `_`; this pins
        // that the reads stay literal without relying on that.
        const counts = await countCouponsForStores(['abcd.com', 'a_cd.com'])
        expect(counts.get('abcd.com')).toBe(1)
        expect(counts.get('a_cd.com')).toBe(0)

        expect((await listStoreCoupons('abcd.com', 5)).total).toBe(1)
        expect((await listStoreCoupons('a_cd.com', 5)).total).toBe(0)

        const listed = (baseSite: string) =>
            listCoupons({ baseSite, limit: 5, skip: 0 })
        expect((await listed('abcd.com')).total).toBe(1)
        expect((await listed('a_cd.com')).total).toBe(0)
    })
})
