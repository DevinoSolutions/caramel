# Store pictures of the extension

Five pictures, one idea each, made from the real extension running in a made-up shop. No store's logo, no real shop, no invented saving: the amounts are what the extension reads from the demo cart.

| #   | Headline                        | Screen                           |
| --- | ------------------------------- | -------------------------------- |
| 1   | Coupon codes, tried for you     | the result after a run           |
| 2   | One tap at checkout             | the prompt on the cart page      |
| 3   | It tries up to 8 codes          | a run in progress                |
| 4   | The discount lands in your cart | the cart with the code taken off |
| 5   | Or copy a code yourself         | the popup                        |

What is uploaded where:

- `chrome-edge/` 1280 × 800: Chrome Web Store and Edge Add-ons, by hand in the dashboards. `marquee-1400x560.png` is the wide banner of the Chrome Web Store.
- `firefox/` 2400 × 1500, captions in `captions.json`: Firefox Add-ons, with the workflow "Update – Firefox Add-ons pictures" (dry run first).
- App Store (Mac 2560 × 1600, iPhone 1290 × 2796, iPad 2048 × 2732): made with the same two scripts, not kept here.

## Make them again

Needed when the popup, the prompt or the result window looks different, or when a headline stops being true (for example the 8 codes, `MAX_ATTEMPTS` in `coupon-runner.js`).

```sh
# <ext> = the unpacked store file, so the pictures show what shoppers have
cd docs/store-kit
for form in desk phone pad; do node capture.mjs <ext> raw $form; done
for kind in web ff mac iphone ipad; do INTER_TTF=Inter.ttf node compose.mjs raw out $kind; done
INTER_TTF=Inter.ttf node marquee.mjs raw out/marquee.png
```

Stores refuse pictures with transparency: save them as 24-bit PNG before the upload (`ffmpeg -i in.png -pix_fmt rgb24 out.png`). `CHR` can name another Chromium.

The product photos in `photos/` are from Unsplash (Unsplash License).
