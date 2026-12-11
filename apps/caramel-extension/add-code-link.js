// "Know a code? Add it on Caramel" — where that link goes.
//
// The website's store page is /coupons/<host>. The page itself collapses any
// host to the store's registrable domain (www.nike.com and nike.com are the
// same store: apps/caramel-app resolveStoreDomain), so the extension passes the
// host it has, minus "www.", and does not guess a registrable domain. The page
// carries the add-a-code form at #add-code.
//
// A host with nothing usable in it (no domain, odd characters) falls back to
// the general /coupons page, with no anchor.
//
// Returns a PATH: the popup joins it with caramelUrl(), the content script with
// CARAMEL_ENV.baseUrl, because they reach the base URL by different routes.
export function caramelAddCodePath(host) {
    const clean = String(host || '')
        .trim()
        .toLowerCase()
        .replace(/^www\./, '')
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9-]+)+$/.test(clean))
        return 'coupons'
    return `coupons/${clean}#add-code`
}

export const CARAMEL_ADD_CODE_LABEL = 'Know a code? Add it on Caramel'
