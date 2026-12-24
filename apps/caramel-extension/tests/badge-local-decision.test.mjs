import { beforeEach, describe, expect, it, vi } from 'vitest'
import { STORE_CACHE_KEY, _packStoreList } from '../store-list.js'

// The toolbar badge decides on the device whether a tab is a supported store.
// A tab that is not one is never asked about: no request carries its hostname,
// whatever the page is (an ordinary site, localhost, an IP address, an
// intranet name, a non-web page). The only request that names a host is the
// coupon count for a tab whose host is in the supported-store list the
// extension already keeps; the list itself is fetched with no hostname.
const HOUR = 60 * 60 * 1000
const STORES = [
    { domain: 'bigstore.com', couponInput: '//input' },
    { domain: 'www.shop.co.uk', couponInput: '//input' },
    { domain: 'xn--mnchen-3ya.de', couponInput: '//input' },
    // Rows that name private hosts must not make those hosts countable.
    { domain: 'localhost', couponInput: '//input' },
    { domain: 'jira.corp', couponInput: '//input' },
    { domain: '10.0.0.5', couponInput: '//input' },
]
const LIST_PATH = '/api/extension/supported-stores'

let storage
let fetchCalls
let badgeCalls
let routes
let bg

// The worker realm background.js expects (see tests/badge.test.mjs): a chrome
// whose unset members answer as no-ops, and a ServiceWorkerGlobalScope so the
// keep-alive takes the alarms branch.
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
    const stub = wrap(function chromeStubRoot() {})
    for (const area of ['sync', 'local', 'session']) {
        stub.storage[area].get = (keys, cb) =>
            cb?.(
                area === 'local'
                    ? Object.fromEntries(
                          keys
                              .filter(k => k in storage)
                              .map(k => [k, storage[k]]),
                      )
                    : {},
            )
        stub.storage[area].set = (items, cb) => {
            if (area === 'local') Object.assign(storage, items)
            cb?.()
        }
        stub.storage[area].remove = (_keys, cb) => cb?.()
    }
    stub.runtime.lastError = undefined
    stub.runtime.onMessage.addListener = () => {}
    globalThis.ServiceWorkerGlobalScope = { [Symbol.hasInstance]: () => true }
    globalThis.chrome = stub
    globalThis.browser = undefined
    stub.action.setBadgeText = args => badgeCalls.push(args)
}

const listBody = rows => ({ supported: rows, gated: [] })
const okJson = json => async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => json,
})

async function loadWorker() {
    // The list and the counts are module state: a fresh module per test.
    vi.resetModules()
    installWorkerRealm()
    globalThis.fetch = async url => {
        fetchCalls.push(String(url))
        const path = new URL(String(url)).pathname
        return routes[path]()
    }
    bg = await import('../background.js')
    bg.initBackground()
}

const cachedList = (ageMs = 0) => ({
    ..._packStoreList(STORES),
    ts: Date.now() - ageMs,
})
const countCalls = () => fetchCalls.filter(u => u.includes('/api/coupons'))
const listCalls = () => fetchCalls.filter(u => u.includes(LIST_PATH))
const flush = () => new Promise(r => setTimeout(r, 0))

beforeEach(async () => {
    storage = {}
    fetchCalls = []
    badgeCalls = []
    routes = {
        [LIST_PATH]: okJson(listBody(STORES)),
        '/api/coupons': okJson({ coupons: [], total: 7 }),
    }
    await loadWorker()
})

