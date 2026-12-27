// src/lib/analytics/clickEventPrivacy.ts
//
// posthog-js click events (autocapture) store the clicked element's attributes
// and its visible text. The attributes that hold words are left out by name
// (RECORDING_MASKED_ATTRIBUTES, in identity.ts). The text stays on public pages,
// where it is our own wording, and goes on the signed-in ones, where it can be a
// store the shopper follows or an app they connected.
import { redactSensitiveText } from '@/lib/sentryPiiScrub'
import type { BeforeSendFn } from 'posthog-js'

const SIGNED_IN_PATH = /^\/(?:profile|oauth\/consent)(?:\/|$)/
/** `text="…"` inside `$elements_chain`, where a quote is written `\"`.
 * Any other word is read whole and kept, so `nth-text="…"` is not taken for it (no
 * lookbehind: Safari before 16.4 cannot parse one and drops the whole script). */
const CHAIN_TEXT = /(text)="(?:[^"\\]|\\.)*"|[\w-]+/g

/** posthog-js `before_send`. Only events about an element carry its text: in
 * `$el_text`, and again in `$elements` or, once the server's config is loaded,
 * `$elements_chain`. */
export const hideClickedText: BeforeSendFn = event => {
    if (!event) return event
    const { properties } = event
    const signedIn = SIGNED_IN_PATH.test(String(properties.$pathname))
    const elements: Record<string, unknown>[] = properties.$elements ?? []
    for (const holder of [properties, ...elements]) {
        if (typeof holder.$el_text !== 'string') continue
        if (signedIn) delete holder.$el_text
        else holder.$el_text = redactSensitiveText(holder.$el_text)
    }
    const chain: unknown = properties.$elements_chain
    if (typeof chain === 'string') {
        properties.$elements_chain = signedIn
            ? chain.replace(CHAIN_TEXT, (part, text?: string) =>
                  text ? 'text=""' : part,
              )
            : redactSensitiveText(chain)
    }
    return event
}
