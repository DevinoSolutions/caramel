// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextPage, startSiteAccessPage } from '../site-access.js'

const html = readFileSync(
    join(
        dirname(fileURLToPath(import.meta.url)),
        '../entrypoints/site-access/index.html',
    ),
    'utf8',
)
const WELCOME =
    'https://grabcaramel.com/welcome?src=ext&store=firefox&v=1.4.48&iid=x'

// TEST DOUBLE of Firefox's permissions API.
let permissions
let location

beforeEach(() => {
    document.documentElement.innerHTML = html
    permissions = {
        contains: vi.fn(async () => false),
        request: vi.fn(async () => true),
        onAdded: { addListener: vi.fn() },
    }
    vi.stubGlobal('browser', { permissions })
    location = {
        search: `?${new URLSearchParams({ next: WELCOME })}`,
        replace: vi.fn(),
    }
})

afterEach(() => vi.unstubAllGlobals())

const allow = () => document.getElementById('allow')
const status = () => document.getElementById('status').textContent

describe('the page a Firefox install without site access starts on', () => {
    it('stays and asks only after the click, then goes on to the welcome page', async () => {
        await startSiteAccessPage(document, location)
        expect(location.replace).not.toHaveBeenCalled()
        expect(permissions.request).not.toHaveBeenCalled()

        allow().click()
        // In the click itself: Firefox refuses a request made after an await.
        expect(permissions.request).toHaveBeenCalledWith({
            origins: ['https://*/*'],
        })
        await vi.waitFor(() =>
            expect(location.replace).toHaveBeenCalledWith(WELCOME),
        )
    })

    it('says what a refusal means and can be asked again', async () => {
        permissions.request.mockResolvedValueOnce(false)
        await startSiteAccessPage(document, location)
        allow().click()
        await vi.waitFor(() => expect(status()).toContain('stays off'))
        expect(location.replace).not.toHaveBeenCalled()

        allow().click()
        await vi.waitFor(() => expect(location.replace).toHaveBeenCalled())
    })

    it('goes straight on when the access is already there', async () => {
        permissions.contains.mockResolvedValue(true)
        await startSiteAccessPage(document, location)
        expect(location.replace).toHaveBeenCalledWith(WELCOME)
    })

    it('goes on when the access is given somewhere else while it is open', async () => {
        await startSiteAccessPage(document, location)
        permissions.contains.mockResolvedValue(true)
        await permissions.onAdded.addListener.mock.calls[0][0]()
        expect(location.replace).toHaveBeenCalledWith(WELCOME)
    })

    it('"Not now" leads to the welcome page', async () => {
        await startSiteAccessPage(document, location)
        expect(document.getElementById('later').href).toBe(WELCOME)
    })

    it.each(['', '?next=https://example.com/welcome', '?next=javascript:1'])(
        'never leads anywhere but our own welcome page (%s)',
        search => {
            expect(nextPage(search)).toBe('https://grabcaramel.com/welcome')
        },
    )
})
