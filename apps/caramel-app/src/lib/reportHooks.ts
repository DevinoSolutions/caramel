// The Sentry hooks both inits use: the fleet's shared filter first (`reportFilter`: the
// forms every app has in common), then this app's own rules (`sentryPiiScrub`: search
// words, e-mail addresses, IPs, element labels). In this order because the own
// placeholders hold a space, which would end a shared pattern early. `null` means "could
// not be cleaned": Sentry then sends nothing.
import type { Breadcrumb } from '@sentry/nextjs'
import { createSentryFilter } from './reportFilter'
import {
    scrubSentryBreadcrumb as ownBreadcrumb,
    scrubSentryEvent as ownEvent,
    scrubReplayRecordingEvent as ownRecordingEvent,
    scrubSentrySpan as ownSpan,
} from './sentryPiiScrub'

const shared = createSentryFilter()

export function scrubSentryEvent<T extends Parameters<typeof ownEvent>[0]>(
    event: T,
): T | null {
    const clean = shared.beforeSend(event)
    return clean && ownEvent(clean)
}

export function scrubSentrySpan<S extends object>(span: S): S {
    return ownSpan(shared.beforeSendSpan(span))
}

export function scrubSentryBreadcrumb(
    breadcrumb: Breadcrumb,
): Breadcrumb | null {
    const clean = shared.beforeBreadcrumb(breadcrumb)
    return clean && ownBreadcrumb(clean)
}

export const scrubReplayRecordingEvent: typeof ownRecordingEvent = event => {
    const clean = shared.beforeAddRecordingEvent(event)
    return clean && ownRecordingEvent(clean)
}
