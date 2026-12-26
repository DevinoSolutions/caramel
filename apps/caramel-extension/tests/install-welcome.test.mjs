import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from 'vitest'

// Install attribution: on a FIRST install (runtime.onInstalled reason
// 'install') the worker opens <BASE_URL>/welcome?src=ext&store=..&v=..&iid=..
// in a new tab. An update (reason 'update') — or any other reason — opens
// nothing. The website half (apps/caramel-app/src/app/welcome +
// /api/ext/installed) parses exactly this URL, so the vocabulary and the
// patterns it enforces are read out of the app's own source below and the URL
// built here is checked against them: drift on either side is a red test.

const here = dirname(fileURLToPath(import.meta.url))
const appContract = readFileSync(
    join(here, '../../caramel-app/src/lib/extensionInstall.ts'),
    'utf8',
)

/** The `/pattern/flags` literal assigned to `name` in the app's contract file. */
function patternFromContract(name) {
    const match = appContract.match(
        new RegExp(`${name} =\\s*(/.+/[a-z]*)\\s*$`, 'm'),
    )
    if (!match) throw new Error(`${name} not found in extensionInstall.ts`)
    const literal = match[1]
    const end = literal.lastIndexOf('/')
    return new RegExp(literal.slice(1, end), literal.slice(end + 1))
}

function storesFromContract() {
    const match = appContract.match(/EXTENSION_STORES = \[([^\]]+)\] as const/)
    if (!match) throw new Error('EXTENSION_STORES not found')
    return match[1].split(',').map(s => s.trim().replaceAll("'", ''))
}

let onInstalled
let createdTabs
let tabCreateError
let storedLocal
let storeSetError
let detectStoreChannel
let welcomeUrl
let manifestVersion
let runtimeOrigin = 'chrome-extension://abcdef/'

// The worker realm background.js expects (see background.test.mjs for the
// reasoning): a permissive chrome Proxy plus ServiceWorkerGlobalScope. This is
// a TEST DOUBLE of the extension APIs — only onInstalled, tabs.create,
// getURL and getManifest carry behaviour.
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
        stub.storage[area].get = (_keys, cb) => cb?.({})
        stub.storage[area].set = (items, cb) => {
            if (area === 'local') {
                storedLocal.push(items)
                stub.runtime.lastError = storeSetError
            }
            cb?.()
            stub.runtime.lastError = undefined
        }
        stub.storage[area].remove = (_keys, cb) => cb?.()
    }
    stub.runtime.lastError = undefined
    stub.runtime.onInstalled.addListener = fn => {
        onInstalled = fn
    }
    stub.runtime.getURL = path => `${runtimeOrigin}${path}`
    stub.runtime.getManifest = () => ({ version: manifestVersion })
    stub.tabs.create = (options, cb) => {
        createdTabs.push(options)
        stub.runtime.lastError = tabCreateError
        cb?.()
        stub.runtime.lastError = undefined
    }
    globalThis.ServiceWorkerGlobalScope = {
        [Symbol.hasInstance]: () => true,
    }
    globalThis.chrome = stub
    globalThis.browser = undefined
}

beforeAll(async () => {
    globalThis.fetch = async () => ({ ok: false, status: 500 })
    manifestVersion = '1.4.6'
    createdTabs = []
    storedLocal = []
    installWorkerRealm()
    const background = await import('../background.js')
    ;({ detectStoreChannel, welcomeUrl } = background)
    background.initBackground()
})

beforeEach(() => {
    createdTabs.length = 0
    storedLocal.length = 0
    tabCreateError = undefined
    storeSetError = undefined
})

describe('runtime.onInstalled', () => {
    it('registers an onInstalled listener', () => {
        expect(typeof onInstalled).toBe('function')
    })

    it('opens the welcome page in a new tab on a first install', () => {
        onInstalled({ reason: 'install' })
        expect(createdTabs).toHaveLength(1)
        const url = new URL(createdTabs[0].url)
        // Production stamp (vitest.config.ts): the production site.
        expect(url.origin).toBe('https://grabcaramel.com')
        expect(url.pathname).toBe('/welcome')
        expect(url.searchParams.get('src')).toBe('ext')
        expect(url.searchParams.get('store')).toBe('chrome')
        expect(url.searchParams.get('v')).toBe('1.4.6')
        expect(url.searchParams.get('iid')).toMatch(/^[0-9a-f-]{36}$/)
    })

    it('keeps the install id it put in the URL, so the sign-in can send it to the server', () => {
        onInstalled({ reason: 'install' })
        const iid = new URL(createdTabs[0].url).searchParams.get('iid')
        expect(storedLocal).toEqual([{ caramel_install_attribution: { iid } }])
    })

    it('stores nothing on an update', () => {
        onInstalled({ reason: 'update' })
        expect(storedLocal).toEqual([])
    })

    it('still opens the welcome page when storage refuses the id (the failure is recorded, not raised)', async () => {
        storeSetError = { message: 'quota exceeded' }
        expect(() => onInstalled({ reason: 'install' })).not.toThrow()
        expect(createdTabs).toHaveLength(1)
        // logError (background) writes the failure to caramel_bg_errors.
        await Promise.resolve()
        await Promise.resolve()
        const logged = storedLocal.find(items => items.caramel_bg_errors)
        expect(logged?.caramel_bg_errors[0].where).toBe(
            'onInstalledSaveInstallId',
        )
    })

    it('mints a fresh install id per install', () => {
        onInstalled({ reason: 'install' })
        onInstalled({ reason: 'install' })
        const [a, b] = createdTabs.map(t =>
            new URL(t.url).searchParams.get('iid'),
        )
        expect(a).not.toBe(b)
    })

    it.each(['update', 'chrome_update', 'shared_module_update'])(
        'opens nothing on reason %s',
        reason => {
            onInstalled({ reason })
            expect(createdTabs).toHaveLength(0)
        },
    )

    it('opens nothing when called with no details at all', () => {
        onInstalled(undefined)
        expect(createdTabs).toHaveLength(0)
    })

    it('does not throw when the tab cannot be opened (the failure is logged, not raised)', () => {
        tabCreateError = { message: 'tabs.create refused' }
        expect(() => onInstalled({ reason: 'install' })).not.toThrow()
    })
})

