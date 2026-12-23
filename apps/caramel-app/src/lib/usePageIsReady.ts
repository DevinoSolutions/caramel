import { useSyncExternalStore } from 'react'

const subscribe = () => () => {}

/**
 * False in the server's HTML, true once React runs on the page.
 *
 * A submit button stays disabled until then. Pressed earlier, the form would be sent by the browser
 * itself, not by our handler, and the pages answer that with an error (405).
 */
export function usePageIsReady(): boolean {
    return useSyncExternalStore(
        subscribe,
        () => true,
        () => false,
    )
}
