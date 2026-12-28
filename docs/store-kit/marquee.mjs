// node marquee.mjs <raw dir> <out png>: the 1400x560 banner of the Chrome Web Store.
import fs from 'node:fs'
import { createRequire } from 'node:module'
const [raw, out] = process.argv.slice(2)
const { chromium } = createRequire(
    new URL('../../apps/caramel-extension/package.json', import.meta.url),
)('playwright')
const b64 = f =>
    `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`
const font = `data:font/ttf;base64,${fs.readFileSync(process.env.INTER_TTF).toString('base64')}`
const br = await chromium.launch({
    executablePath: process.env.CHR,
    args: ['--no-sandbox'],
})
const pg = await (
    await br.newContext({
        viewport: { width: 1400, height: 560 },
        deviceScaleFactor: 1,
    })
).newPage()
await pg.setContent(`<style>@font-face{font-family:H;src:url(${font});font-weight:100 900}*{box-sizing:border-box;margin:0}body{width:1400px;height:560px;overflow:hidden;position:relative;font-family:H;background:#ea6925;color:#fff}
h1{font-weight:800;letter-spacing:-.035em;line-height:1.03;font-size:80px;text-wrap:balance}p{font-weight:600;font-size:31px;margin-top:24px}
.win{position:absolute;left:660px;top:46px;width:820px;height:620px;border-radius:16px;overflow:hidden;background:#fff;box-shadow:0 26px 60px rgba(40,18,4,.30)}.win img{position:absolute;max-width:none;width:1280px;left:-228px;top:-128px}
</style><div style="position:absolute;left:84px;top:146px;width:520px"><h1>Coupon codes, tried for you</h1><p>Free and open source</p></div><div class="win"><img src="${b64(`${raw}/desk-result.png`)}"></div>`)
await pg.evaluate(() => document.fonts.ready)
await pg.waitForTimeout(400)
await pg.screenshot({ path: out })
await br.close()
