// One call to a sign-in provider (Google, Apple), tried again when the provider
// could not be reached at all.
//
// 2026-12-30: Google had already confirmed a sign-in from the extension when our
// server could not look up `www.googleapis.com` for a moment (EAI_AGAIN). The
// person got an error, and the provider's code is good for one use only.
//
// Only failures from BEFORE anything was sent are tried again, so an
// authorization code can never be sent twice. Every other failure, and the last
// one of these, is thrown to the caller as it is.
const NOTHING_WAS_SENT = new Set(['EAI_AGAIN', 'ECONNREFUSED'])

/** Waits before the second and the third try, in milliseconds. */
export const PROVIDER_RETRY_WAITS_MS: readonly number[] = [300, 1000]

function failureCode(error: unknown): string | undefined {
    const cause = error instanceof Error ? error.cause : undefined
    if (typeof cause !== 'object' || cause === null || !('code' in cause)) {
        return undefined
    }
    return typeof cause.code === 'string' ? cause.code : undefined
}

export async function providerFetch(
    url: string,
    init: RequestInit,
): Promise<Response> {
    for (const wait of PROVIDER_RETRY_WAITS_MS) {
        try {
            return await fetch(url, init)
        } catch (error) {
            const code = failureCode(error)
            if (code === undefined || !NOTHING_WAS_SENT.has(code)) throw error
            console.warn(
                `Sign-in provider ${new URL(url).host} not reached (${code}), trying again`,
            )
            await new Promise(resolve => setTimeout(resolve, wait))
        }
    }
    return fetch(url, init)
}
