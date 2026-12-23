// src/lib/analytics/recordingAttributeMask.ts
//
// Text and input masking in a session recording covers text nodes and typed
// values only. A tooltip, an accessibility label or an image description is an
// ATTRIBUTE, which a recorder stores as written, and the name of a chosen file
// is the value of its picker, the one input `maskAllInputs` leaves out.
//
// One rule for both recorders: PostHog (lib/analytics/identity.ts) calls
// `maskRecordedAttribute`, Sentry Replay (instrumentation-client.ts) takes the
// attribute names. Pinned on the real recorders by
// tests/unit/recordings-keep-no-words-from-labels.test.ts.
import { redactSensitiveText } from '@/lib/sentryPiiScrub'

/** Attributes that hold words a person reads or hears. The last three are how
 * react-tooltip, cmdk and text editors repeat visible words; none is used here
 * today. */
export const RECORDING_MASKED_ATTRIBUTES: readonly string[] = [
    'title',
    'alt',
    'placeholder',
    'label',
    'summary',
    'download',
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

/** Joins PostHog's block list. Sentry already leaves the picker's value out. */
export const FILE_INPUT_SELECTOR = 'input[type="file"]'

const MASKED = '[masked]'

/** posthog-js `session_recording.maskAttributeFn`, called for every recorded
 * attribute. A link goes through the same helper as every other recorded URL.
 * Never set `maskAllElementAttributes` beside it: posthog-js then ignores this
 * function. */
export function maskRecordedAttribute(name: string, value: string): string {
    if (!value) return value
    if (RECORDING_MASKED_ATTRIBUTES.includes(name.toLowerCase())) return MASKED
    return name === 'href' ? redactSensitiveText(value) : value
}
