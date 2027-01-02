/**
 * Sets the tags of the Firefox Add-ons (AMO) listing. CI-only
 * (.github/workflows/update-firefox-pictures.yml, confirm = TAGS); no
 * dependencies, so it runs without a package install.
 *
 *   node scripts/amo-tags.mjs           what it would do, nothing sent
 *   node scripts/amo-tags.mjs --apply   does it
 *
 * Only the tags are sent, so the listing's name, texts and pictures can't
 * change. AMO has a fixed list of tags (/addons/tags/); one that isn't on it
 * stops the run before anything is sent.
 *
 * Covered by tests/amo-tags.test.mjs.
 */
import { pathToFileURL } from 'node:url'
import { ADDON, API_BASE, createClient, fresh } from './amo-previews.mjs'

export const LISTING_TAGS = ['coupon', 'shopping']

const same = (a, b) => a.toSorted().join() === b.toSorted().join()

export async function setTags({
    issuer,
    secret,
    apply,
    tags = LISTING_TAGS,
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
    const { tags: old } = await call('GET', fresh(addon))
    log(`Tags now: ${old.join(', ') || 'none'}. Wanted: ${tags.join(', ')}.`)
    if (same(old, tags)) return { applied: false, old }
    if (!apply) {
        log('Dry run: nothing was sent.')
        return { applied: false, old }
    }
    await call('PATCH', addon, { json: { tags } })
    const { tags: shown } = await call('GET', fresh(addon))
    if (!same(shown, tags))
        throw new Error(`The listing shows: ${shown.join(', ') || 'none'}`)
    log('The listing shows the tags.')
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
        throw new Error('Usage: amo-tags.mjs [--apply]')
    if (!issuer || !secret)
        throw new Error('AMO_JWT_ISSUER and AMO_JWT_SECRET must be set')
    await setTags({ issuer, secret, apply: flag === '--apply' })
}
