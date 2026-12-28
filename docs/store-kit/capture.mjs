// node capture.mjs <unpacked extension> <raw dir> <desk|phone|pad>
// Runs the real extension in a made-up shop and takes the five screens. The shop
// is answered inside the browser: nothing reaches a store, and writes to Caramel
// are answered here too, so a run leaves no trace in any number.
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const [dist, out, form] = process.argv.slice(2)
const { chromium } = createRequire(
    new URL('../../apps/caramel-extension/package.json', import.meta.url),
)('playwright')
fs.mkdirSync(out, { recursive: true })
const F = {
    desk: { viewport: { width: 1080, height: 675 }, deviceScaleFactor: 2.5 },
    phone: {
        viewport: { width: 430, height: 932 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
    },
    pad: {
        viewport: { width: 820, height: 1180 },
        deviceScaleFactor: 2.5,
        isMobile: true,
        hasTouch: true,
    },
}[form]
const HOST = 'clay.locj.space',
    SUB = 12800
const WORTH = { CLAY15: 1920, KILN10: 1280, WELCOME5: 640 }
const ITEMS = [
    { t: 'Stoneware cups, set of 5', v: 'Sand', p: 4800, i: 3 },
    { t: 'Glazed plates, set of 6', v: 'Pale blue', p: 8000, i: 1 },
]
const now = new Date().toISOString()
const C = (id, code, title, description, amt, over = {}) => ({
    id: String(900000 + id),
    code,
    site: HOST,
    title,
    description,
    rating: 4.6,
    discount_type: 'PERCENTAGE',
    discount_amount: amt,
    expiry: '-',
    expired: false,
    timesUsed: 0,
    status: 'valid',
    verificationMessage: null,
    newCustomersOnly: false,
    minimumOrder: null,
    minimumOrderCurrency: null,
    lastWorkedAt: now,
    lastFailedAt: null,
    failCount: 0,
    failWeight: 0,
    keepsFailing: false,
    recentlyFailing: false,
    recentlyRefused: false,
    ...over,
})
const LIST = [
    C(
        3,
        'CLAY15',
        '15% off your order',
        'Works on everything in the shop.',
        15,
    ),
    C(2, 'KILN10', '10% off tableware', 'Cups, plates and bowls.', 10),
    C(
        1,
        'WELCOME5',
        '5% off your order',
        'Works on everything in the shop.',
        5,
    ),
    C(4, 'GLAZE8', '8% off glazed pieces', 'Glazed plates and bowls.', 8),
]
let live = null
const sent = [],
    other = new Set(),
    errs = []
const cart = () => {
    const d = live ? WORTH[live] : 0
    return {
        token: 'demo',
        currency: 'USD',
        item_count: 2,
        total_price: SUB - d,
        total_discount: d,
        original_total_price: SUB,
        items: ITEMS.map((x, n) => ({
            id: n + 1,
            title: x.t,
            quantity: 1,
            price: x.p,
            line_price: x.p,
        })),
        discount_codes: live ? [{ code: live, applicable: true }] : [],
        cart_level_discount_applications: live
            ? [{ title: live, total_allocated_amount: d }]
            : [],
    }
}
const page =
    () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your cart</title><style>
*{box-sizing:border-box}body{margin:0;font:16px/1.45 Inter,"Helvetica Neue",Arial,sans-serif;color:#22201d;background:#faf8f5}
header{display:flex;justify-content:space-between;align-items:center;padding:22px 48px;background:#fff;border-bottom:1px solid #ebe5dd}
header{height:76px}.bar{height:92px}header b{font:600 24px Georgia,serif;letter-spacing:.02em}nav{display:flex;gap:28px;color:#6d665d;font-size:15px}
main{max-width:1120px;margin:0 auto;padding:12px 48px 40px;display:grid;grid-template-columns:1.35fr 1fr;gap:56px}h1{font:500 34px Georgia,serif;margin:0 0 22px}
.it{display:flex;gap:20px;padding:20px 0;border-top:1px solid #ebe5dd}.it img{width:116px;height:116px;object-fit:cover;border-radius:10px}.it p{margin:4px 0;color:#6d665d;font-size:15px}.it strong{font-weight:600}.it span{margin-left:auto;font-weight:600}
aside{background:#fff;border:1px solid #ebe5dd;border-radius:14px;padding:26px;align-self:start}.r{display:flex;justify-content:space-between;margin:0 0 12px;color:#6d665d}.tot{border-top:1px solid #ebe5dd;padding-top:14px;color:#22201d;font-size:20px;font-weight:600}
form{display:flex;gap:8px;margin:16px 0}input{flex:1;min-width:0;padding:12px;border:1px solid #d9d1c6;border-radius:8px;font:inherit}button,.go{border:0;border-radius:8px;padding:12px 16px;font:600 15px Inter,Arial,sans-serif;background:#ebe5dd;color:#22201d}.go{display:block;text-align:center;background:#22201d;color:#fff;text-decoration:none;padding:15px}
.more{max-width:1120px;margin:0 auto;padding:0 48px 60px}.more h2{font:500 24px Georgia,serif;margin:0 0 16px}.g{display:grid;grid-template-columns:repeat(4,1fr);gap:20px}.g img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:10px;display:block}.g p{margin:8px 0 0;font-size:15px}#d:empty{display:none}#d{color:#2f7a4d}
@media(max-width:900px){main{padding:8px 32px 28px;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:32px}.more{padding:0 32px 40px}.it img{width:92px;height:92px}header{padding:20px 32px}aside{padding:22px}}@media(max-width:700px){header{padding:18px 20px}nav{display:none}main{display:block;padding:8px 20px 24px}header{height:66px}.bar{height:104px}h1{font-size:28px;margin-bottom:14px}.it{padding:16px 0;gap:14px}.it img{width:88px;height:88px}aside{margin-top:14px;padding:20px}.more{padding:8px 20px 40px}.g{grid-template-columns:1fr 1fr;gap:14px}}
</style></head><body><header><b>Clay Room</b><nav><span>Cups</span><span>Plates</span><span>Vases</span><span>Cart (2)</span></nav></header><div class="bar"></div><main><section><h1>Your cart</h1>${ITEMS.map(x => `<div class="it"><img src="/ph/${x.i}.jpg" alt=""><div><strong>${x.t}</strong><p>${x.v}</p><p>Qty 1</p></div><span>$${(x.p / 100).toFixed(2)}</span></div>`).join('')}</section><aside><div class="r"><span>Subtotal</span><span>$${(SUB / 100).toFixed(2)}</span></div><div class="r" id="d"></div><form action="/cart"><input name="discount" placeholder="Discount code" aria-label="Discount code"><button>Apply</button></form><div class="r tot"><span>Total</span><span class="total" id="t"></span></div><a class="go" href="/checkout">Checkout</a></aside></main><section class="more"><h2>You may also like</h2><div class="g">${[
        [0, 'White mug', '$18.00'],
        [2, 'Bottle vases', '$64.00'],
        [1, 'Side plate', '$14.00'],
        [3, 'Small cup', '$12.00'],
    ]
        .map(
            x =>
                `<div><img src="/ph/${x[0]}.jpg" alt=""><p>${x[1]} · ${x[2]}</p></div>`,
        )
        .join(
            '',
        )}</div></section><script>const s=async()=>{const c=await(await fetch('/cart.js')).json();t.textContent='$'+(c.total_price/100).toFixed(2);d.innerHTML=c.discount_codes[0]?'<span>Code '+c.discount_codes[0].code+'</span><span>-$'+(c.total_discount/100).toFixed(2)+'</span>':''};s();setInterval(s,700)</script></body></html>`
const R = { form }
const ctx = await chromium.launchPersistentContext(
    fs.mkdtempSync(join(tmpdir(), 'caramel-shop-')),
    {
        headless: false,
        executablePath: process.env.CHR,
        locale: 'en-US',
        timezoneId: 'America/New_York',
        ...F,
        args: [
            '--headless=new',
            '--no-sandbox',
            '--hide-scrollbars',
            `--disable-extensions-except=${dist}`,
            `--load-extension=${dist}`,
        ],
    },
)
const snap = (p, n) => p.screenshot({ path: `${out}/${form}-${n}.png` })
try {
    await ctx.route(/^https?:\/\//, async rt => {
        const q = rt.request(),
            u = new URL(q.url())
        if (/^(.+\.)?grabcaramel\.com$/.test(u.hostname)) {
            if (/^\/api\/coupons\/?$/.test(u.pathname))
                return rt.fulfill({
                    json: {
                        coupons: LIST,
                        page: 1,
                        limit: 20,
                        total: LIST.length,
                        hasMore: false,
                    },
                })
            if (q.method() !== 'GET') return rt.fulfill({ status: 204 })
            return rt.continue()
        }
        if (u.hostname !== HOST) {
            other.add(u.hostname)
            return rt.abort()
        }
        const ph = u.pathname.match(/^\/ph\/(\d)\.jpg$/)
        if (ph)
            return rt.fulfill({
                contentType: 'image/jpeg',
                body: fs.readFileSync(
                    new URL(`./photos/${ph[1]}.jpg`, import.meta.url),
                ),
            })
        if (u.pathname === '/cart.js') return rt.fulfill({ json: cart() })
        if (u.pathname === '/cart/update.js') {
            live = null
            return rt.fulfill({ json: cart() })
        }
        const m = u.pathname.match(/^\/discount\/(.+)$/)
        if (m) {
            const code = decodeURIComponent(m[1])
            sent.push(code)
            await new Promise(r => setTimeout(r, 1500))
            if (WORTH[code]) live = code
        }
        return rt.fulfill({ contentType: 'text/html', body: page() })
    })
    for (const x of ctx.pages())
        x.on('pageerror', e => errs.push(String(e).slice(0, 120)))
    const p = await ctx.newPage()
    await p.goto(`https://${HOST}/cart`)
    await p.waitForTimeout(1500)
    for (const x of ctx.pages()) if (x !== p && !x.isClosed()) await x.close()
    const pill = p.locator('#caramel-small-prompt')
    await pill.waitFor({ state: 'attached', timeout: 25000 })
    await p.waitForTimeout(1800)
    await snap(p, 'prompt')
    // the popup, for the shop tab
    const sw = ctx.serviceWorkers()[0]
    const id = new URL(sw.url()).host
    await sw.evaluate(async h => {
        const all = await chrome.tabs.query({})
        const t = all.find(x => (x.url || '').includes(h))
        const q0 = chrome.tabs.query.bind(chrome.tabs)
        chrome.tabs.query = (o, cb) =>
            o && o.active ? (cb ? cb([t]) : Promise.resolve([t])) : q0(o, cb)
    }, HOST)
    const pop = await ctx.newPage()
    await pop.setViewportSize(
        form === 'phone'
            ? { width: 430, height: 760 }
            : { width: 400, height: 640 },
    )
    await pop.goto(`chrome-extension://${id}/popup.html`)
    await pop.waitForTimeout(2500)
    await pop
        .getByText('No thanks', { exact: true })
        .click({ timeout: 5000 })
        .catch(() => {
            R.noask = 1
        })
    await pop.waitForTimeout(3800)
    await pop.screenshot({ path: `${out}/${form}-popup.png` })
    R.box = await pop.evaluate(() => {
        const c = [...document.querySelectorAll('body *')]
            .map(e => ({
                r: e.getBoundingClientRect(),
                s: getComputedStyle(e),
            }))
            .filter(
                o =>
                    parseFloat(o.s.borderRadius) > 8 &&
                    o.r.width > 280 &&
                    o.r.height > 380,
            )
            .slice(0, 2)
        return c.map(o =>
            [o.r.left, o.r.top, o.r.width, o.r.height].map(Math.round),
        )
    })
    R.popup = (await pop.locator('body').innerText())
        .replace(/\s+/g, ' ')
        .slice(0, 160)
    await pop.close()
    await p.bringToFront()
    await pill
        .getByText(/coupon|codes/i)
        .first()
        .click({ timeout: 6000 })
    const t0 = Date.now()
    while (sent.length < 3 && Date.now() - t0 < 25000)
        await p.waitForTimeout(60)
    await p.waitForTimeout(700)
    await snap(p, 'testing')
    const fin = p.locator('#caramel-final-overlay')
    await fin.waitFor({ state: 'attached', timeout: 45000 })
    await p.waitForTimeout(2600)
    await snap(p, 'result')
    const shot = await fin
        .locator('button')
        .evaluateAll(b =>
            b.map(x => x.getAttribute('aria-label') || x.textContent.trim()),
        )
    R.buttons = shot
    R.text = (await fin.evaluate(h => (h.shadowRoot || h).textContent))
        .replace(/\s+/g, ' ')
        .slice(-160)
    R.total = await p.locator('#t').textContent()
    await fin
        .getByRole('button', { name: /close|dismiss/i })
        .first()
        .click({ timeout: 5000 })
        .catch(e => {
            R.noclose = String(e).slice(0, 120)
        })
    await p.waitForTimeout(1500)
    await snap(p, 'after')
} catch (e) {
    R.err = String(e).slice(0, 400)
    try {
        await snap(ctx.pages().at(-1), 'err')
    } catch {}
} finally {
    await ctx.close()
}
R.sent = sent
R.other = [...other]
R.errs = errs
console.log(JSON.stringify(R))
