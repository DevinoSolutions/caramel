// owns: the permissions API as PROMISES, in one import-free module.
//
// Split out of permission-state.js (2026-10-15) so the service worker can ask
// the same question: permission-state.js imports caramel-base.js, which the
// worker cannot load (no `window`), while this file touches only globals. The
// popup's every-website grant and the Firefox data-collection grant
// (usage-diagnostics-consent.js) both go through it.

/**
 * The permissions API as PROMISES, or null where the runtime has none.
 *
 * Firefox and Safari expose a promise-style `browser.permissions`; Chrome and
 * Edge expose a callback-style `chrome.permissions`. The distinction is not
 * cosmetic here: caramel-base's bootstrap resolves `currentBrowser` to
 * `chrome` FIRST when both globals exist, which on Firefox is the
 * callback-shaped object — so reading the API off `currentBrowser` and calling
 * `.then` on the result would silently do nothing on the one browser this
 * whole module was written for. Prefer `browser` explicitly, wrap `chrome`.
 */
export function getPermissionsApi() {
    const promiseStyle = globalThis.browser?.permissions
    if (promiseStyle && typeof promiseStyle.contains === 'function') {
        return {
            contains: perms => promiseStyle.contains(perms),
            request: perms => promiseStyle.request(perms),
            remove: perms => promiseStyle.remove(perms),
        }
    }

    const callbackStyle = globalThis.chrome?.permissions
    if (callbackStyle && typeof callbackStyle.contains === 'function') {
        const wrap = method => perms =>
            new Promise((resolve, reject) => {
                try {
                    callbackStyle[method](perms, result => {
                        const err = globalThis.chrome?.runtime?.lastError
                        if (err) reject(new Error(err.message || String(err)))
                        else resolve(result)
                    })
                } catch (e) {
                    reject(e)
                }
            })
        return {
            contains: wrap('contains'),
            request: wrap('request'),
            remove: wrap('remove'),
        }
    }

    return null
}

// The pattern we ask ABOUT, on every runtime. Deliberately not the request
// pattern: measured in Safari 26 on macOS (2026-10-17), with "Always Allow on
// Every Website" on, permissions.getAll() lists `<all_urls>` and yet
// contains({ origins: ['<all_urls>'] }) answers false — so asking about the
// pattern we requested told every fully-enabled Safari install it could not
// run on every store. contains() with https://*/* answered true there, and
// false once the grant was narrowed to single sites, which is the question
// the banner actually asks: can the content script run on any https store.
const ALL_SITES_CONTAINS_PATTERN = 'https://*/*'

/**
 * Does the browser hold the every-website grant? `true` / `false`, or `null`
 * when the runtime cannot tell us (no permissions API, a throw, an answer that
 * is not a boolean). `null` is not `false`: the banner keys on an explicit
 * `false`, because telling a working install it has no permission is worse
 * than saying nothing.
 *
 * Carries NO timeout on purpose. Its one caller is a React effect on a banner
 * that starts hidden, so a callback-style API that never calls back simply
 * leaves this pending and shows no banner — which is already the right answer
 * for a runtime that cannot tell us. A deadline here would buy nothing and
 * cost a live timer on every mount.
 */
export function resolveAllSitesGranted() {
    const api = getPermissionsApi()
    if (!api) return Promise.resolve(null)
    return api
        .contains({ origins: [ALL_SITES_CONTAINS_PATTERN] })
        .then(has => (typeof has === 'boolean' ? has : null))
        .catch(() => null)
}
