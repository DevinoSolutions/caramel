// src/lib/surface/detectPlatform.ts
//
// Which store listing this visitor most likely wants. Copied from uNotes'
// `lib/device/detectPlatform.ts` (fleet growth-prompts spec, 2026-09-18) and
// extended with the BROWSER, because Caramel's installed product is a browser
// extension: the OS decides whether an extension can exist at all (Android
// Chrome has no extensions; iOS only Safari's), the browser decides which
// store.
//
// Pure functions over a user-agent string rather than a hook that pokes at
// `window`, so every rule is unit-testable — inline sniffing in a component can
// only be checked by opening the page on the device.

export type DevicePlatform = 'ios' | 'android' | 'macos' | 'windows' | 'unknown'

export type BrowserFamily = 'chrome' | 'edge' | 'firefox' | 'safari' | 'other'

/**
 * Order matters. iPadOS 13+ reports a desktop Safari user-agent that is
 * indistinguishable from macOS, which is why the caller passes
 * `maxTouchPoints` — a Mac has 0, an iPad has 5. Without that check every iPad
 * visitor is sent to the Mac listing.
 */
export function detectPlatform(
    userAgent: string,
    maxTouchPoints = 0,
): DevicePlatform {
    const ua = userAgent.toLowerCase()

    if (/iphone|ipod/.test(ua)) return 'ios'
    if (/ipad/.test(ua)) return 'ios'

    if (/android/.test(ua)) return 'android'

    if (/mac os x|macintosh/.test(ua)) {
        return maxTouchPoints > 1 ? 'ios' : 'macos'
    }

    if (/windows/.test(ua)) return 'windows'

    return 'unknown'
}

/**
 * Whether this is a computer, where every browser we have a listing for can
 * install Caramel. A phone can too, but only in ONE browser: Safari on iPhone
 * and iPad (App Store, iOS 16.4 or later) and Firefox on Android (120 or
 * later). See phoneBrowserFor below. `unknown` is
 * Linux / ChromeOS / anything unrecognised on a desktop — treated as desktop,
 * because every Chromium and Firefox there installs from the stores.
 *
 * The install prompt and the /supported-stores callout ask this and still leave
 * phones out; the home page button and the install strip on the coupon pages offer
 * a phone the browser that works there.
 */
export function canInstallExtension(platform: DevicePlatform): boolean {
    return (
        platform === 'macos' || platform === 'windows' || platform === 'unknown'
    )
}

/** The only browser in which a phone can run the extension; null on a computer. */
export function phoneBrowserFor(
    platform: DevicePlatform,
): 'safari' | 'firefox' | null {
    if (platform === 'ios') return 'safari'
    if (platform === 'android') return 'firefox'
    return null
}

/**
 * Order matters here too: Edge and every Chromium browser say "Chrome", and
 * Chrome (like everything WebKit-derived) says "Safari", so the more specific
 * token is tested first. Anything Chromium we have no listing for (Brave,
 * Opera, Vivaldi, Arc) reports as `chrome` on purpose — they all install from
 * the Chrome Web Store.
 */
export function detectBrowser(userAgent: string): BrowserFamily {
    const ua = userAgent.toLowerCase()

    if (/edg\//.test(ua)) return 'edge'
    if (/firefox|fxios/.test(ua)) return 'firefox'
    if (/crios|chrome|chromium/.test(ua)) return 'chrome'
    if (/safari/.test(ua)) return 'safari'

    return 'other'
}