describe('a tab that is not a supported store is never asked about', () => {
    it('sends nothing for an ordinary site that is not in the list', async () => {
        storage[STORE_CACHE_KEY] = cachedList()
        await bg.updateBadgeForTab(1, 'https://some-blog.com/post/1')
        expect(fetchCalls).toEqual([])
        expect(badgeCalls).toEqual([{ tabId: 1, text: '' }])
    })

    it.each([
        ['localhost', 'https://localhost/'],
        ['localhost with a port', 'https://localhost:3000/app'],
        ['an IPv4 address', 'https://127.0.0.1/'],
        ['a private IPv4 address', 'https://10.0.0.5/admin'],
        ['an IPv6 address', 'https://[::1]/'],
        ['a single-label intranet name', 'https://intranet/'],
        ['a corporate suffix', 'https://jira.corp/browse/X-1'],
        ['an internal suffix', 'https://admin.customer.internal/'],
        ['a plain-http page of a listed store', 'http://bigstore.com/'],
        ['a browser page', 'chrome://extensions'],
        ['a local file', 'file:///C:/notes.html'],
        ['an extension page', 'chrome-extension://abc/popup.html'],
        ['no address at all', ''],
    ])(
        'sends nothing for %s, even when the list is warm and names it',
        async (_what, url) => {
            storage[STORE_CACHE_KEY] = cachedList()
            await bg.updateBadgeForTab(2, url)
            expect(fetchCalls).toEqual([])
            expect(badgeCalls).toEqual([{ tabId: 2, text: '' }])
        },
    )

    it('sends nothing for those pages with a cold cache either, not even the store list', async () => {
        for (const url of [
            'https://localhost/',
            'https://192.168.1.10/',
            'https://intranet/',
            'https://jira.corp/',
            'http://bigstore.com/',
        ])
            await bg.updateBadgeForTab(3, url)
        expect(fetchCalls).toEqual([])
    })

    it('never puts a tab host in a request while the cold list is fetched', async () => {
        await bg.updateBadgeForTab(4, 'https://some-blog.com/post/1')
        // The list is needed to know the tab is not a store; the request for it
        // carries no query at all.
        expect(fetchCalls).toHaveLength(1)
        expect(fetchCalls[0]).toContain(LIST_PATH)
        expect(new URL(fetchCalls[0]).search).toBe('')
        expect(fetchCalls.join(' ')).not.toContain('some-blog')
        expect(badgeCalls).toEqual([{ tabId: 4, text: '' }])
    })

    it('does not match a host that merely contains a listed name', async () => {
        storage[STORE_CACHE_KEY] = cachedList()
        await bg.updateBadgeForTab(5, 'https://notbigstore.com/')
        await bg.updateBadgeForTab(6, 'https://bigstore.com.evil.net/')
        await bg.updateBadgeForTab(7, 'https://evil-bigstore.com/')
        expect(fetchCalls).toEqual([])
    })
})

describe('a supported store is still counted, as before', () => {
    it('sets the count for a listed store, asking for that host only', async () => {
        storage[STORE_CACHE_KEY] = cachedList()
        await bg.updateBadgeForTab(1, 'https://www.bigstore.com/cart')
        expect(countCalls()).toHaveLength(1)
        expect(countCalls()[0]).toContain('site=bigstore.com')
        expect(countCalls()[0]).toContain('limit=1')
        expect(listCalls()).toEqual([])
        expect(badgeCalls).toEqual([{ tabId: 1, text: '7' }])
    })

    it('counts a subdomain of a listed store, and a store listed with www.', async () => {
        storage[STORE_CACHE_KEY] = cachedList()
        await bg.updateBadgeForTab(1, 'https://checkout.bigstore.com/pay')
        await bg.updateBadgeForTab(2, 'https://shop.co.uk/basket')
        // The request names the list's own row for the store, not the tab's host.
        expect(
            countCalls().map(u => new URL(u).searchParams.get('site')),
        ).toEqual(['bigstore.com', 'shop.co.uk'])
        expect(fetchCalls.join(' ')).not.toContain('checkout')
        expect(badgeCalls).toEqual([
            { tabId: 1, text: '7' },
            { tabId: 2, text: '7' },
        ])
    })

    it('sends the store, never a tenant subdomain, and shares one count across them', async () => {
        storage[STORE_CACHE_KEY] = cachedList()
        for (const [i, host] of [
            'brand-a.bigstore.com',
            'brand-b.bigstore.com',
            'a.b.c.bigstore.com',
            'bigstore.com',
        ].entries())
            await bg.updateBadgeForTab(10 + i, `https://${host}/`)
        expect(
            countCalls().map(u => new URL(u).searchParams.get('site')),
        ).toEqual(['bigstore.com'])
        expect(fetchCalls.join(' ')).not.toMatch(/brand-|a\.b\.c/)
        expect(badgeCalls.map(c => c.text)).toEqual(['7', '7', '7', '7'])
    })
})

