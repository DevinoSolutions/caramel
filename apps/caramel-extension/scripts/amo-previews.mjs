/**
 * Replaces the pictures of the Firefox Add-ons (AMO) listing with the ones in a
 * directory. CI-only (.github/workflows/update-firefox-pictures.yml); no
 * dependencies, so it runs without a package install.
 *
 *   node scripts/amo-previews.mjs <dir>           what it would do, nothing sent
 *   node scripts/amo-previews.mjs <dir> --apply   does it
 *   node scripts/amo-previews.mjs <dir> --captions
 *       only writes the captions of the pictures that are already on the listing
 *
 * <dir> holds the pictures, shown in file-name order, and a `captions.json`
 * with one caption per file name. A picture without a caption, or a caption
 * without a picture, stops the run before anything is sent.
 *
 * The listing is never left without pictures: every new picture is uploaded
 * first, and only when all of them are in are the old ones removed. If an
 * upload or a caption fails, the pictures of this run are taken out again and
 * the old set stays as it was. At the end the listing is read back and must
 * show exactly the new set, in order.
 *
 * Captions are written in US English and in the listing's own default language.
 * Unlike the listing's texts, a picture's caption falls back to US English and
 * not to the listing's default: written in en-CA only, all five were stored and
 * shown to nobody outside Canada (2026-12-28). They go out after all uploads and
 * are read back, as a visitor from the US gets them, until they stay.
 *
 * Credentials: AMO_JWT_ISSUER and AMO_JWT_SECRET (the same pair the release
 * uses). They are never printed.
 *
 * Covered by tests/amo-previews.test.mjs.
 */
import { createHmac, randomBytes } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const API_BASE = 'https://addons.mozilla.org/api/v5'
export const ADDON = 'caramel@devino.ca'
const ATTEMPTS = 3
const MAX_WAIT_S = 90
const CAPTION_ROUNDS = 6
const CAPTION_WAIT_MS = 20_000

const b64 = value => Buffer.from(value).toString('base64url')

/** A short-lived HS256 token, the only sign-in AMO's API takes. */
export function signToken({ issuer, secret, now = Date.now() }) {
    const iat = Math.floor(now / 1000)
    const head = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
    const body = b64(
        JSON.stringify({
            iss: issuer,
            jti: randomBytes(16).toString('hex'),
            iat,
            exp: iat + 60,
        }),
    )
    const signature = createHmac('sha256', secret)
        .update(`${head}.${body}`)
        .digest('base64url')
    return `${head}.${body}.${signature}`
}

/** The pictures of a directory in file-name order, each with its caption. */
export function readPictures(dir) {
    const files = readdirSync(dir)
        .filter(name => name.endsWith('.png'))
        .toSorted()
    const captions = JSON.parse(
        readFileSync(join(dir, 'captions.json'), 'utf8'),
    )
    const missing = files.filter(name => !captions[name])
    const unused = Object.keys(captions).filter(name => !files.includes(name))
    if (files.length === 0) throw new Error(`No .png in ${dir}`)
    if (missing.length || unused.length)
        throw new Error(
            `captions.json does not match the pictures (without caption: ${missing.join(', ') || 'none'}; without picture: ${unused.join(', ') || 'none'})`,
        )
    return files.map(name => ({
        name,
        caption: captions[name],
        bytes: readFileSync(join(dir, name)),
    }))
}

/** One API call. Only a 429 is tried again: AMO did nothing in that case. */
export function createClient({ issuer, secret, apiBase, sleep }) {
    return async (method, path, { json, form } = {}) => {
        for (let attempt = 1; ; attempt++) {
            const response = await fetch(`${apiBase}${path}`, {
                method,
                headers: {
                    Authorization: `JWT ${signToken({ issuer, secret })}`,
                    ...(json ? { 'Content-Type': 'application/json' } : {}),
                },
                body: json ? JSON.stringify(json) : form,
                signal: AbortSignal.timeout(60_000),
            })
            if (response.status === 429 && attempt < ATTEMPTS) {
                const wait = Number(response.headers.get('retry-after')) || 5
                if (wait <= MAX_WAIT_S) {
                    await sleep(wait * 1000)
                    continue
                }
            }
            const text = await response.text()
            if (!response.ok)
                throw new Error(
                    `${method} ${path} answered ${response.status}: ${text.slice(0, 300)}`,
                )
            return text ? JSON.parse(text) : null
        }
    }
}

const inOrder = previews => previews.toSorted((a, b) => a.position - b.position)

