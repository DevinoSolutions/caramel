import { describe, expect, it, vi } from 'vitest'
import { initCouponConstants } from '../coupon-constants.generated.js'

// F-006 — proves the extension's app<->shared coupon-domain wiring works,
// not just that the generated file has the right JSON shape (that's
// coupon-constants.generated.test.ts's job, app-side).

describe('coupon-constants.generated.js -> window.CaramelCoupons', () => {
    it('sets the 4 expected keys with the real vocabulary counts (15 statuses, 13 visible, 4 restricted)', () => {
        initCouponConstants()

        expect(window.CaramelCoupons.STATUSES).toHaveLength(15)
        expect(window.CaramelCoupons.VISIBLE_STATUSES).toHaveLength(13)
        expect(window.CaramelCoupons.RESTRICTED_STATUSES).toHaveLength(4)
        expect(Object.keys(window.CaramelCoupons.STATUS_META)).toHaveLength(15)
        expect(window.CaramelCoupons.STATUS_META.valid).toEqual({
            label: '✓ Verified',
            tier: 'green',
        })
        // The inconclusive pipeline statuses (2026-12-14) read as Unverified,
        // the same grey badge and tier the popup ranks pending codes by.
        expect(window.CaramelCoupons.STATUS_META.unknown).toEqual(
            window.CaramelCoupons.STATUS_META.pending,
        )
        expect(window.CaramelCoupons.STATUS_META.failed).toEqual({
            label: 'Unverified',
            tier: 'grey',
        })
    })
})

describe("coupon-fetch.js RESTRICTED_STATUSES (formerly shared-utils.js, split by F-008) — genuinely SOURCED FROM window.CaramelCoupons (F-006's 1-line rebind), not a coincidentally-matching hard-coded literal", () => {
    it('reflects a deliberately different fixture set before coupon-fetch.js loads', async () => {
        // Serve an obviously-fake fixture from the module coupon-fetch.js
        // sources the vocabulary FROM. (Pre-ESM this was an assignment to
        // window.CaramelCoupons before the split files were eval'd; the seam
        // moved from the window to the module graph, the question did not.)
        // If RESTRICTED_STATUSES were still hard-coded (the pre-F-006 state),
        // it would ignore this entirely and keep the real 4-status set — this
        // is what would fail if the rebind ever regressed back to a literal.
        // doMock + resetModules rather than a hoisted vi.mock: the describe
        // above asserts on the REAL vocabulary, in this same file.
        vi.resetModules()
        vi.doMock('../coupon-constants.generated.js', () => ({
            CaramelCoupons: { RESTRICTED_STATUSES: ['totally_fake_status'] },
            initCouponConstants: () => {},
        }))

        const { RESTRICTED_STATUSES } = await import('../coupon-fetch.js')

        expect(RESTRICTED_STATUSES instanceof Set).toBe(true)
        expect(RESTRICTED_STATUSES.has('totally_fake_status')).toBe(true)
        expect(RESTRICTED_STATUSES.has('product_restriction')).toBe(false)
    })
})
