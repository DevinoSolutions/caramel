import { beforeEach, describe, expect, it, vi } from 'vitest'

// What a person from Claude or ChatGPT gets for "any codes for Nike?":
// a store name is understood, every code says in plain words how sure it is
// (never the pipeline's raw status), and a store without codes has a way on.

const { findKnownStoreByName, isKnownStore, listStoreOptions } = vi.hoisted(
    () => ({
        findKnownStoreByName: vi.fn(),
        isKnownStore: vi.fn(),
        listStoreOptions: vi.fn(),
    }),
)
vi.mock('@/lib/couponsRepo', () => ({
    findKnownStoreByName,
    isKnownStore,
    listStoreOptions,
}))

import { COUPON_STATUSES, STATUS_META } from '@/lib/coupons'
import { couponTrust, withTrust } from '@/lib/mcp/couponTrust'
import { noCodesFor, storeDomainOrRefuse } from '@/lib/mcp/storeLookup'

const NOW = Date.parse('2026-12-26T12:00:00Z')
const hoursAgo = (hours: number) =>
    new Date(NOW - hours * 60 * 60 * 1000).toISOString()

beforeEach(() => {
    findKnownStoreByName.mockReset().mockResolvedValue(null)
    isKnownStore.mockReset().mockResolvedValue(false)
    listStoreOptions.mockReset().mockResolvedValue([])
})

describe('couponTrust', () => {
    it('calls every grey status Unverified, whatever the pipeline calls it', () => {
        const grey = COUPON_STATUSES.filter(s => STATUS_META[s].tier === 'grey')
        expect(grey.length).toBeGreaterThan(5)
        for (const status of grey) {
            const trust = couponTrust({ status }, NOW)
            expect(trust.label, status).toBe('Unverified')
            expect(trust.meaning, status).toContain('not been shown to fail')
        }
    })

    it('says Verified for a checked code, with its minimum spend when it has one', () => {
        expect(couponTrust({ status: 'valid' }, NOW)).toEqual({
            label: 'Verified',
            meaning: 'Caramel checked that the store takes it.',
        })
        const withMinimum = couponTrust(
            {
                status: 'minimum_order_not_met',
                minimumOrder: 30,
                minimumOrderCurrency: 'GBP',
            },
            NOW,
        )
        expect(withMinimum.label).toBe('Verified from £30')
        expect(withMinimum.meaning).toContain('£30')
    })

    it('says Verified for an unchecked code a shopper used today, not for one used last week', () => {
        const at = (hours: number) =>
            couponTrust(
                { status: 'pending', lastWorkedAt: hoursAgo(hours) },
                NOW,
            )
        expect(at(2).label).toBe('Verified')
        expect(at(2).meaning).toContain('last 24 hours')
        expect(at(200).label).toBe('Unverified')
    })

    it('lets a standing failure report beat an older check', () => {
        const trust = couponTrust(
            { status: 'valid', failWeight: 6, lastFailedAt: hoursAgo(3) },
            NOW,
        )
        expect(trust.label).toBe('Reported not working')
    })

    it('replaces the raw status and keeps everything else', () => {
        const row = withTrust({ id: '1', code: 'A', status: 'failed' })
        expect(row).not.toHaveProperty('status')
        expect(row).toMatchObject({
            id: '1',
            code: 'A',
            trust: { label: 'Unverified' },
        })
    })
})

describe('storeDomainOrRefuse', () => {
    it('takes a web address without asking the catalog', async () => {
        await expect(
            storeDomainOrRefuse('https://www.nike.com/cart'),
        ).resolves.toBe('nike.com')
        expect(findKnownStoreByName).not.toHaveBeenCalled()
    })

    it('takes a plain store name Caramel lists', async () => {
        findKnownStoreByName.mockResolvedValue('bestbuy.com')
        await expect(storeDomainOrRefuse('Best Buy')).resolves.toBe(
            'bestbuy.com',
        )
    })

    it('sends an unknown name to search_stores', async () => {
        await expect(storeDomainOrRefuse('Nkie')).rejects.toMatchObject({
            denial: {
                code: 'VALIDATION_ERROR',
                next: { tool: 'search_stores', args: { query: 'Nkie' } },
            },
        })
    })
})

describe('noCodesFor', () => {
    it('offers the same name at another address, never a lookalike', async () => {
        listStoreOptions.mockResolvedValue([
            { site: 'nike.com' },
            { site: 'shop.nike.com' },
            { site: 'nikefactory.com' },
            { site: 'nike.co.uk' },
        ])
        const answer = await noCodesFor('nike.co.uk')
        expect(answer.sameNameStores).toEqual(['nike.com'])
        expect(answer.next).toEqual({
            tool: 'get_store_deals',
            args: { store: 'nike.com' },
        })
    })

    it('offers to ask for a store Caramel does not list', async () => {
        const answer = await noCodesFor('tinyshop.com')
        expect(answer.next).toEqual({
            tool: 'request_store',
            args: { store: 'tinyshop.com' },
        })
    })

    it('does not ask for a store Caramel already lists', async () => {
        isKnownStore.mockResolvedValue(true)
        const answer = await noCodesFor('hm.com')
        expect(answer).not.toHaveProperty('next')
        expect(answer.message).toContain('do not guess')
    })
})
