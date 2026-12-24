// src/lib/analytics/recordingAttributeMask.ts
//
// Text and input masking in a session recording covers text nodes and typed
// values only. A tooltip, an accessibility label or an image description is an
// ATTRIBUTE, which a recorder stores as written, and `maskAllInputs` leaves out
// two kinds of input: hidden fields, and file pickers, whose value is the name
// of the chosen file.
//
// One rule for both recorders: PostHog (lib/analytics/identity.ts) calls
// `maskRecordedAttribute`, Sentry Replay (instrumentation-client.ts) takes the
// attribute names. Pinned on the real recorders by
// tests/unit/recordings-keep-no-words-from-labels.test.ts.
import { redactSensitiveText } from '@/lib/sentryPiiScrub'

/** Attributes that hold words a person reads, hears or typed: react-select
 * repeats the text typed into it in `data-value`, and `content` is a `<meta>`
 * tag's. `data-tooltip-content` (react-tooltip) and `data-placeholder` (text
 * editors) are not used here today. */
export const RECORDING_MASKED_ATTRIBUTES: readonly string[] = [
    'title',
    'alt',
    'placeholder',
    'label',
    'summary',
    'download',
    'content',
    'aria-label',
    'aria-description',
    'aria-placeholder',
    'aria-roledescription',
    'aria-valuetext',
    'data-radix-toast-announce-alt',
    'data-tooltip-content',
    'data-value',
    'data-placeholder',
]

/** Joins the block list of both recorders. */
export const UNMASKED_INPUT_SELECTOR =
    'input[type="file"], input[type="hidden"]'

/** A mail address, as written or percent-encoded. */
const MAIL_ADDRESS =
    /[^\s@/?#=&"'<>]+(?:@|%40)[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+/i

const MASKED = '[masked]'

/** posthog-js `session_recording.maskAttributeFn`, called for every recorded
 * attribute. A link goes through the same helper as every other recorded URL;
 * a mail address is masked wherever it sits.
 * Never set `maskAllElementAttributes` beside it: posthog-js then ignores this
 * function. */
export function maskRecordedAttribute(name: string, value: string): string {
    if (!value) return value
    if (RECORDING_MASKED_ATTRIBUTES.includes(name.toLowerCase())) return MASKED
    const kept = name === 'href' ? redactSensitiveText(value) : value
    if (name === 'class' || name === 'style') return kept
    return MAIL_ADDRESS.test(kept) ? MASKED : kept
}
