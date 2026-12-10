import { render, screen } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { initCaramelBase } from '../caramel-base.js'
import type { AppApi } from '../entrypoints/popup/types'
import { CouponsView } from '../entrypoints/popup/views/CouponsView'
import { UnsupportedView } from '../entrypoints/popup/views/UnsupportedView'

// "Know a code? Add it on Caramel": where a shopper lands when Caramel has no
// codes for the store they are on. The link goes to the website's store page at
// its add-a-code form (/coupons/<host>#add-code) in a NEW tab, like the popup's
// other website links. Without a store there is nothing to add a code to, so no
// link.

let chromeStub: any

/** Permissive chrome stub — the makeChromeStub/installChromeStub pair the old
 * tests/_load.mjs harness installed around every eval: anything not
 * explicitly set answers with a callable no-op, storage callbacks fire the
 * way the real API does, and runtime.lastError starts UNDEFINED (a permissive
 * proxy would auto-create a truthy callable, which caramel-base.js reads as a
 * closed port). */
function installChromeStub() {
    const cache = new WeakMap()
    const wrap = (target: any): any => {
        if (cache.has(target)) return cache.get(target)
        const proxy = new Proxy(target, {
            get(obj: any, prop) {
                if (prop === 'then' || typeof prop === 'symbol')
                    return undefined
                if (!(prop in obj)) obj[prop] = wrap(function () {})
                return obj[prop]
            },
            apply: () => undefined,
        })
        cache.set(target, proxy)
        return proxy
    }
    const stub = wrap(function chromeStubRoot() {})
    for (const area of ['sync', 'local', 'session']) {
        stub.storage[area].get = (_keys: unknown, cb: any) => {
            if (typeof cb === 'function') cb({})
        }
        stub.storage[area].set = (_items: unknown, cb: any) => {
            if (typeof cb === 'function') cb()
        }
        stub.storage[area].remove = (_keys: unknown, cb: any) => {
            if (typeof cb === 'function') cb()
        }
    }
    stub.runtime.lastError = undefined
    ;(globalThis as any).chrome = stub
    ;(globalThis as any).browser = undefined
    ;(window as any).chrome = stub
    ;(window as any).browser = undefined
    // Installed ONCE per suite file — vitest gives each file its own jsdom
    // window, so caramel-base.js's first-run bootstrap latch is still unset
    // and this stub really becomes the realm's currentBrowser.
    initCaramelBase()
    return stub
}

const makeApi = (): AppApi => ({
    openSignIn: vi.fn(),
    closeOverlay: vi.fn(),
    refresh: vi.fn(),
})

beforeAll(() => {
    chromeStub = installChromeStub()
})

beforeEach(() => {
    chromeStub.runtime.lastError = null
    chromeStub.runtime.sendMessage = vi.fn((_msg: unknown, cb: any) =>
        cb({ supported: [] }),
    )
})

const LABEL = 'Know a code? Add it on Caramel'

describe('opened on a store we do not cover', () => {
    it('offers to add a code, linking to that store page form in a new tab', () => {
        render(
            <UnsupportedView
                user={null}
                domain="www.en.wikipedia.org"
                api={makeApi()}
            />,
        )

        const link = screen.getByRole('link', { name: LABEL })
        expect(link.getAttribute('href')).toMatch(
            /\/coupons\/en\.wikipedia\.org#add-code$/,
        )
        expect(link.getAttribute('target')).toBe('_blank')
        expect(link.getAttribute('rel')).toContain('noopener')
    })
})

describe('opened with no store in front of the user', () => {
    it('has no store to add a code to, so no link', () => {
        render(<UnsupportedView user={null} api={makeApi()} />)

        expect(screen.queryByRole('link', { name: LABEL })).toBeNull()
    })
})

describe('opened on a covered store whose codes are all gone', () => {
    it('shows the empty list with the add-a-code link', () => {
        render(
            <CouponsView
                coupons={[]}
                user={null}
                domain="nike.com"
                page={{ total: 0, hasMore: false } as any}
                api={makeApi()}
            />,
        )

        expect(
            screen.getByText('No coupons available for this store right now.'),
        ).toBeInTheDocument()
        const link = screen.getByRole('link', { name: LABEL })
        expect(link.getAttribute('href')).toMatch(
            /\/coupons\/nike\.com#add-code$/,
        )
        expect(link.getAttribute('target')).toBe('_blank')
    })
})
