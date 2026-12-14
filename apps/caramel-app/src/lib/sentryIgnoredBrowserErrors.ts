// Browser error messages the SDK drops before they are sent (Sentry
// `ignoreErrors`, matched against the event's message: a string matches any
// message that contains it).
//
// 2026-12-14, CARAMEL-51: `Error: ANGLE_instanced_arrays not supported`, 164
// events from one visitor in two seconds on / (Safari 27.0.1, macOS,
// 2026-12-08), reaching window.onunhandledrejection. troika-three-text (the 3D
// text in components/HeroTicketScene.tsx) first builds its glyph SDFs on the
// GPU through webgl-sdf-generator, which throws this when the browser's WebGL
// has no ANGLE_instanced_arrays extension. troika 0.52.4 `generateSDF` then
// falls back to its JavaScript generator, so the text still renders and
// nothing is ours to fix: one report per glyph is noise. Only this exact
// message is listed; any other error from the same chunk still reports.
export const IGNORED_BROWSER_ERRORS: string[] = [
    'ANGLE_instanced_arrays not supported',
]
