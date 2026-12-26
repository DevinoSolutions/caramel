// Our own visits, marked the same way in every Devino app (T-29260, fleet rule
// of 2026-12-26), so a count of visitors can leave us out.
//
// A marked visit is still sent. A dropped one would look the same as broken
// counting; a marked one can be found, and PostHog's "Filter out internal and
// test users" leaves it out. That setting already reads both names, so never
// rename them.
//
//   is_internal        one of our own browsers. Open any page once with
//                      ?internal=1 and the browser remembers it; ?internal=0
//                      forgets it.
//   automated_browser  a program drives the browser (navigator.webdriver).
//
// registerSuperProperties() in ./identity.ts puts them on every browser event.

export type OwnVisitMarks = {
    is_internal?: 'true'
    automated_browser?: true
}

const FLAG = 'internal'
const STORAGE_KEY = 'caramel_internal'

/** What the address asks for: mark, forget, or nothing. Any other value is a typo, not an order. */
function flagFromSearch(search: string): boolean | null {
    const value = new URLSearchParams(search).get(FLAG)
    if (value === '1') return true
    if (value === '0') return false
    return null
}

function remembered(asked: boolean | null): boolean {
    try {
        if (asked !== null) {
            window.localStorage.setItem(STORAGE_KEY, asked ? '1' : '0')
        }
        return window.localStorage.getItem(STORAGE_KEY) === '1'
    } catch {
        // Blocked storage is expected in some browsers, not a fault of ours:
        // the mark is not remembered, but this page still obeys the address.
        return asked === true
    }
}

/** The marks of the browser this runs in. Browser only. */
export function ownVisitMarks(
    search: string = window.location.search,
    automated: boolean = navigator.webdriver === true,
): OwnVisitMarks {
    return {
        ...(remembered(flagFromSearch(search))
            ? { is_internal: 'true' as const }
            : {}),
        ...(automated ? { automated_browser: true as const } : {}),
    }
}

/**
 * Puts the marks on every later event, and takes off one this browser no longer
 * has: posthog-js keeps registered properties, so leaving a name out of the next
 * register() does not remove it.
 */
export function registerOwnVisitMarks(
    client: {
        register(properties: OwnVisitMarks): void
        unregister(property: string): void
    },
    marks: OwnVisitMarks = ownVisitMarks(),
): void {
    if (marks.is_internal === undefined) client.unregister('is_internal')
    if (marks.automated_browser === undefined) {
        client.unregister('automated_browser')
    }
    if (Object.keys(marks).length > 0) client.register(marks)
}
