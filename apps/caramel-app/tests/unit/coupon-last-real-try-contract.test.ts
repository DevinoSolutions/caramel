import { IngestCatalogPayloadSchema } from '@/lib/catalog/ingestSchemas'
import { REAL_TRY_RESULTS } from '@/lib/coupons'
import { describe, expect, it } from 'vitest'

// T-28514: the pipeline sends when a code was last really tried in the shop,
// and whether it worked or was refused. The two keys and values are pinned on
// the other side too: caramel-coupons tests/test_last_real_try.py
// (test_the_pair_is_sent_as_the_app_pins_it).
const FROM_THE_PIPELINE = {
    last_real_try_at: '2026-12-20T09:30:00+00:00',
    last_real_try_result: 'works',
}

// A row exactly as a pipeline without the two keys sends it.
const ROW = {
    id: 81234,
    code: 'SAVE10',
    site: 'acme.example',
    title: '10% off',
    description: '10% off',
    rating: 0,
    discount_type: 'PERCENTAGE',
    discount_amount: 10,
    expiry: null,
    expired: false,
    times_used: 0,
    last_time_used: null,
    status: 'unknown',
    verification_message: null,
    created_at: '2026-12-01T00:00:00+00:00',
    updated_at: '2026-12-25T00:00:00.123456+00:00',
}

const parse = (more: Record<string, unknown>) =>
    IngestCatalogPayloadSchema.safeParse({ coupons: [{ ...ROW, ...more }] })

describe('last real try: what the pipeline may send', () => {
    it('reads the pair the pipeline sends, with its own date', () => {
        expect(parse(FROM_THE_PIPELINE).data?.coupons[0]).toMatchObject({
            last_real_try_at: new Date('2026-12-20T09:30:00.000Z'),
            last_real_try_result: 'works',
        })
        expect([...REAL_TRY_RESULTS]).toEqual(['works', 'refused'])
    })

    it('an older pipeline sends neither key, and that stays "no opinion"', () => {
        const coupon = parse({}).data?.coupons[0]
        expect(coupon).toBeDefined()
        expect(coupon?.last_real_try_at).toBeUndefined()
        expect(coupon?.last_real_try_result).toBeUndefined()
    })

    it('null for both is an answer of its own', () => {
        expect(
            parse({ last_real_try_at: null, last_real_try_result: null }).data
                ?.coupons[0],
        ).toMatchObject({ last_real_try_at: null, last_real_try_result: null })
    })

    it.each([
        ['a date without a result', { last_real_try_result: undefined }],
        ['a result without a date', { last_real_try_at: undefined }],
        ['a date with a null result', { last_real_try_result: null }],
        ['a result with a null date', { last_real_try_at: null }],
        ['another result', { last_real_try_result: 'unknown' }],
        ['a value that would coerce to 1970', { last_real_try_at: 0 }],
        ['a date without its offset', { last_real_try_at: '2026-12-20' }],
    ])('refuses %s', (_name, change) => {
        expect(parse({ ...FROM_THE_PIPELINE, ...change }).success).toBe(false)
    })

    // Release order: a pipeline may send a key this app does not know yet.
    it('drops a key it does not know instead of refusing the push', () => {
        const result = parse({ a_key_from_a_newer_pipeline: 1 })
        expect(result.success).toBe(true)
        expect(result.data?.coupons[0]).not.toHaveProperty(
            'a_key_from_a_newer_pipeline',
        )
    })
})
