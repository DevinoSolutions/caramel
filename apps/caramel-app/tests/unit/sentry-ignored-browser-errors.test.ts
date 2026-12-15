import type { ErrorEvent } from '@sentry/nextjs'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { IGNORED_BROWSER_ERRORS } from '@/lib/sentryIgnoredBrowserErrors'

// Loaded through `require` for the same reason as in
// sentry-injected-script-noise.test.ts: under Node `@sentry/nextjs` is its
// CommonJS server build, re-exporting the same @sentry/core EventFilters.
const { eventFiltersIntegration } = createRequire(import.meta.url)(
    '@sentry/nextjs',
) as typeof import('@sentry/nextjs')

// CARAMEL-51 (event e7500a7b, 2026-12-08, Safari 27.0.1 on macOS, /): the
// troika-three-text WebGL SDF path rejecting, frames in our own chunk.
const CHUNK = 'app:///_next/static/chunks/053t0892whlyq.js'

function rejection(value: string, type = 'Error'): ErrorEvent {
    return {
        type: undefined,
        exception: {
            values: [
                {
                    type,
                    value,
                    mechanism: {
                        type: 'auto.browser.global_handlers.onunhandledrejection',
                        handled: false,
                    },
                    // Oldest first; the last frame threw.
                    stacktrace: {
                        frames: [
                            {
                                filename: CHUNK,
                                function: 'm',
                                lineno: 506,
                                colno: 7930,
                            },
                            {
                                filename: CHUNK,
                                function: 'setAttribute',
                                lineno: 506,
                                colno: 8886,
                            },
                            {
                                filename: CHUNK,
                                function: 'transaction',
                                lineno: 506,
                                colno: 8447,
                            },
                            {
                                filename: CHUNK,
                                function: 'withProgram',
                                lineno: 506,
                                colno: 9024,
                            },
                            {
                                filename: CHUNK,
                                function: 'withTexture',
                                lineno: 506,
                                colno: 9317,
                            },
                            {
                                filename: CHUNK,
                                function: 'g',
                                lineno: 506,
                                colno: 9704,
                            },
                            {
                                filename: CHUNK,
                                function: 'h',
                                lineno: 506,
                                colno: 9777,
                            },
                            { filename: CHUNK, lineno: 513, colno: 53820 },
                        ],
                    },
                },
            ],
        },
    }
}

function survivesTheBrowserFilters(event: ErrorEvent): boolean {
    const filters = eventFiltersIntegration({
        ignoreErrors: IGNORED_BROWSER_ERRORS,
    })
    type FilterClient = Parameters<NonNullable<typeof filters.processEvent>>[2]
    // A client stub with no options of its own: only the ignoreErrors above apply.
    const client = { getOptions: () => ({}) } as unknown as FilterClient
    return filters.processEvent?.(event, {}, client) !== null
}

describe('the troika WebGL SDF rejection (CARAMEL-51) never reaches Sentry', () => {
    it('drops "ANGLE_instanced_arrays not supported" from the 3D text chunk', () => {
        expect(
            survivesTheBrowserFilters(
                rejection('ANGLE_instanced_arrays not supported'),
            ),
        ).toBe(false)
    })

    it('keeps any other error thrown from the same chunk', () => {
        expect(
            survivesTheBrowserFilters(
                rejection(
                    "Cannot read properties of null (reading 'getContext')",
                    'TypeError',
                ),
            ),
        ).toBe(true)
        expect(
            survivesTheBrowserFilters(
                rejection('WEBGL_lose_context not supported'),
            ),
        ).toBe(true)
    })

    it('is passed to the browser Sentry.init as ignoreErrors', () => {
        const source = readFileSync(
            join(__dirname, '..', '..', 'src', 'instrumentation-client.ts'),
            'utf8',
        )
        expect(source).toContain('ignoreErrors: IGNORED_BROWSER_ERRORS,')
    })
})