describe('how a host is written does not change what is asked', () => {
    it.each([
        ['upper case', 'https://WWW.BigStore.COM/Cart', 'bigstore.com'],
        [
            'a mixed-case subdomain',
            'https://Checkout.BigStore.com/',
            'bigstore.com',
        ],
        ['a trailing dot', 'https://bigstore.com./cart', 'bigstore.com'],
        [
            'a trailing dot after www',
            'https://www.bigstore.com./',
            'bigstore.com',
        ],
        ['an explicit port', 'https://bigstore.com:8443/', 'bigstore.com'],
        [
            'userinfo before the host',
            'https://user:pw@bigstore.com/',
            'bigstore.com',
        ],
        [
            'an Unicode host (punycode)',
            'https://münchen.de/',
            'xn--mnchen-3ya.de',
        ],
        [
            'the punycode form itself',
            'https://XN--MNCHEN-3YA.de/',
            'xn--mnchen-3ya.de',
        ],
    ])('%s is asked about as the listed store', async (_what, url, site) => {
        storage[STORE_CACHE_KEY] = cachedList()
        await bg.updateBadgeForTab(1, url)
        expect(
            countCalls().map(u => new URL(u).searchParams.get('site')),
        ).toEqual([site])
        expect(fetchCalls.join(' ')).not.toMatch(/user|pw|8443|Cart/i)
        expect(badgeCalls).toEqual([{ tabId: 1, text: '7' }])
    })

    it.each([
        ['a look-alike with a trailing dot', 'https://notbigstore.com./'],
        ['a punycode look-alike', 'https://xn--bigstore-9ya.com/'],
        ['an upper-case unlisted site', 'https://SOME-BLOG.COM/'],
    ])('%s is not asked about', async (_what, url) => {
        storage[STORE_CACHE_KEY] = cachedList()
        await bg.updateBadgeForTab(1, url)
        expect(fetchCalls).toEqual([])
        expect(badgeCalls).toEqual([{ tabId: 1, text: '' }])
    })
})

describe('a private (incognito) tab is treated by the same rule', () => {
    // The worker has no separate path for private tabs: whether the extension
    // runs in them at all is the browser's setting. When it does, a tab on a
    // listed store is counted like any other (the request names the store, not
    // the tab) and a tab on any other site sends nothing.
    const tabOf = (id, url) => ({ id, url, active: true, incognito: true })

    it('counts a private tab on a listed store with the store only', async () => {
        storage[STORE_CACHE_KEY] = cachedList()
        const tab = tabOf(1, 'https://checkout.bigstore.com/pay?order=42')
        bg._caramelOnTabUpdated(1, { url: tab.url }, tab)
        await flush()
        await flush()
        expect(
            countCalls().map(u => new URL(u).searchParams.get('site')),
        ).toEqual(['bigstore.com'])
        expect(fetchCalls.join(' ')).not.toMatch(/order|checkout/)
        expect(badgeCalls).toEqual([{ tabId: 1, text: '7' }])
    })

    it('sends nothing for a private tab on any other site', async () => {
        storage[STORE_CACHE_KEY] = cachedList()
        for (const [i, url] of [
            'https://some-blog.com/post',
            'https://localhost:3000/',
            'http://bigstore.com/',
        ].entries()) {
            const tab = tabOf(20 + i, url)
            bg._caramelOnTabUpdated(tab.id, { url }, tab)
        }
        await flush()
        await flush()
        expect(fetchCalls).toEqual([])
    })
})

