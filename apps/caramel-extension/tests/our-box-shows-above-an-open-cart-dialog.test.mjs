// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { caramelMarkOwnHost, caramelOwnHost } from '../caramel-base.js'
import { caramelShowHost } from '../top-layer.js'

// jsdom draws nothing and knows no :modal, so which element lies at the middle
// of the screen and which dialog is modal are TEST DOUBLES. The real thing was
// tried on colourpop.com with the extension loaded.

let atTheMiddle, shown
const box = () => {
    const host = caramelMarkOwnHost(document.createElement('div'))
    host.id = 'caramel-small-prompt'
    host.style.cssText = 'position:fixed;top:20px;right:20px;width:300px;'
    host.attachShadow({ mode: 'open' }).innerHTML = '<button>Try</button>'
    host.showPopover = () => shown.push(host.parentNode)
    return host
}
/** The cart drawer of a theme: a modal <dialog> in a component's shadow root. */
function openDrawer() {
    const component = document.createElement('cart-drawer')
    document.body.appendChild(component)
    const root = component.attachShadow({ mode: 'open' })
    const dialog = document.createElement('dialog')
    dialog.matches = selector => selector === 'dialog:modal'
    root.appendChild(dialog)
    atTheMiddle = component
    root.elementFromPoint = () => dialog
    return dialog
}

beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML = ''
    shown = []
    atTheMiddle = document.body
    document.elementFromPoint = () => atTheMiddle
})
afterEach(() => vi.useRealTimers())

describe('our box and the cart drawer of the store', () => {
    it('stands in the page when no dialog is open', () => {
        const host = box()
        caramelShowHost(host)
        expect(host.parentNode).toBe(document.body)
        expect(host.hasAttribute('popover')).toBe(false)
    })

    it('goes into a dialog that is open already, and is still found as ours', () => {
        const dialog = openDrawer()
        const host = box()
        caramelShowHost(host)
        expect(host.parentNode).toBe(dialog)
        expect(shown).toEqual([dialog])
        expect(host.style.top).toBe('20px')
        expect(host.style.left).toBe('auto')
        expect(caramelOwnHost('caramel-small-prompt')).toBe(host)
    })

    it('follows a dialog that opens later, and comes back when it closes', () => {
        const host = box()
        caramelShowHost(host)
        host.shadowRoot.querySelector('button').focus()
        const dialog = openDrawer()
        vi.advanceTimersByTime(1000)
        expect(host.parentNode).toBe(dialog)
        atTheMiddle = document.body
        dialog.dispatchEvent(new Event('close'))
        expect(host.parentNode).toBe(document.body)
        expect(host.hasAttribute('popover')).toBe(false)
    })

    it('comes back when the store throws the open dialog away', () => {
        const dialog = openDrawer()
        const host = box()
        caramelShowHost(host)
        dialog.remove()
        atTheMiddle = document.body
        vi.advanceTimersByTime(1000)
        expect(host.parentNode).toBe(document.body)
    })

    it('stays away once we took it down', () => {
        openDrawer()
        const host = box()
        caramelShowHost(host)
        host.remove()
        vi.advanceTimersByTime(5000)
        expect(host.isConnected).toBe(false)
        expect(caramelOwnHost('caramel-small-prompt')).toBe(null)
        expect(vi.getTimerCount()).toBe(0)
    })
})
