#!/usr/bin/env node
/**
 * Daily watch: does the extension real shoppers have still try a code on a real
 * Shop Pay checkout?
 *
 * 2026-12-23: Shopify had dropped the label our store configs named and added a
 * second, hidden submit button. On Shop Pay every run ended without one code
 * typed, for most Shopify stores, and nothing on our side noticed: a run that
 * tries nothing reports nothing.
 *
 * This loads the build the Chrome Web Store serves, with the store list
 * production serves, opens a few stores' Shop Pay checkout with one item, clicks
 * our prompt and looks at two things: is the Apply button found, and is a code
 * typed into the discount box. It stops there. It never signs in, fills in an
 * address or presses a pay button, and everything the extension would send to
 * our server (installs, coupon reports, savings) is dropped, so a run leaves no
 * trace in our numbers.
 *
 * A store that cannot be reached, has no fitting item or shows no prompt says
 * nothing about us: it is "unknown", never "broken". Only when too few stores
 * give an answer is that itself worth an alert, because a watch that sees
 * nothing is the failure it exists for.
 *
 * Run: node scripts/watch-shop-pay.mjs [store ...]
 * Prints one JSON line `RESULT {...}`; exits 0 whatever the verdict.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const EXTENSION_ID = 'gaimofgglbackoimfjopicmbmnlccfoe'
const CRX_URL = `https://clients2.google.com/service/update2/crx?response=redirect&prodversion=150.0&acceptformat=crx3&x=id%3D${EXTENSION_ID}%26uc`

// Each of these had a working or refused code typed on Shop Pay on 2026-12-23.
export const STORES = [
    'mykitsch.com',
    'castore.com',
    'crossrope.com',
    'diyanu.com',
    'paulfredrick.com',
]
// Fewer answers than this and the watch is blind.
export const MIN_ANSWERS = 2

const BOX = 'input[name="reductions"]'

/**
 * @param {{ reached: boolean, prompted: boolean, buttonFound: boolean, codeTyped: boolean }} seen
 * @returns {'ok' | 'broken' | 'unknown'}
 */
export function verdictOf({ reached, prompted, buttonFound, codeTyped }) {
    if (!reached || !prompted) return 'unknown'
    return buttonFound && codeTyped ? 'ok' : 'broken'
}

/**
 * What to tell us, or null when there is nothing to tell. One store alone can
 * be a store's own quirk; two, or every store that answered, is ours.
 * @param {{ store: string, verdict: 'ok' | 'broken' | 'unknown' }[]} rows
 * @returns {string | null}
 */
export function alertFor(rows) {
    const answered = rows.filter(r => r.verdict !== 'unknown')
    const broken = answered.filter(r => r.verdict === 'broken')
    if (
        broken.length >= 2 ||
        (broken.length && broken.length === answered.length)
    )
        return `On ${broken.length} of ${answered.length} Shop Pay checkouts our Apply button is not found or no code is tried: ${broken.map(r => r.store).join(', ')}.`
    if (answered.length < MIN_ANSWERS)
        return `Only ${answered.length} of ${rows.length} stores gave an answer, so this check cannot tell whether Shop Pay works.`
    return null
}

async function pickItem(store) {
    const res = await fetch(`https://${store}/products.json?limit=60`, {
        headers: { 'user-agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(12_000),
    })
    if (!res.ok) throw new Error(`products.json answered ${res.status}`)
    const { products } = await res.json()
    const item = products
        .flatMap(p => p.variants)
        .find(v => v.available && +v.price >= 15 && +v.price < 200)
    if (!item) throw new Error('no item between 15 and 200')
    return item.id
}

async function look(chromium, store, config, extDir, workDir) {
    const seen = {
        store,
        reached: false,
        prompted: false,
        buttonFound: false,
        codeTyped: false,
        note: '',
    }
    let ctx = null
    try {
        const item = await pickItem(store)
        ctx = await chromium.launchPersistentContext(
            path.join(workDir, store),
            {
                channel: 'chromium',
                headless: true,
                viewport: { width: 1400, height: 900 },
                args: [
                    `--disable-extensions-except=${extDir}`,
                    `--load-extension=${extDir}`,
                ],
            },
        )
        // Reads pass, writes do not: a watch run is not a shopper.
        await ctx.route(/^https:\/\/(www\.)?grabcaramel\.com\//, route =>
            route.request().method() === 'GET'
                ? route.continue()
                : route.abort(),
        )
        const page = await ctx.newPage()
        await page.addInitScript(box => {
            document.addEventListener(
                'input',
                e => {
                    if (e.target?.matches?.(box) && e.target.value.trim())
                        document.documentElement.dataset.caramelWatchTyped = '1'
                },
                true,
            )
        }, BOX)
        await page.goto(`https://${store}/cart/${item}:1?payment=shop_pay`, {
            waitUntil: 'domcontentloaded',
            timeout: 30_000,
        })
        await page.waitForSelector(`${BOX}:visible`, { timeout: 20_000 })
        if (new URL(page.url()).hostname !== 'shop.app')
            throw new Error('the store did not open Shop Pay')
        seen.reached = true
        seen.buttonFound = config?.couponSubmit
            ? (await page
                  .locator(config.couponSubmit)
                  .count()
                  .catch(() => 0)) > 0
            : false
        const prompt = page.getByText('Try Caramel Coupons').first()
        await prompt.waitFor({ timeout: 15_000 })
        await prompt.click()
        seen.prompted = true
        await page
            .waitForSelector('html[data-caramel-watch-typed]', {
                timeout: 20_000,
                state: 'attached',
            })
            .then(() => (seen.codeTyped = true))
            .catch(() => (seen.note = 'prompt clicked, no code typed in 20 s'))
    } catch (e) {
        seen.note = String(e?.message ?? e)
            .split('\n')[0]
            .slice(0, 160)
    } finally {
        await ctx?.close().catch(e => (seen.note += ` close: ${e.message}`))
    }
    return { ...seen, verdict: verdictOf(seen) }
}

async function main() {
    const { chromium } = await import('playwright')
    const workDir = mkdtempSync(path.join(tmpdir(), 'caramel-shop-pay-'))
    try {
        const crx = path.join(workDir, 'store.crx')
        const extDir = path.join(workDir, 'ext')
        mkdirSync(extDir)
        const res = await fetch(CRX_URL)
        if (!res.ok) throw new Error(`Chrome Web Store answered ${res.status}`)
        writeFileSync(crx, Buffer.from(await res.arrayBuffer()))
        // A CRX is a zip behind a signature header, which unzip skips.
        execFileSync(
            'python3',
            [
                '-I',
                '-c',
                'import sys,zipfile;zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])',
                crx,
                extDir,
            ],
            { stdio: 'inherit' },
        )
        const { supported } = await (
            await fetch(
                'https://grabcaramel.com/api/extension/supported-stores',
            )
        ).json()
        const stores = process.argv.slice(2).length
            ? process.argv.slice(2)
            : STORES
        const rows = await Promise.all(
            stores.map(async store => {
                const r = await look(
                    chromium,
                    store,
                    supported.find(s => s.domain === store),
                    extDir,
                    workDir,
                )
                console.log(
                    `${r.verdict.padEnd(8)} ${r.store} button=${r.buttonFound} typed=${r.codeTyped} ${r.note}`,
                )
                return r
            }),
        )
        console.log(`RESULT ${JSON.stringify({ rows, alert: alertFor(rows) })}`)
    } finally {
        rmSync(workDir, { recursive: true, force: true })
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
    await main()