describe('the store list: cold, stale and failing', () => {
    it('a cold cache fetches the list once, with no hostname, keeps it, then counts', async () => {
        await bg.updateBadgeForTab(1, 'https://bigstore.com/')
        await bg.updateBadgeForTab(2, 'https://bigstore.com/cart')
        expect(listCalls()).toHaveLength(1)
        expect(new URL(listCalls()[0]).search).toBe('')
        expect(countCalls()).toHaveLength(1) // per-domain count cache, as before
        expect(storage[STORE_CACHE_KEY].v).toBe(2)
        expect(badgeCalls).toEqual([
            { tabId: 1, text: '7' },
            { tabId: 2, text: '7' },
        ])
    })

    it('tabs that arrive together share one list request', async () => {
        await Promise.all([
            bg.updateBadgeForTab(1, 'https://bigstore.com/'),
            bg.updateBadgeForTab(2, 'https://some-blog.com/'),
            bg.updateBadgeForTab(3, 'https://shop.co.uk/'),
        ])
        expect(listCalls()).toHaveLength(1)
        expect(badgeCalls.map(b => b.text).sort()).toEqual(['', '7', '7'])
    })

    it('a list older than an hour is refreshed before it is used', async () => {
        storage[STORE_CACHE_KEY] = cachedList(2 * HOUR)
        routes[LIST_PATH] = okJson(
            listBody([{ domain: 'newstore.com', couponInput: '//input' }]),
        )
        await bg.updateBadgeForTab(1, 'https://newstore.com/')
        await bg.updateBadgeForTab(2, 'https://bigstore.com/')
        expect(listCalls()).toHaveLength(1)
        expect(badgeCalls).toEqual([
            { tabId: 1, text: '7' },
            { tabId: 2, text: '' }, // the refreshed list replaced the old one
        ])
    })

    it('a stale list stands in when the refresh fails, and the refresh is not retried at once', async () => {
        storage[STORE_CACHE_KEY] = cachedList(2 * HOUR)
        routes[LIST_PATH] = async () => {
            throw new Error('offline')
        }
        await bg.updateBadgeForTab(1, 'https://bigstore.com/')
        await bg.updateBadgeForTab(2, 'https://some-blog.com/')
        await bg.updateBadgeForTab(3, 'https://shop.co.uk/')
        expect(listCalls()).toHaveLength(1)
        expect(badgeCalls).toEqual([
            { tabId: 1, text: '7' },
            { tabId: 2, text: '' },
            { tabId: 3, text: '7' },
        ])
        expect(fetchCalls.join(' ')).not.toContain('some-blog')
    })

    it('with no list at all and a failing server, nothing is badged and no host is sent', async () => {
        routes[LIST_PATH] = async () => ({
            ok: false,
            status: 503,
            headers: new Headers(),
            json: async () => ({}),
        })
        await bg.updateBadgeForTab(1, 'https://bigstore.com/')
        await bg.updateBadgeForTab(2, 'https://bigstore.com/cart')
        expect(listCalls()).toHaveLength(1)
        expect(countCalls()).toEqual([])
        expect(badgeCalls).toEqual([
            { tabId: 1, text: '' },
            { tabId: 2, text: '' },
        ])
    })

    it('an empty answer is not kept as the list', async () => {
        routes[LIST_PATH] = okJson(listBody([]))
        await bg.updateBadgeForTab(1, 'https://bigstore.com/')
        await flush()
        expect(storage[STORE_CACHE_KEY]).toBeUndefined()
        expect(countCalls()).toEqual([])
    })

    it('asks again once the wait after a failure has passed', async () => {
        let up = false
        routes[LIST_PATH] = async () => {
            if (!up) throw new Error('offline')
            return okJson(listBody(STORES))()
        }
        await bg.updateBadgeForTab(1, 'https://bigstore.com/')
        expect(badgeCalls).toEqual([{ tabId: 1, text: '' }])
        up = true
        const realNow = Date.now
        Date.now = () => realNow() + 6 * 60 * 1000
        try {
            await bg.updateBadgeForTab(2, 'https://bigstore.com/')
        } finally {
            Date.now = realNow
        }
        expect(listCalls()).toHaveLength(2)
        expect(badgeCalls.at(-1)).toEqual({ tabId: 2, text: '7' })
    })
})
