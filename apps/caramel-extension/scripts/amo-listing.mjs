/**
 * Sets the tags and the developer comment of the Firefox Add-ons (AMO)
 * listing. CI-only
 * (.github/workflows/update-firefox-pictures.yml, confirm = LISTING); no
 * dependencies, so it runs without a package install.
 *
 *   node scripts/amo-listing.mjs           what it would do, nothing sent
 *   node scripts/amo-listing.mjs --apply   does it
 *
 * Only these two are sent, so the listing's name, description and pictures
 * can't change. AMO has a fixed list of tags (/addons/tags/); one that isn't on it
 * stops the run before anything is sent.
 *
 * Covered by tests/amo-listing.test.mjs.
 */
import { pathToFileURL } from 'node:url'
import { ADDON, API_BASE, createClient, fresh } from './amo-previews.mjs'

export const LISTING_TAGS = ['coupon', 'shopping']
export const LISTING_COMMENT =
    'Coming from Honey? It is no longer available for Firefox since 30 December 2026. What changed, and how to switch: https://grabcaramel.com/honey-extension'
const LOCALE = 'en-CA' // the listing's only language

// AMO answers a text as HTML, each link wrapped in an address of its own.
const plain = text =>
    (text?.[LOCALE] ?? '')
        .replace(/<[^>]+>/g, '')
        .replaceAll('&#39;', "'")
        .replaceAll('&amp;', '&')
        .trim()

const same = (a, b) => a.toSorted().join() === b.toSorted().join()

export async function setListing({
    issuer,
    secret,
    apply,
    tags = LISTING_TAGS,
    comment = LISTING_COMMENT,
    apiBase = API_BASE,
    log = console.log,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
}) {
    const call = createClient({ issuer, secret, apiBase, sleep })
    const addon = `/addons/addon/${encodeURIComponent(ADDON)}/`
    const allowed = await call('GET', '/addons/tags/')
    const unknown = tags.filter(tag => !allowed.includes(tag))
    if (unknown.length)
        throw new Error(`AMO has no such tag: ${unknown.join(', ')}`)
    const read = async () => {
        const now = await call('GET', fresh(addon))
        return { tags: now.tags, comment: plain(now.developer_comments) }
    }
    const isDone = now => same(now.tags, tags) && now.comment === comment
    const old = await read()
    log(`Now: ${JSON.stringify(old)}`)
    if (isDone(old)) return { applied: false, old }
    if (!apply) {
        log(`Wanted: ${JSON.stringify({ tags, comment })}`)
        log('Dry run: nothing was sent.')
        return { applied: false, old }
    }
    await call('PATCH', addon, {
        json: { tags, developer_comments: { [LOCALE]: comment } },
    })
    const shown = await read()
    if (!isDone(shown))
        throw new Error(`The listing shows: ${JSON.stringify(shown)}`)
    log('The listing shows both.')
    return { applied: true, old }
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href
) {
    const flag = process.argv[2]
    const issuer = process.env.AMO_JWT_ISSUER
    const secret = process.env.AMO_JWT_SECRET
    if (flag && flag !== '--apply')
        throw new Error('Usage: amo-listing.mjs [--apply]')
    if (!issuer || !secret)
        throw new Error('AMO_JWT_ISSUER and AMO_JWT_SECRET must be set')
    await setListing({ issuer, secret, apply: flag === '--apply' })
}
