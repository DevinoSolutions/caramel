import { beforeAll, beforeEach, describe, expect, it } from 'vitest'

// Who may talk to the worker. runtime.onMessage only delivers this extension's
// own pages and content scripts, so these checks are a second line:
//   - a message whose sender names ANOTHER extension is dropped without a reply;
//   - the actions that only the extension's own pages send (the popup's account
//     and active-tab calls) refuse a sender whose address is not one of those
//     pages, which is what a content script on a store page looks like;
//   - a coupon id is a plain integer before it goes into a request path, and a
//     caller id before it names a tab.
// A sender with no `id` or no `url` is not refused (not every browser fills
// them in), which is also how the older suites call the handler.
const OWN_ID = 'own-extension-id'
const OWN_URL = `chrome-extension://${OWN_ID}/`

let handler
let stub
let fetchCalls
let tabMessages
let tabQueries

function installWorkerRealm() {
    const cache = new WeakMap()
    const wrap = target => {
        if (cache.has(target)) return cache.get(target)
        const proxy = new Proxy(target, {
            get(obj, prop) {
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
    stub = wrap(function chromeStubRoot() {})
    for (const area of ['sync', 'local', 'session']) {
        stub.storage[area].get = (_keys, cb) => cb?.({})
        stub.storage[area].set = (_items, cb) => cb?.()
        stub.storage[area].remove = (_keys, cb) => cb?.()
    }
    stub.runtime.lastError = undefined
    stub.runtime.id = OWN_ID
    stub.runtime.getURL = path => `${OWN_URL}${path}`
    const listeners = []
    stub.runtime.onMessage.addListener = fn => listeners.push(fn)
    globalThis.ServiceWorkerGlobalScope = { [Symbol.hasInstance]: () => true }
    globalThis.chrome = stub
    globalThis.browser = undefined
    return listeners
}

beforeAll(async () => {
    const listeners = installWorkerRealm()
    const { initBackground } = await import('../background.js')
    initBackground()
    ;[handler] = listeners
})

beforeEach(() => {
    fetchCalls = []
    tabMessages = []
    tabQueries = []
    globalThis.fetch = async url => {
        fetchCalls.push(String(url))
        return { ok: true, status: 200, json: async () => ({}) }
    }
    stub.tabs.sendMessage = (...args) => tabMessages.push(args)
    stub.tabs.query = (...args) => {
        tabQueries.push(args)
        args.at(-1)([])
    }
})

// Resolves with what the handler answered, or 'no reply' once it is clear it
// will not answer.
function send(message, sender) {
    return new Promise(resolve => {
        const returned = handler(message, sender, resolve)
        if (returned !== true) setTimeout(() => resolve('no reply'), 20)
    })
}

const POPUP = { id: OWN_ID, url: `${OWN_URL}popup.html?isPopup=true` }
const STORE_PAGE = {
    id: OWN_ID,
    url: 'https://shop.example.com/cart',
    tab: { id: 7 },
    frameId: 0,
}

describe('a sender from another extension is ignored', () => {
    it.each([
        [{ action: 'fetchCoupons', site: 'shop.com' }],
        [{ action: 'reportOutcome', id: '42', outcome: 'worked' }],
        [{ action: 'getFavoriteStores' }],
        [{ action: 'syncSavings', events: [] }],
        [{ action: 'classifyCart', signals: {} }],
        [{ action: 'openPopup' }],
        [{ action: 'keepAlive' }],
        [{ action: 'nonsense' }],
    ])('%j gets no reply and starts nothing', async message => {
        const answer = await send(message, {
            id: 'some-other-extension',
            url: `${OWN_URL}popup.html`,
        })
        expect(answer).toBe('no reply')
        expect(fetchCalls).toEqual([])
        expect(tabMessages).toEqual([])
    })

    it('the same message from this extension is served', async () => {
        const answer = await send(
            { action: 'fetchCoupons', site: 'shop.com' },
            STORE_PAGE,
        )
        expect(answer).toMatchObject({ coupons: [] })
        expect(fetchCalls).toHaveLength(1)
    })
})

describe('the popup-only actions refuse a content script', () => {
    it.each([
        ['getFavoriteStores', {}],
        ['setFavoriteStore', { site: 'shop.com', favorite: true }],
        ['setSavingsSync', { enabled: true }],
        ['getActiveTabDomainRecord', {}],
        ['userLoggedInFromPopup_7', {}],
    ])('%s from a store page is refused', async (action, rest) => {
        const answer = await send({ action, ...rest }, STORE_PAGE)
        expect(answer).toEqual({ error: 'not_allowed' })
        expect(fetchCalls).toEqual([])
        expect(tabMessages).toEqual([])
        expect(tabQueries).toEqual([])
    })

    it('is also refused from another extension’s page address', async () => {
        const answer = await send(
            { action: 'getFavoriteStores' },
            { id: OWN_ID, url: 'chrome-extension://other-id/popup.html' },
        )
        expect(answer).toEqual({ error: 'not_allowed' })
        expect(fetchCalls).toEqual([])
    })

    it('is still served to the popup', async () => {
        await send({ action: 'getFavoriteStores' }, POPUP)
        await send({ action: 'setSavingsSync', enabled: true }, POPUP)
        expect(fetchCalls.map(u => new URL(u).pathname)).toEqual([
            '/api/account/favorites',
            '/api/account/savings-sync',
        ])
        await send({ action: 'getActiveTabDomainRecord' }, POPUP)
        expect(tabQueries).toHaveLength(1)
        await send({ action: 'userLoggedInFromPopup_7' }, POPUP)
        expect(tabMessages).toEqual([[7, { action: 'userLoggedIn' }]])
    })
})

describe('what goes into a path or names a tab is checked first', () => {
    it.each([
        ['a path climb', '../../account'],
        ['a segment', '1/../2'],
        ['a query', '42?x=1'],
        ['letters', 'abc'],
        ['an exponent', '1e3'],
        ['empty', ''],
        ['too long', '1234567890123456789'],
        ['an object', { toString: () => '42/../x' }],
    ])('reportOutcome with an id that is %s asks nothing', async (_w, id) => {
        const answer = await send(
            { action: 'reportOutcome', id, outcome: 'worked' },
            STORE_PAGE,
        )
        expect(answer).toEqual({ error: 'invalid_coupon_id' })
        expect(fetchCalls).toEqual([])
    })

    it.each(['42', 42])(
        'reportOutcome with the id %j still reports',
        async id => {
            const answer = await send(
                {
                    action: 'reportOutcome',
                    id,
                    outcome: 'failed',
                    awaitResult: true,
                },
                POPUP,
            )
            expect(answer).toEqual({ success: true })
            expect(new URL(fetchCalls[0]).pathname).toBe(
                '/api/coupons/42/report',
            )
        },
    )

    it.each([
        'userLoggedInFromPopup_',
        'userLoggedInFromPopup_abc',
        'userLoggedInFromPopup_1_2x',
    ])('%s names no tab', async action => {
        const answer = await send({ action }, POPUP)
        expect(answer).toEqual({ error: 'invalid_caller' })
        expect(tabMessages).toEqual([])
    })
})