describe('a first install in Firefox', () => {
    beforeEach(() => {
        runtimeOrigin = 'moz-extension://abcdef/'
    })
    afterEach(() => {
        runtimeOrigin = 'chrome-extension://abcdef/'
        globalThis.browser = undefined
    })

    const installWith = async contains => {
        globalThis.browser = { permissions: { contains } }
        onInstalled({ reason: 'install' })
        await vi.waitFor(() => expect(createdTabs).toHaveLength(1))
        return new URL(createdTabs[0].url)
    }

    it('without site access opens our own page, which knows the welcome address', async () => {
        const url = await installWith(async () => false)
        expect(url.protocol).toBe('moz-extension:')
        expect(url.pathname).toBe('/site-access.html')
        const next = new URL(url.searchParams.get('next'))
        expect(next.pathname).toBe('/welcome')
        expect(next.searchParams.get('store')).toBe('firefox')
        expect(next.searchParams.get('iid')).toMatch(/^[0-9a-f-]{36}$/)
    })

    it('with site access opens the welcome page', async () => {
        const url = await installWith(async () => true)
        expect(url.href).toContain('https://grabcaramel.com/welcome?')
    })

    it('opens the welcome page when Firefox gives no answer', async () => {
        const url = await installWith(async () => {
            throw new Error('no answer')
        })
        expect(url.href).toContain('https://grabcaramel.com/welcome?')
    })
})

describe('detectStoreChannel', () => {
    const chromeUa =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
    const edgeUa = `${chromeUa} Edg/130.0.0.0`

    it('Firefox and Safari come from the runtime URL scheme', () => {
        expect(detectStoreChannel('moz-extension://x/', chromeUa)).toBe(
            'firefox',
        )
        expect(detectStoreChannel('safari-web-extension://x/', chromeUa)).toBe(
            'safari',
        )
    })

    it('Edge is the Chromium build with an Edg/ user agent; plain Chrome is chrome', () => {
        expect(detectStoreChannel('chrome-extension://x/', edgeUa)).toBe('edge')
        expect(detectStoreChannel('chrome-extension://x/', chromeUa)).toBe(
            'chrome',
        )
    })
})

describe('welcome URL contract with the website (src/lib/extensionInstall.ts)', () => {
    const versionPattern = patternFromContract('EXTENSION_VERSION_PATTERN')
    const iidPattern = patternFromContract('INSTALL_ID_PATTERN')
    const stores = storesFromContract()

    it('the app accepts exactly the four stores the extension can report', () => {
        expect(stores).toEqual(['chrome', 'firefox', 'edge', 'safari'])
        for (const [scheme, ua, expected] of [
            ['chrome-extension://x/', 'Chrome/1', 'chrome'],
            ['chrome-extension://x/', 'Edg/1', 'edge'],
            ['moz-extension://x/', 'Firefox/1', 'firefox'],
            ['safari-web-extension://x/', 'Safari/1', 'safari'],
        ]) {
            expect(stores).toContain(detectStoreChannel(scheme, ua))
            expect(detectStoreChannel(scheme, ua)).toBe(expected)
        }
    })

    it('the version and install id it sends satisfy the website patterns', () => {
        onInstalled({ reason: 'install' })
        const url = new URL(createdTabs[0].url)
        expect(url.searchParams.get('v')).toMatch(versionPattern)
        expect(url.searchParams.get('iid')).toMatch(iidPattern)
    })

    it('welcomeUrl carries exactly src, store, v and iid', () => {
        const url = new URL(
            welcomeUrl(
                'firefox',
                '1.4.6',
                'f81d4fae-7dec-41d0-a765-00a0c91e6bf6',
            ),
        )
        expect([...url.searchParams.keys()].toSorted()).toEqual([
            'iid',
            'src',
            'store',
            'v',
        ])
    })
})
