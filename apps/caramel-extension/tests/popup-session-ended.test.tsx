import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { initCaramelBase } from '../caramel-base.js'
import { initCouponConstants } from '../coupon-constants.generated.js'
import { App } from '../entrypoints/popup/App'

// T-27403: when the server ends a session (a password reset signs every device
// out), the popup must say so. Before, the 401 cleared the stored session and
// the popup just repainted signed out, without a word.

const ENDED = 'Your session expired. Please sign in again.'

/** Permissive chrome stub — the same Proxy harness popup-loader.test.tsx uses. */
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
    initCaramelBase()
    return stub
}

let chromeStub: any
let local: Record<string, unknown>
let meStatus: number | 'offline'

beforeAll(() => {
    initCouponConstants()
    chromeStub = installChromeStub()
    chromeStub.runtime.getURL = () => 'chrome-extension://caramel/'
    chromeStub.runtime.sendMessage = (message: any, cb: any) => {
        if (message?.action === 'getActiveTabDomainRecord')
            cb({ url: 'https://www.example.com/cart' })
        else if (message?.action === 'fetchCoupons')
            cb({
                coupons: [{ code: 'SAVE10', title: 'Save', status: 'valid' }],
            })
        else cb(undefined)
    }
    const read = (cb: any) => {
        if (typeof cb === 'function') cb({ ...local })
        return Promise.resolve({ ...local })
    }
    chromeStub.storage.local.get = (_keys: unknown, cb: any) => read(cb)
    chromeStub.storage.local.remove = (keys: string[], cb: any) => {
        for (const key of [keys].flat()) delete local[key]
        cb?.()
    }
})

beforeEach(() => {
    local = { token: 'tok-1', user: { username: 'caramel-fan', image: '' } }
    meStatus = 200
    ;(globalThis as any).fetch = async () => {
        if (meStatus === 'offline') throw new TypeError('Failed to fetch')
        return new Response(
            JSON.stringify({ username: 'caramel-fan', image: '' }),
            { status: meStatus },
        )
    }
})

const popupIsUp = () =>
    waitFor(() => expect(screen.getByText('SAVE10')).toBeInTheDocument())

describe('a session the server ended', () => {
    it('is said in the popup, with the way back in, and the coupons stay', async () => {
        meStatus = 401
        render(<App />)

        await waitFor(() => expect(screen.getByText(ENDED)).toBeInTheDocument())
        expect(local.token).toBeUndefined()
        await popupIsUp()

        const card = document.getElementById('sessionEndedCard')!
        fireEvent.click(card.querySelector('button')!)
        await waitFor(() =>
            expect(
                document.getElementById('googleSignInBtn'),
            ).toBeInTheDocument(),
        )
        expect(screen.queryByText(ENDED)).not.toBeInTheDocument()
    })

    it('is not said to somebody whose session is fine', async () => {
        render(<App />)
        await popupIsUp()
        expect(screen.queryByText(ENDED)).not.toBeInTheDocument()
        expect(local.token).toBe('tok-1')
    })

    it('is not said to somebody who is offline', async () => {
        meStatus = 'offline'
        render(<App />)
        await popupIsUp()
        expect(screen.queryByText(ENDED)).not.toBeInTheDocument()
    })

    it('is not said to somebody who was never signed in', async () => {
        local = {}
        meStatus = 401
        render(<App />)
        await popupIsUp()
        expect(screen.queryByText(ENDED)).not.toBeInTheDocument()
    })
})
