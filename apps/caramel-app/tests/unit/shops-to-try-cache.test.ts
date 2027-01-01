import {
    SHOPS_TO_TRY_TTL_MS,
    getShopsToTry,
    resetShopsToTryCache,
} from '@/lib/shopsToTryCache'
import { STORES_THAT_ACCEPT_ANY_CODE } from '@/lib/unprovenStores'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Which shops may stand in the welcome page's "Try it now" block. The SQL half
// (a code that is valid now and worked last time, in a shop with a served
// config) runs for real in tests/integration/shops-to-try.itest.ts; here are the
// rules the database cannot answer, and the cache.

const { repoMock, sentryMock } = vi.hoisted(() => ({
    repoMock: { listShopsToTry: vi.fn() },
    sentryMock: { captureException: vi.fn() },
}))
vi.mock('@/lib/couponsRepo', () => repoMock)
vi.mock('@sentry/nextjs', () => sentryMock)

const row = (site: string, couponInput = '#coupon_code') => ({
    site,
    couponInput,
    lastWorkedAt: new Date('2027-01-02T08:00:00.000Z'),
})
const domains = async () => (await getShopsToTry()).map(shop => shop.domain)

beforeEach(() => {
    resetShopsToTryCache()
    repoMock.listShopsToTry.mockReset()
    sentryMock.captureException.mockReset()
})

describe('getShopsToTry', () => {
    it('shows at most three shops, in the order of the read, with a readable name', async () => {
        repoMock.listShopsToTry.mockResolvedValue(
            ['worldmarket.com', 'b-shop.com', 'c.com', 'd.com'].map(site =>
                row(site),
            ),
        )
        expect(await getShopsToTry()).toEqual([
            {
                domain: 'worldmarket.com',
                name: 'World Market',
                lastWorkedAt: '2027-01-02T08:00:00.000Z',
            },
            expect.objectContaining({ domain: 'b-shop.com', name: 'B Shop' }),
            expect.objectContaining({ domain: 'c.com' }),
        ])
    })

    it('asks only for shops people may know, before the limit', async () => {
        repoMock.listShopsToTry.mockResolvedValue([])
        await getShopsToTry()
        const [limit, labels] = repoMock.listShopsToTry.mock.calls[0]!
        expect(limit).toBeGreaterThan(3)
        // One with a spelling of its own, one whose domain already is the name.
        expect(labels).toEqual(
            expect.arrayContaining(['worldmarket', 'bombas']),
        )
        expect(labels).not.toContain('getfurlife')
        // Spelled, and still no first suggestion for a new user.
        expect(labels).not.toContain('thecbdistillery')
    })

    it('leaves out every shop where the extension would not fill in a code', async () => {
        repoMock.listShopsToTry.mockResolvedValue([
            // Its "coupon box" is a ZIP field: the config is not served.
            row('zip-field.com', 'input[name="zipcode"]'),
            // Served only to a build that proves a capability.
            row('porkbun.com'),
            // Codes are listed there, never tried.
            row('amazon.com'),
            row('fine.com'),
        ])
        expect(await domains()).toEqual(['fine.com'])
    })

    it('leaves out a shop that takes any code, and a subdomain', async () => {
        const [anyCode] = STORES_THAT_ACCEPT_ANY_CODE
        repoMock.listShopsToTry.mockResolvedValue([
            row(anyCode!),
            row('outlet.fine.com'),
            row('fine.com'),
        ])
        expect(await domains()).toEqual(['fine.com'])
    })

    it('reads once for concurrent visitors and again only after the cache has expired', async () => {
        repoMock.listShopsToTry.mockResolvedValue([row('fine.com')])
        await Promise.all([getShopsToTry(), getShopsToTry()])
        await getShopsToTry()
        expect(repoMock.listShopsToTry).toHaveBeenCalledTimes(1)
        await getShopsToTry(Date.now() + SHOPS_TO_TRY_TTL_MS + 1)
        expect(repoMock.listShopsToTry).toHaveBeenCalledTimes(2)
    })

    it('keeps the previous list and reports when a rebuild fails; without one it throws', async () => {
        const boom = new Error('db down')
        repoMock.listShopsToTry.mockRejectedValue(boom)
        await expect(getShopsToTry()).rejects.toThrow('db down')

        repoMock.listShopsToTry.mockResolvedValueOnce([row('fine.com')])
        const first = await getShopsToTry()
        const later = Date.now() + SHOPS_TO_TRY_TTL_MS + 1
        expect(await getShopsToTry(later)).toBe(first)
        expect(sentryMock.captureException).toHaveBeenCalledWith(
            boom,
            expect.objectContaining({
                tags: { area: 'shopsToTryCache.rebuild' },
            }),
        )
    })
})
