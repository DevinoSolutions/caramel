// @vitest-environment jsdom
import { initPosthogInstance } from '@/lib/analytics/identity'
import type { PosthogTarget } from '@/lib/analytics/posthogDataset'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { PostHog } from 'posthog-js'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

// A session recording must not keep the words of a label (title, aria-label, …)
// the name of a chosen file or a hidden field: the text and input masks reach
// none of them.
// REAL: the PostHog recorder our own PostHog serves to browsers (1.438.8,
// installed as posthog-js-served; the bundled package never brings it), the
// installed Sentry SDK's, and the options our two init paths pass them. STAND-IN: jsdom for the browser, and a
// `value` attribute for a chosen file, because a script cannot choose one.

type RecordFn = (options: object) => (() => void) | undefined
type SentryBrowser = typeof import('@sentry/nextjs')

const requireFromHere = createRequire(import.meta.url)
const WORDS = 'fake-shop-of-jane-doe.example'

const LEAKS: ReadonlyArray<{ what: string; html: string }> = [
    { what: 'title', html: `<span title="${WORDS}">x</span>` },
    {
        what: 'aria-label',
        html: `<button aria-label="Remove ${WORDS}">x</button>`,
    },
    { what: 'alt', html: `<img alt="${WORDS}">` },
    { what: 'placeholder', html: `<input placeholder="${WORDS}">` },
    { what: 'aria-valuetext', html: `<i aria-valuetext="${WORDS}">x</i>` },
    { what: 'aria-description', html: `<i aria-description="${WORDS}">x</i>` },
    { what: 'download', html: `<a download="${WORDS}">x</a>` },
    { what: 'content', html: `<meta name="description" content="${WORDS}">` },
    { what: 'data-value', html: `<i data-value="${WORDS}">x</i>` },
    { what: 'hidden field', html: `<input type="hidden" value="${WORDS}">` },
    {
        what: 'file name',
        html: `<input type="file" value="C:\\fakepath\\${WORDS}">`,
    },
]

const settle = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

afterEach(() => {
    document.body.replaceChildren()
    vi.unstubAllEnvs()
    vi.doUnmock('@sentry/nextjs')
    vi.resetModules()
})

describe('PostHog session recording', () => {
    let record: RecordFn

    beforeAll(() => {
        const file = requireFromHere.resolve(
            'posthog-js-served/dist/lazy-recorder.js',
        )
        // The recorder is a browser script: run it as one.
        window.eval(readFileSync(file, 'utf8'))
        const loaded = (
            window as unknown as {
                __PosthogExtensions__?: { rrweb?: { record?: RecordFn } }
            }
        ).__PosthogExtensions__?.rrweb?.record
        if (!loaded)
            throw new Error('posthog-js no longer exposes its recorder')
        record = loaded
    })

    /** The `session_recording` options our init passes to posthog-js. */
    function productionOptions(): Record<string, unknown> {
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
        return client.init.mock.calls[0]?.[1].session_recording
    }

    async function recording(
        html: string,
        without: object = {},
        during?: () => void,
    ) {
        const events: unknown[] = []
        const {
            maskAllInputs,
            maskTextSelector,
            blockSelector,
            maskAttributeFn,
        } = productionOptions()
        document.body.innerHTML = html
        const stop = record({
            emit: (event: unknown) => events.push(event),
            maskAllInputs,
            maskTextSelector,
            blockSelector,
            maskAttributeFn,
            ...without,
        })
        // A second copy arrives while the recording runs.
        document.body.insertAdjacentHTML('beforeend', html)
        during?.()
        await settle(30)
        stop?.()
        expect(events.length).toBeGreaterThan(0)
        return JSON.stringify(events)
    }

    it.each(LEAKS)('keeps no words from: $what', async ({ html }) => {
        expect(await recording(html)).not.toContain(WORDS)
    })

    it.each(LEAKS)('CONTROL, without the rule it does: $what', async leak => {
        const kept = await recording(leak.html, {
            blockSelector: '#card-element',
            maskAttributeFn: undefined,
        })
        expect(kept).toContain(WORDS)
    })

    it('keeps nothing a script writes into a hidden field', async () => {
        const write = () => {
            const field = document.querySelector('input')
            if (field) field.value = WORDS
        }
        const html = '<input type="hidden" value="">'
        expect(await recording(html, {}, write)).not.toContain(WORDS)
        const control = { blockSelector: '#card-element' }
        expect(await recording(html, control, write)).toContain(WORDS)
    })

    it.each(['jane@', 'jane%40'])('masks a mail address: %s', async name => {
        const html = `<a id="${name}${WORDS}" href="/x/${name}${WORDS}">x</a>`
        expect(await recording(html)).not.toContain(WORDS)
    })

    it('scrubs a link like every other recorded URL and keeps the rest', async () => {
        const kept = await recording(
            `<a class="title" href="/coupons/shop.example?q=${WORDS}">Deals</a>`,
        )
        expect(kept).not.toContain(WORDS)
        expect(kept).toContain('/coupons/shop.example?q=')
        expect(kept).toContain('"class":"title"')
        expect(kept).toContain('Deals')
    })
})