// AMO's answers to a plain read are cached for minutes; a new address is not.
export const fresh = addon => `${addon}?t=${randomBytes(8).toString('hex')}`

// The language AMO shows a picture's caption in when the visitor's has none.
const FALLBACK_LOCALE = 'en-US'

/** Writes the captions and returns once the listing shows them twice in a row. */
async function writeCaptions({ call, addon, locale, wanted, sleep }) {
    const locales = [...new Set([FALLBACK_LOCALE, locale])]
    let calm = 0
    for (let round = 1; round <= CAPTION_ROUNDS; round++) {
        await sleep(CAPTION_WAIT_MS)
        const { previews } = await call('GET', fresh(addon))
        const shown = new Map(previews.map(({ id, caption }) => [id, caption]))
        const missing = wanted.filter(({ id, caption }) =>
            locales.some(language => shown.get(id)?.[language] !== caption),
        )
        calm = missing.length === 0 ? calm + 1 : 0
        if (calm === 2) return
        for (const { id, caption } of missing)
            await call('PATCH', `${addon}previews/${id}/`, {
                json: {
                    caption: Object.fromEntries(
                        locales.map(language => [language, caption]),
                    ),
                },
            })
    }
    throw new Error('The listing does not keep the captions')
}

export async function replacePreviews({
    pictures,
    issuer,
    secret,
    apply,
    captionsOnly = false,
    apiBase = API_BASE,
    log = console.log,
    sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
}) {
    const call = createClient({ issuer, secret, apiBase, sleep })
    const addon = `/addons/addon/${encodeURIComponent(ADDON)}/`
    const { previews, default_locale: locale } = await call('GET', fresh(addon))
    const old = inOrder(previews)
    log(`On the listing now: ${old.length} picture(s).`)
    for (const { name, caption } of pictures) log(`New: ${name} "${caption}"`)
    if (captionsOnly) {
        if (old.length !== pictures.length)
            throw new Error(
                `The listing has ${old.length} pictures, ${pictures.length} captions are given. Nothing was sent.`,
            )
        const wanted = old.map(({ id }, index) => ({
            id,
            caption: pictures[index].caption,
        }))
        await writeCaptions({ call, addon, locale, wanted, sleep })
        log(`The listing shows all ${wanted.length} captions.`)
        return { applied: true, old, added: [] }
    }
    if (!apply) {
        log('Dry run: nothing was sent.')
        return { applied: false, old, added: [] }
    }

    const added = []
    const first = Math.max(-1, ...old.map(preview => preview.position)) + 1
    try {
        for (const [index, { name, bytes }] of pictures.entries()) {
            const form = new FormData()
            form.set('image', new Blob([bytes], { type: 'image/png' }), name)
            form.set('position', String(first + index))
            const { id } = await call('POST', `${addon}previews/`, { form })
            added.push(id)
            log(`Uploaded ${name}`)
        }
        const wanted = pictures.map(({ caption }, index) => ({
            id: added[index],
            caption,
        }))
        await writeCaptions({ call, addon, locale, wanted, sleep })
        log('The new pictures have their captions.')
    } catch (error) {
        const left = []
        for (const id of added)
            await call('DELETE', `${addon}previews/${id}/`).catch(() =>
                left.push(id),
            )
        throw new Error(
            `The old pictures are untouched. ${left.length ? `Could not take out again: ${left.join(', ')}. ` : ''}${error.message}`,
            { cause: error },
        )
    }

    for (const { id } of old) await call('DELETE', `${addon}previews/${id}/`)
    log(`Removed ${old.length} old picture(s).`)

    const after = inOrder((await call('GET', fresh(addon))).previews)
    const now = after.map(preview => preview.id)
    if (now.join() !== added.join())
        throw new Error(
            `The listing shows ${now.join(', ') || 'nothing'}, expected ${added.join(', ')}`,
        )
    log(`The listing shows the ${added.length} new pictures, in order.`)
    return { applied: true, old, added }
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href
) {
    const [dir, flag] = process.argv.slice(2)
    const issuer = process.env.AMO_JWT_ISSUER
    const secret = process.env.AMO_JWT_SECRET
    if (!dir || (flag && !['--apply', '--captions'].includes(flag)))
        throw new Error('Usage: amo-previews.mjs <dir> [--apply | --captions]')
    if (!issuer || !secret)
        throw new Error('AMO_JWT_ISSUER and AMO_JWT_SECRET must be set')
    await replacePreviews({
        pictures: readPictures(dir),
        issuer,
        secret,
        apply: flag === '--apply',
        captionsOnly: flag === '--captions',
    })
}
