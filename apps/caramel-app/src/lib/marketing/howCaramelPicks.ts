// How the extension chooses between codes, in one sentence for every page that
// explains it. The code is coupon-runner.js in apps/caramel-extension: at stores
// that take a code by link it tries up to 8 and keeps the lowest cart total; in
// a coupon box it stops at the first code that works, because trying on could
// lose it. Until 2026-12-25 the site said "keeps the biggest discount" everywhere.
// tests/unit/how-caramel-picks.test.ts holds both the sentence and the limit of 8.
export const HOW_CARAMEL_PICKS =
    'it tries up to 8 codes for you and keeps one that lowers your total. At some stores it compares them all and keeps the best.'

export const HOW_CARAMEL_TRIES = `When you tap its prompt, ${HOW_CARAMEL_PICKS}`
