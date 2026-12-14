// Browser error messages the SDK drops before they are sent (Sentry
// `ignoreErrors`, matched against the event's message: a string matches any
// message that contains it).
//
// 2026-12-14, CARAMEL-51: `Error: ANGLE_instanced_arrays not supported`, 164
// events from one visitor in two seconds on / (Safari 27.0.1, macOS,
// 2026-12-08), reaching window.onunhandledrejection. The stack
// (withTexture, withProgram, setAttribute, getExtension) is webgl-sdf-generator
// 1.1.1 `renderImageData`, which troika-three-text 0.52.4 calls AFTER its
// JavaScript fallback, to paint the SDF into the glyph atlas. troika's
// `generateSDF` already catches the failed GPU attempt, so this is the
// fallback path failing, most likely because the SDF canvas lost its WebGL
// context (getExtension returns null for an extension WebGL1 always has).
// The text builder's promise then rejects, the hero scene in
// components/HeroTicketScene.tsx never reports ready, and the visitor keeps
// the static poster image instead of the 3D hero. The page still works, but
// the 3D text does NOT render. Nothing here is ours to fix and one report per
// glyph is noise, but ignoring it also hides how often the 3D hero fails to
// appear.
// TODO: count this once per session (e.g. a PostHog event or a sampled Sentry
// message) instead of dropping it, so the 3D-hero failure rate stays visible.
// Only this exact message is listed; any other error from the same chunk
// still reports.
export const IGNORED_BROWSER_ERRORS: string[] = [
    'ANGLE_instanced_arrays not supported',
]
