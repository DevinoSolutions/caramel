import { firstLinkedStoreDomain } from './support/stores'
import { expect, test } from './support/test'

// The stylesheet is an external, cacheable <link>, not a copy inside every
// HTML response (next.config.mjs no longer sets experimental.inlineCss: the
// inlined sheet was embedded three times, 380 of 538 KB on a store page).
// `next dev` tags stylesheets data-precedence="next_<path>" and is skipped;
// the compose-build CI job asserts the same on a production build.

test.beforeEach(async ({ request }) => {
    const html = await (await request.get('/supported-stores')).text()
    test.skip(
        /data-precedence="next_/.test(html),
        '`next dev` serves per-file stylesheets (the compose-build CI job covers this lane)',
    )
})

test('a store page links its stylesheet and does not inline it', async ({
    page,
    request,
}) => {
    const site = await firstLinkedStoreDomain(page)
    const html = await (await request.get(`/coupons/${site}`)).text()
    expect(html).toMatch(/<link[^>]*rel="stylesheet"/)
    expect(html).not.toMatch(/<style[^>]*data-precedence="next"/)
})
