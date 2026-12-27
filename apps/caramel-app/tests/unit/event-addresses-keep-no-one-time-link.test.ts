// @vitest-environment jsdom
import {
    addressIsPrivate,
    cleanEventAddresses,
} from '@/lib/analytics/eventAddresses'
import { initPosthogInstance } from '@/lib/analytics/identity'
import type { PosthogTarget } from '@/lib/analytics/posthogDataset'
import type { CaptureResult, PostHog, PostHogConfig } from 'posthog-js'
import { afterEach, describe, expect, it, vi } from 'vitest'

const VALUE = 'Zz9InventedValue0001'
const SITE = 'https://grabcaramel.com'

function options(): Partial<PostHogConfig> {
    const client = {
        init: vi.fn(),
        unregister: vi.fn(),
        register: vi.fn(),
        get_session_id: vi.fn(() => 'session-test'),
        get_distinct_id: vi.fn(() => 'distinct-test'),
        startSessionRecording: vi.fn(),
    }
    initPosthogInstance(
        client as unknown as PostHog,
        { token: 'phc_test', environment: 'test' } as unknown as PosthogTarget,
        { isE2E: false, deferRecording: false },
    )
    return client.init.mock.calls[0]?.[1]
}

function eventAt(path: string): CaptureResult {
    const url = SITE + path
    const person = { $current_url: url, $initial_current_url: url }
    return {
        event: '$pageview',
        uuid: 'test',
        properties: {
            $current_url: url,
            $pathname: path,
            $referrer: url,
            $session_entry_url: url,
            $prev_pageview_pathname: path,
            $set: { ...person },
            $set_once: { ...person },
        },
        $set: { ...person },
        $set_once: { ...person },
    } as unknown as CaptureResult
}

afterEach(() => window.history.replaceState(null, '', '/'))

describe('page addresses in analytics', () => {
    it.each([
        `/reset-password?token=${VALUE}`,
        `/verify?token=${VALUE}`,
        `/api/auth/reset-password/${VALUE}`,
        `/login?next=%2Freset-password%3Ftoken%3D${VALUE}`,
    ])('no field of an event keeps the value: %s', path => {
        const sent = JSON.stringify(cleanEventAddresses(eventAt(path)))
        expect(sent).not.toContain(VALUE)
        expect(sent).toContain(SITE)
    })

    it.each([
        '/coupons/nike.com',
        '/reset-password',
        '/pricing?utm_source=google&utm_campaign=home&gclid=abc123',
        '/coupons/nike.com?src=ext&store=nike.com&iid=0f3c2a7e-1b1d&v=1.4.48',
        '/login?next=%2Fprofile',
        '/welcome?signup=1&provider=google&verified=1',
    ])('an ordinary address stays as it is: %s', path => {
        expect(cleanEventAddresses(eventAt(path))).toEqual(eventAt(path))
        expect(addressIsPrivate(SITE + path)).toBe(false)
    })

    it('a local address with an IP host stays as it is', () => {
        expect(addressIsPrivate('http://127.0.0.1:3978/coupons')).toBe(false)
    })

    it('our init runs it on every event', () => {
        expect(options().before_send).toContain(cleanEventAddresses)
    })

    it('a page with a one-time link is not recorded, the next one is', () => {
        window.history.replaceState(null, '', `/reset-password?token=${VALUE}`)
        expect(options().disable_session_recording).toBe(true)
        window.history.replaceState(null, '', '/reset-password')
        expect(options().disable_session_recording).toBe(false)
    })
})
