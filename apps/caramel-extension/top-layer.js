/* Our boxes above a cart drawer that is a native modal dialog.
 *
 * Many themes now open the cart with <dialog>.showModal(), mostly inside a
 * component's shadow root. The browser then paints that dialog above every
 * z-index and makes the rest of the page inert: on colourpop.com our prompt
 * was drawn under the drawer and could not be pressed until the shopper closed
 * the cart (measured with the extension loaded, 2026-12-26).
 *
 * Only what is INSIDE the open dialog can be seen and pressed, so the box
 * moves into it, and shows as a popover there, or a drawer that slides or
 * clips would place the box inside itself. When the dialog closes, the box
 * goes back to <body>. */

const LOOK_AGAIN_MS = 700
const shadowOf = el =>
    globalThis.chrome?.dom?.openOrClosedShadowRoot?.(el) || el.shadowRoot

/* The modal dialog that is open now, or null. While one is open nothing outside
 * it can be hit, so one look at any point finds it (its backdrop counts as the
 * dialog), through the shadow roots and without walking the page. */
function caramelOpenModal() {
    const x = innerWidth / 2
    const y = innerHeight / 2
    let el = document.elementFromPoint?.(x, y)
    for (let root; el && (root = shadowOf(el));) {
        const inner = root.elementFromPoint?.(x, y)
        if (!inner || inner === el) break
        el = inner
    }
    for (; el; el = el.assignedSlot || el.parentNode || el.host) {
        try {
            if (el.matches?.('dialog:modal')) return el
        } catch {
            return null // a browser without :modal
        }
    }
    return null
}

// What the browser's own [popover] rule would otherwise paint on the host.
const PLAIN = {
    margin: '0',
    padding: '0',
    border: '0',
    background: 'transparent',
    color: 'inherit',
    overflow: 'visible',
    top: 'auto',
    right: 'auto',
    bottom: 'auto',
    left: 'auto',
    height: 'auto',
}

function putInto(host, parent) {
    const focused = host.shadowRoot?.activeElement
    host.removeAttribute('popover')
    parent.appendChild(host)
    if (parent !== document.body && host.showPopover) {
        for (const [name, value] of Object.entries(PLAIN))
            if (!host.style[name]) host.style[name] = value
        try {
            host.setAttribute('popover', 'manual')
            host.showPopover()
        } catch {
            host.removeAttribute('popover')
        }
    }
    focused?.focus?.()
}

/* Show `host` where the shopper can see and press it, and keep it there while
 * dialogs open and close. It ends when our own code removes the host. */
export function caramelShowHost(host) {
    const place = () => {
        // Taken away by our own code: its parent is gone too. A dialog the
        // store threw away with the box in it still is the box's parent.
        if (!host.isConnected && !host.parentNode) return false
        const parent = caramelOpenModal() || document.body
        if (host.parentNode === parent && host.isConnected) return true
        putInto(host, parent)
        if (parent !== document.body)
            parent.addEventListener('close', place, { once: true })
        return true
    }
    document.body.appendChild(host)
    place()
    const timer = setInterval(() => {
        if (!place()) clearInterval(timer)
    }, LOOK_AGAIN_MS)
}
