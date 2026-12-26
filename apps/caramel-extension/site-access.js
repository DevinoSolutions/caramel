// owns: the first page of a Firefox install that came without site access
// (entrypoints/site-access): ask for the access, then go on to /welcome.

import { CARAMEL_BASE_URL } from './caramel-env.js'
import { getPermissionsApi, resolveAllSitesGranted } from './permissions-api.js'

const REFUSED =
    'Caramel stays off until you allow it. You can press the button again.'

/** The /welcome address the background passed on; anything else is our own /welcome. */
export function nextPage(search) {
    const welcome = new URL('welcome', `${CARAMEL_BASE_URL}/`)
    try {
        const next = new URL(new URLSearchParams(search).get('next') ?? '')
        if (next.origin === welcome.origin && next.pathname === '/welcome')
            return next.toString()
    } catch {
        // No usable address: the plain page below is right.
    }
    return welcome.toString()
}

export function startSiteAccessPage(doc, location) {
    const next = nextPage(location.search)
    const status = doc.getElementById('status')
    // Also when the access was given somewhere else: in Firefox's own add-on
    // settings, or in the popup while this page stayed open.
    const goOnIfGranted = async () => {
        if ((await resolveAllSitesGranted()) === true) location.replace(next)
    }

    doc.getElementById('later').href = next
    doc.getElementById('allow').addEventListener('click', () => {
        status.textContent = ''
        // First thing in the click: Firefox refuses a request that comes after
        // an await, because the click no longer counts as the user's.
        getPermissionsApi()
            .request({ origins: ['https://*/*'] })
            .then(granted => {
                if (granted) location.replace(next)
                else status.textContent = REFUSED
            })
            .catch(() => {
                status.textContent = REFUSED
            })
    })
    globalThis.browser?.permissions?.onAdded?.addListener(goOnIfGranted)
    return goOnIfGranted()
}