describe('Sentry session replay', () => {
    type ReplayOptions = Parameters<SentryBrowser['replayIntegration']>[0]

    /** The options instrumentation-client.ts passes to replayIntegration. */
    async function productionOptions(): Promise<ReplayOptions> {
        const replayIntegration = vi.fn((options: ReplayOptions) => options)
        vi.resetModules()
        vi.doMock('@sentry/nextjs', () => ({
            init: vi.fn(),
            addIntegration: vi.fn(),
            captureException: vi.fn(),
            captureRouterTransitionStart: vi.fn(),
            replayIntegration,
        }))
        vi.stubEnv('NODE_ENV', 'production')
        vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://fake@sentry.example/1')
        window.history.replaceState(null, '', '/profile')
        await import('@/instrumentation-client')
        await vi.waitFor(() => expect(replayIntegration).toHaveBeenCalled())
        return replayIntegration.mock.calls[0]?.[0]
    }

    /** The browser build (under Node `@sentry/nextjs` is its server build), as
     * a fresh copy: Sentry allows one Replay per loaded copy. */
    function loadSentryBrowser(): SentryBrowser {
        for (const file of Object.keys(requireFromHere.cache)) {
            if (/[\\/]@sentry[\\/]/.test(file)) {
                delete requireFromHere.cache[file]
            }
        }
        let entry = requireFromHere.resolve('@sentry/nextjs')
        for (const next of ['@sentry/react', '@sentry/browser']) {
            entry = createRequire(entry).resolve(next)
        }
        return requireFromHere(entry) as SentryBrowser
    }

    /** Everything Replay uploads for a page with every leak on it, one of
     * them clicked. */
    async function recording(options: ReplayOptions): Promise<string> {
        document.body.innerHTML = LEAKS.map(
            ({ html }, i) =>
                `<p>${html.split(WORDS).join(`n${i}-${WORDS}`)}</p>`,
        ).join('')
        // Replay runs in a browser or an Electron renderer; under Node the
        // second is the way in.
        Object.defineProperty(process, 'type', {
            value: 'renderer',
            configurable: true,
        })
        try {
            const browser = loadSentryBrowser()
            const sent: string[] = []
            const replay = browser.replayIntegration({
                ...options,
                useCompression: false,
                minReplayDuration: 0,
                flushMinDelay: 0,
            })
            browser.init({
                dsn: 'https://fake@sentry.example/1',
                defaultIntegrations: false,
                integrations: [replay],
                replaysSessionSampleRate: 1,
                transport: () => ({
                    send: async (envelope: unknown) => {
                        const [, items] = envelope as [
                            unknown,
                            [unknown, unknown][],
                        ]
                        for (const [, body] of items) {
                            sent.push(
                                body instanceof Uint8Array
                                    ? new TextDecoder().decode(body)
                                    : String(body),
                            )
                        }
                        return {}
                    },
                    flush: async () => true,
                }),
            })
            await settle(50)
            // Replay also names a clicked element by its attributes.
            document.querySelector('button')?.click()
            document.querySelector('img')?.click()
            await settle(1200)
            await replay.flush()
            await replay.stop()
            return sent.join('\n')
        } finally {
            Reflect.deleteProperty(process, 'type')
        }
    }

    const kept = (text: string) =>
        LEAKS.filter((_, i) => text.includes(`n${i}-${WORDS}`)).map(
            leak => leak.what,
        )

    it('keeps no words from labels, files or the name of a clicked element', async () => {
        const options = await productionOptions()
        const text = await recording(options)
        expect(text, 'the click itself is recorded').toContain('ui.click')
        expect(kept(text)).toEqual([])
    }, 30_000)

    // Sentry's own defaults already cover the ones missing here.
    it('CONTROL, without the rule it keeps the rest', async () => {
        const options = await productionOptions()
        const text = await recording({
            ...options,
            block: ['.ph-no-capture'],
            maskAttributes: undefined,
        })
        expect(kept(text)).toEqual([
            'alt',
            'aria-valuetext',
            'aria-description',
            'download',
            'data-value',
        ])
    }, 30_000)
})
