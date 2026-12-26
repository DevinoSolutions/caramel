// @vitest-environment jsdom
import { hideClickedText } from '@/lib/analytics/clickEventPrivacy'
import { initPosthogInstance } from '@/lib/analytics/identity'
import type { PosthogTarget } from '@/lib/analytics/posthogDataset'
import {
    redactSensitiveText,
    scrubSentryBreadcrumb,
    scrubSentrySpan,
} from '@/lib/sentryPiiScrub'
import posthog, {
    type CaptureResult,
    type PostHog,
    type PostHogConfig,
} from 'posthog-js'
import { afterEach, describe, expect, it, vi } from 'vitest'

// A click event must not keep the words of a label, nor, on the signed-in
// pages, the text of what was clicked.
// REAL: posthog-js and the options our init passes it. STAND-IN: jsdom, and a
// last `before_send` that keeps the event here instead of sending it.

const WORDS = 'fake-shop-of-jane-doe'

/** The options our init passes to posthog-js. */
function productionOptions(): Partial<PostHogConfig> {
    const client = {
        init: vi.fn(),
        unregister: vi.fn(),
        register: vi.fn(),
        get_session_id: vi.fn(() => 'session-test'),
        get_distinct_id: vi.fn(() => 'distinct-test'),
        startSessionRecording: vi.fn(),
    }
    const target = {
        token: 'phc_test',
        environment: 'test',
    } as unknown as PosthogTarget
    initPosthogInstance(client as unknown as PostHog, target, {
        isE2E: false,
        deferRecording: false,
    })
    return client.init.mock.calls[0]?.[1]
}

let copies = 0

/** The click event posthog-js builds for the button in `html` on `path`. */
async function clickEvent(
    path: string,
    html: string,
    without: Partial<PostHogConfig> = {},
): Promise<CaptureResult> {
    const options = { ...productionOptions(), ...without }
    const events: CaptureResult[] = []
    window.history.replaceState(null, '', path)
    document.body.innerHTML = html
    copies += 1
    const instance = posthog.init(
        'phc_test',
        {
            ...options,
            before_send: [
                ...[options.before_send ?? []].flat(),
                event => {
                    if (event) events.push(event)
                    return null
                },
            ],
            disable_session_recording: true,
            advanced_disable_flags: true,
            disable_external_dependency_loading: true,
            opt_out_useragent_filter: true,
            persistence: 'memory',
        },
        `copy-${copies}`,
    )
    document.querySelector('button')?.click()
    await vi.waitFor(() =>
        expect(events.map(event => event.event)).toContain('$autocapture'),
    )
    instance.set_config({ autocapture: false })
    const click = events.find(event => event.event === '$autocapture')
    if (!click) throw new Error('no click event')
    return click
}

afterEach(() => document.body.replaceChildren())

describe('PostHog click events', () => {
    const labelled = `<button title="${WORDS}" aria-label="Remove ${WORDS}">Remove</button>`
    const named = `<button>${WORDS}</button>`

    it('keep no words from a label', async () => {
        const event = await clickEvent('/coupons', labelled)
        expect(JSON.stringify(event)).not.toContain(WORDS)
    })

    it('CONTROL, without the list they do', async () => {
        const event = await clickEvent('/coupons', labelled, {
            autocapture: true,
        })
        expect(JSON.stringify(event)).toContain(WORDS)
    })

    it.each(['/profile', '/oauth/consent?client_id=x'])(
        'keep no clicked text on the signed-in page %s',
        async path => {
            const event = await clickEvent(path, named)
            expect(JSON.stringify(event)).not.toContain(WORDS)
            expect(event.properties.$elements[0].tag_name).toBe('button')
        },
    )

    // The form posthog-js uses once the server's config is loaded.
    it('keep none in the one-line form of the element list either', () => {
        const chain = (text: string) =>
            `button.star:attr__type="button"nth-child="1"text="${text}";div:nth-child="2"`
        const event = hideClickedText({
            uuid: 'test',
            event: '$autocapture',
            properties: {
                $pathname: '/profile',
                $elements_chain: chain(`Remove \\"${WORDS}\\"`),
            },
        })
        expect(event?.properties.$elements_chain).toBe(chain(''))
    })

    it('CONTROL, without the rule they do', async () => {
        const event = await clickEvent('/profile', named, {
            before_send: undefined,
        })
        expect(JSON.stringify(event)).toContain(WORDS)
    })

    it('keep our own wording on a public page, but no mail address', async () => {
        const event = await clickEvent(
            '/coupons',
            '<button>Copy code for jane@fake.example</button>',
        )
        expect(event.properties.$el_text).toBe('Copy code for [Filtered email]')
        expect(JSON.stringify(event)).not.toContain('jane@')
    })
})

describe('Sentry names of clicked and measured elements', () => {
    const selector = `div > button.star[aria-label="Remove "${WORDS}""][type="button"]`
    const scrubbed = 'div > button.star[aria-label][type="button"]'

    it('keep the attribute and drop its words', () => {
        expect(redactSensitiveText(selector)).toBe(scrubbed)
        expect(
            scrubSentryBreadcrumb({ category: 'ui.click', message: selector }),
        ).toEqual({ category: 'ui.click', message: scrubbed })
        expect(
            scrubSentrySpan({
                description: selector,
                data: { 'lcp.element': selector },
            }),
        ).toEqual({
            description: scrubbed,
            data: { 'lcp.element': scrubbed },
        })
    })
})
