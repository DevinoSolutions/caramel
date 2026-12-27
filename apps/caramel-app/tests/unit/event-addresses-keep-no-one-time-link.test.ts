// @vitest-environment jsdom
import {
    addressIsPrivate,
    cleanEventAddresses,
    keepVisitDetailsOnly,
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
        const steps = options().before_send as unknown[]
        expect(steps).toContain(cleanEventAddresses)
        expect(steps[steps.length - 1]).toBe(keepVisitDetailsOnly)
    })

    it.each([
        [
            '/welcome?src=ext&store=firefox&v=1.4.49&iid=INVENTED',
            '?src=ext&store=firefox&v=1.4.49',
        ],
        ['/login?next=INVENTED&provider=google', '?provider=google'],
        ['/coupons?search=INVENTED&utm_source=x', '?utm_source=x'],
        ['/welcome?signup=1&verified=1&state=INVENTED', '?signup=1&verified=1'],
        ['/login?error=access_denied&code=INVENTED', '?error=access_denied'],
        ['/coupons?gclid=abc123&internal=1&other=INVENTED', '&internal=1'],
    ])('only the details our numbers read stay: %s', (path, kept) => {
        const sent = JSON.stringify(
            keepVisitDetailsOnly(eventAt(path.replace('INVENTED', VALUE))),
        )
        expect(sent).toContain(kept)
        expect(sent).not.toContain(VALUE)
    })

    it.each([
        ['plain', (inner: string) => inner],
        ['encoded', (inner: string) => encodeURIComponent(inner)],
        [
            'encoded twice',
            (inner: string) => encodeURIComponent(encodeURIComponent(inner)),
        ],
    ])('an address inside an address is cleaned too: %s', (_name, wrap) => {
        const inner = wrap(`/reset-password?token=${VALUE}`)
        for (const name of ['redirect', 'next', 'callbackUrl']) {
            const sent = JSON.stringify(
                keepVisitDetailsOnly(
                    eventAt(`/login?${name}=${inner}&src=ext`),
                ),
            )
            expect(sent).toContain('src=ext')
            expect(sent).not.toContain(VALUE)
        }
    })

    it('the page views inside a recording are cleaned too', () => {
        const href = `${SITE}/login?redirect=${encodeURIComponent(`/x?token=${VALUE}`)}&src=ext`
        const sent = JSON.stringify(
            keepVisitDetailsOnly({
                event: '$snapshot',
                uuid: '0193f6a2-7c1e-7b44-9d53-2f6e8a1c4b89',
                properties: {
                    $snapshot_data: [
                        {
                            type: 4,
                            data: { href, width: 1280, height: 720 },
                            timestamp: 1,
                        },
                    ],
                },
            } as unknown as CaptureResult),
        )
        expect(sent).toContain('/login')
        expect(sent).not.toContain(VALUE)
    })

    it('an event keeps its own fields and the words of our shop pages', () => {
        const event = {
            ...eventAt('/coupons/nike.com'),
            event: 'extension_installed',
        } as CaptureResult
        Object.assign(event.properties, {
            store: 'nike.com',
            code: 'SAVE20',
            count: 3,
            // The shapes PostHog itself sends, all invented.
            token: 'phc_aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5bC7dE9f',
            distinct_id: '0193f6a2-7c1e-7b44-9d53-2f6e8a1c4b90',
            $device_id: '0193f6a2-7c1e-7b44-9d53-2f6e8a1c4b91',
            $session_id: '0193f6a2-7c1f-7a10-8e21-5b7d9c3e6f12',
            $window_id: '0193f6a2-7c1f-7a10-8e21-5b7d9c3e6f13',
            $insert_id: 'k3j9x2m8q1w7e5r4',
            $time: 1798372451.123,
            $lib_version: '1.438.21',
            $referring_domain: '$direct',
            $raw_user_agent:
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
            $elements_chain:
                'a.btn:nth-child="1"nth-of-type="1"href="/coupons/nike.com"attr__href="/coupons/nike.com";main:nth-child="2"nth-of-type="1"',
            app_version: '1.4.49+e43d842c',
        })
        expect(keepVisitDetailsOnly(event)).toEqual(event)
    })

    it('a page with a one-time link is not recorded, the next one is', () => {
        window.history.replaceState(null, '', `/reset-password?token=${VALUE}`)
        expect(options().disable_session_recording).toBe(true)
        window.history.replaceState(null, '', '/reset-password')
        expect(options().disable_session_recording).toBe(false)
    })
})
