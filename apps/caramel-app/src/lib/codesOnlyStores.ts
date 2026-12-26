// Stores whose codes we show but never try. The extension decides this
// (caramelIsCodesOnlyStore in apps/caramel-extension/coupon-fetch.js): Amazon's
// codes only work for specific products, so trying them on an ordinary cart won
// nothing. This is the same rule for the website, so a store page never promises
// a try that will not happen. tests/unit/codes-only-stores.test.tsx compares the
// two patterns.
//
// No imports: the coupon list is a client component.
const CODES_ONLY_STORE = /(^|\.)amazon\.(com?\.)?[a-z]{2,3}$/i

export function isCodesOnlyStore(host: string): boolean {
    return CODES_ONLY_STORE.test(host.replace(/\.$/, ''))
}
