// node compose.mjs <raw dir> <out dir> <mac|web|ff|iphone|ipad>
// One headline and one real screen per picture, at the store's exact size.
// INTER_TTF = the variable Inter font (github.com/google/fonts, ofl/inter).
import fs from 'node:fs'
import { createRequire } from 'node:module'
const [raw, out, kind] = process.argv.slice(2)
const { chromium } = createRequire(
    new URL('../../apps/caramel-extension/package.json', import.meta.url),
)('playwright')
const K = {
    mac: ['desk', 1280, 800, 2],
    web: ['desk', 1280, 800, 1],
    ff: ['desk', 1280, 800, 1.875],
    iphone: ['phone', 430, 932, 3],
    ipad: ['pad', 1024, 1366, 2],
}[kind]
const [form, W, H, S] = K
fs.mkdirSync(`${out}/${kind}`, { recursive: true })
const b64 = f =>
    `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`
const img = n => b64(`${raw}/${form}-${n}.png`),
    font = `data:font/ttf;base64,${fs.readFileSync(process.env.INTER_TTF).toString('base64')}`
const O = '#ea6925',
    L = '#fff1e6'
const T = [
    ['result', 'Coupon codes, tried for you', '', O],
    ['prompt', 'One tap at checkout', 'On supported stores', L],
    ['testing', 'It tries up to 8 codes', 'You just watch', O],
    ['after', 'The discount lands in your cart', '', L],
    [
        'popup',
        'Or copy a code yourself',
        'Free, open source, no account needed',
        O,
    ],
]
const css = `@font-face{font-family:H;src:url(${font});font-weight:100 900}*{box-sizing:border-box;margin:0}body{width:${W}px;height:${H}px;overflow:hidden;position:relative;font-family:H}
h1{font-weight:800;letter-spacing:-.035em;line-height:1.03;text-wrap:balance}p{font-weight:600;letter-spacing:-.01em;text-wrap:balance}
.win{position:absolute;overflow:hidden;background:#fff;box-shadow:0 26px 60px rgba(40,18,4,.30)}.win img{display:block;position:absolute;max-width:none}
.bar{position:absolute;inset:0 0 auto 0;height:40px;background:#f3efea;display:flex;align-items:center;gap:8px;padding:0 16px;z-index:2;border-bottom:1px solid #e4ddd4}.bar i{width:12px;height:12px;border-radius:50%}.bar span{margin:0 auto;font:500 14px H;color:#6d665d;transform:translateX(-26px)}
`
const bar = `<div class="bar"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><span>clay.locj.space</span></div>`
// window: left, top, width, height, scale of the capture, shift x, shift y (capture px at css size)
const D = {
    result: { t: [72, 236, 400], w: [500, 70, 860, 800, 1.12, -148, -30] },
    prompt: { t: [72, 250, 400], w: [510, 70, 790, 800, 1.6, -950, -124] },
    testing: { t: [850, 250, 370], w: [-80, 70, 860, 800, 1.3, -290, -64] },
    after: { t: [72, 236, 420], w: [510, 70, 790, 800, 1.6, -950, -124] },
    popup: {
        t: [72, 250, 480],
        w: [700, 66, 343 * 1.22, 543 * 1.22, 1.22, -28 * 1.22, -16 * 1.22],
    },
}
const br = await chromium.launch({
    executablePath: process.env.CHR,
    args: ['--no-sandbox'],
})
const ctx = await br.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: S,
})
const pg = await ctx.newPage()
const rep = []
for (let i = 0; i < T.length; i++) {
    const [n, h, sub, bg] = T[i],
        dark = bg === O,
        fg = dark ? '#fff' : '#22150c',
        sc = dark ? '#fff' : '#a1410f'
    let body
    if (form === 'desk') {
        const { t, w } = D[n],
            pop = n === 'popup',
            cw = pop ? 400 : 1080
        body = `<div style="position:absolute;left:${t[0]}px;top:${t[1]}px;width:${t[2]}px;color:${fg}"><h1 style="font-size:68px">${h}</h1>${sub ? `<p style="font-size:27px;margin-top:22px;line-height:1.3;color:${sc}">${sub}</p>` : ''}</div>
    <div class="win" style="left:${w[0]}px;top:${w[1]}px;width:${w[2]}px;height:${w[3]}px;border-radius:18px">${pop ? '' : bar}<img src="${img(n)}" style="width:${cw * w[4]}px;left:${w[5]}px;top:${(pop ? 0 : 40) + w[6]}px"></div>`
    } else {
        const ph = form === 'phone',
            pop = n === 'popup',
            fs1 = ph ? 50 : 88,
            top = ph ? 62 : 96
        const ps = ph ? 1.1 : 1.65,
            dw = ph ? 350 : 880,
            dx = (W - dw) / 2,
            dy = ph ? 262 : 372,
            r = ph ? 46 : 34,
            b = ph ? 9 : 14,
            cw = dw - 2 * b,
            st = ph ? 40 : 30
        const status = `<div style="position:absolute;inset:0 0 auto 0;height:${st}px;background:#fff;z-index:2;display:flex;justify-content:space-between;align-items:center;padding:${ph ? '6px 26px 0' : '4px 26px 0'};font:700 ${ph ? 14 : 15}px H;color:#22201d"><span>9:41</span><svg width="26" height="12" viewBox="0 0 26 12"><rect x=".5" y=".5" width="22" height="11" rx="3" fill="none" stroke="#22201d" opacity=".5"/><rect x="2" y="2" width="19" height="8" rx="1.8" fill="#22201d"/><rect x="24" y="4" width="1.8" height="4" rx=".9" fill="#22201d" opacity=".5"/></svg></div>`
        const dim = n === 'result' || n === 'testing'
        body =
            `<div style="position:absolute;left:${ph ? 26 : 90}px;right:${ph ? 26 : 90}px;top:${top}px;text-align:center;color:${fg}"><h1 style="font-size:${fs1}px">${h}</h1>${sub ? `<p style="font-size:${ph ? 21 : 34}px;margin-top:${ph ? 14 : 22}px;color:${sc}">${sub}</p>` : ''}</div>` +
            (pop
                ? `<div class="win" style="left:${(W - 344 * ps) / 2}px;top:${ph ? 284 : 430}px;width:${344 * ps}px;height:${543 * ps}px;border-radius:${16 * ps}px"><img src="${img(n)}" style="width:${(ph ? 430 : 400) * ps}px;left:${(ph ? -38 : -28) * ps}px;top:${-16 * ps}px"></div>`
                : `<div class="win" style="left:${dx}px;top:${dy}px;width:${dw}px;height:${H}px;border-radius:${r}px;border:${b}px solid #1b1714;background:#faf8f5">${dim ? '' : status}<img src="${img(n)}" style="width:${cw}px;left:0;top:${dim ? 0 : st}px"></div>`)
    }
    await pg.setContent(
        `<!doctype html><meta charset="utf-8"><style>${css}</style><body style="background:${bg}">${body}`,
    )
    await pg.evaluate(() => document.fonts.ready)
    await pg.waitForTimeout(150)
    rep.push(
        await pg.evaluate(() => {
            const title = document.querySelector('h1'),
                r = document.createRange()
            r.selectNodeContents(title)
            const l = new Set(
                [...r.getClientRects()].map(x => Math.round(x.top)),
            )
            return (
                l.size +
                'l' +
                (title.scrollWidth > title.clientWidth + 1 ? ' WIDE' : '')
            )
        }),
    )
    await pg.screenshot({ path: `${out}/${kind}/${i + 1}-${n}.png` })
}
await br.close()
console.log(kind, W * S, H * S, rep.join(' '))
