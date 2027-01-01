/* Bundle-size budgets — measured over MINIFIED bytes (re-baselined 2026-08-10; realms bundled
 * from their entrypoints since 2026-10-26).
 *
 * `pnpm size` runs scripts/measure-size.mjs first, which minifies every shipped
 * script into .size-cache/ and is where the file lists live. These paths point
 * at that output, so what gets weighed here is roughly the CODE: comments and
 * formatting are gone before the ruler touches anything. Explaining a fix costs
 * nothing; adding logic costs bytes. That is the whole point of the change.
 *
 * It replaces a raw-source budget that priced prose, and it is worth one line
 * on why: that gate took seven documented raises in four days, several of them
 * buying room for sentences rather than behaviour, and it sent at least one
 * session shaving comments to fit a ceiling whose stated purpose was bounding
 * code that runs on every store page. It also spent a period permanently red,
 * which silently skipped the packaging step that ran after it. A budget nobody
 * can satisfy is not a budget.
 *
 * These are still a RATCHET, same shape as ty_baseline.json in the sibling
 * repo. Growth from here fails the build, so it has to be a decision rather
 * than a drift — and now a raise means real code arrived. Raising a number is
 * allowed; raising it silently is not. Date the reason beside it.
 *
 * The headroom over each measurement is deliberate but small (~10%): a budget
 * sitting a few bytes above the measurement turns the next honest edit into a
 * red build, and one sitting far above it stops being a gate at all.
 *
 * NOTE — the realm budgets (content scripts, background, porkbun alert) weigh
 * the bundle of each WXT entrypoint, so they track the shipped file: the
 * production build is minified too (checked 2026-10-26: content.js 94.48 kB
 * against 91.9 kB measured, the rest is WXT's runtime wrapper). Splitting a
 * module therefore costs nothing here, as it costs nothing in the store build.
 *
 * JS rather than JSON purely so this paragraph can sit next to the numbers it
 * explains; size-limit rejects unknown keys in a JSON config.
 */
module.exports = [
    {
        name: 'content-scripts (injected bundle, minified)',
        path: '.size-cache/content-scripts.min.js',
        // 2026-08-10 — measured 70.68 kB minified, from 268.33 kB of source
        // (73.7% of the old budget was formatting and prose).
        // 2026-10-06, raised 76 -> 80 kB: checkout code sharing became opt-in
        // (owner rule 2026-10-06) — the consent card (UI-helpers.js
        // showCodeSharingPrompt) and the consent record module
        // (code-sharing-consent.js). Measured 76.66 kB: one new UI surface.
        // 2026-10-13, raised 80 -> 117 kB: coupon-box-discovery.js, the
        // promo-box finder for stores with no usable config (off behind a
        // server flag). 91.74 → 107.8 kB: the finder itself (nine-language
        // vocabularies, field/button/toggle scoring, the total-row reader) was
        // 91.74 kB at its first push; the rest is hardening against live
        // stores and review fixes (re-find after a re-draw, hidden label
        // cells, the coupon-line reader, the finder-run verdict gate, and the
        // lookbehind-free text readers Safari 16.0-16.3 needs). Same date, the
        // finder's server pick (own flag, couponBoxLlm): the asking and the
        // checking of the answer live here, 107.8 -> 111.27 kB; the outline
        // builder is NOT in this bundle, it ships as assets/coupon-box-outline.js
        // and has its own budget below. 4.9% headroom over 111.27 kB, so the
        // next capability trips the ratchet.
        // 2026-10-15, raised 117 -> 120 kB: install attribution
        // (install-attribution.js plus the /welcome first-touch capture in
        // coupon-runner.js) — the cookie reader pinned to the website's
        // schema, the install-id/record storage and the bounded retry.
        // Measured 111.27 -> 114.55 kB (+3.3 kB): one new capability, not prose.
        // 2026-10-16, raised 120 -> 122 kB: the finder's safety guards (it
        // never clicks a points, rewards, offers or settings control, judged
        // by the control's words, its neighbours and its section's name) and
        // the store lookup's registrable-domain check for hyphen hosts.
        // Measured 118.05 -> 120.89 kB; 121.47 kB once the finder also never
        // clicks a control that adds to the cart, buys, adds a gift extra,
        // updates the cart, subscribes or signs in (noCodeClick, the same
        // words the server-pick checks use).
        // 2026-10-17, raised 122 -> 122.5 kB: an apply button with no apply
        // word on it is taken only in the box's own panel, and never when its
        // attributes say remove, quantity, checkout, pay, buy, sign in or up,
        // subscribe or wishlist (wordlessApply). Measured 122.01 kB. The
        // finder is ~28.5 kB of this bundle on every page; loading it on
        // demand (coupon-box-finder.js) takes it out and brings this bundle
        // back down to about 93.7 kB.
        // 2026-10-17, raised 122.5 -> 123 kB: the finder never spends store
        // credit, a gift card or a balance, reads every page in bounded time,
        // and never clicks "Next", "Proceed" or an orders link on the
        // server's word (the server's never-click list, byte for byte).
        // Measured 122.58 kB.
        // 2026-10-17, raised 123 -> 125 kB: stacked on the per-tab pick
        // memory (a cart that reloads to show each answer keeps the server's
        // box, found again by name). Measured 124.35 kB.
        // 2026-10-17, lowered 125 -> 95.5 kB: the finder left this bundle. It
        // ships as assets/coupon-box-finder.js (its own budget below) and is
        // loaded only by a page that runs it; what stays is the flag read and
        // the loader (coupon-box-finder-loader.js). Measured 124.35 -> 94.22
        // kB (93.68 before the per-tab pick memory, 93.55 before the loader
        // learned to report a failed load and to refuse a module without the
        // hand-over), so the limit is measured + ~1.3 kB.
        // 2026-10-19, raised 95.5 -> 96.5 kB: the second look at a config-less
        // cart page (a bounded watch for a box or total the store draws after
        // load) joined this bundle with the finder on demand. Measured
        // 95.79 kB.
        // The server-pick branch, measured against the 120 kB bundle that still
        // held the finder:
        // 2026-10-16, raised 120 -> 122 kB: the server's pick mode
        // (rules_first / llm_first / llm_only, and the prompt asking the same
        // question per mode) and the remembered coupon box (read it first,
        // check it like any pick, carry it across a reload, hand its outcome
        // to the module that saves it). Measured 113.05 -> 116.66 kB at first
        // push, 121.36 kB after the review fixes (the learned-apply gate, the
        // leave-the-page rule on every path, the setting and section rules);
        // naming a box ships on demand (coupon-box-learned.js, below), not
        // here.
        // 2026-10-17, raised 122 -> 125 kB: a submit that leaves the store
        // (formaction/form target) is never the apply, a positional or
        // whole-form wordless apply is refused, and the remembered box is
        // asked of the background instead of read from page storage.
        // Measured 122.14 kB; 122.4 kB once the finder's pick memory moved to
        // the background too (the per-tab handoffs).
        // 2026-10-17, raised 125 -> 130 kB: this branch merged main through
        // #348, which brings in the notes above it dated 2026-10-15 (install
        // attribution, the porkbun capability marker) and the handoff store's
        // review fixes. Measured 128.46 kB.
        // 2026-10-19, raised 96.5 -> 97 kB: the server pick mode and the
        // remembered coupon box joined the on-demand finder. Their content
        // script share (the mode read, the learned-box handoff, the resumed
        // learn) stays in this bundle; the finder itself ships on demand.
        // Measured 96.05 kB.
        // PR #369, on its own branch against the 120 kB bundle that still
        // held the finder:
        // 2026-10-17 (review of PR #369), raised 120 -> 122 kB: every control
        // in the injected UI acts only on the shopper's own (trusted) input,
        // a cancel leaves a stop mark the next page reads before it claims a
        // hop, and a note of which handoffs may exist lets a page with nothing
        // pending skip asking the background. Measured 118.2 -> 119.84 kB.
        // 2026-10-19, raised 97 -> 98 kB: the trusted-input guard, the stop
        // mark and the handoff note above joined the bundle with the server
        // pick mode and the on-demand finder. Measured 97.85 kB.
        // 2026-10-22, raised 98 -> 101 kB: main's #401 (removing our coupon
        // never clicks a product line's remove) took it to 98.74 kB, then the
        // apply flow on a box the finder found: it waits for an Apply the
        // store enables a tick after typing, holds a moved total before
        // calling it a saving, and refuses a drop beside the store's fresh
        // refusal of the code. Measured 99.77 kB.
        // 2026-10-25 (T-8655/T-8656), raised 101 -> 102 kB: the cart gate
        // knows localised cart and checkout slugs (/warenkorb, /panier,
        // /carrito, /koszyk...), and the price reader reads Swiss apostrophe
        // grouping and a label glued to a currency code. Measured 101.13 kB.
        // 2026-10-26 (T-8654 round 3), raised 102 -> 102.4 kB: the price
        // reader reads Indian lakh grouping (₹1,23,456 was read as 1.23) and
        // the 円 Rs. Fr. R S$ د.إ ر.س marks, and a saving is banked under its
        // ISO code (zł, Kč, kr, 円... were banked as USD). Measured 102.02 kB.
        // 2026-10-26 (T-8654 round 4), raised 102.4 -> 104.2 kB: a code typed
        // into a "Discount code or gift card" box (Shopify, in its checkout
        // languages) is watched under the combined-box rule instead of being
        // dropped as a gift-card field; that rule reads only the rows drawn
        // for this attempt, each with the line around it, and knows the
        // gift-card and discount words of ~30 checkout languages (most of the
        // growth is those non-Latin words). Measured 104.02 kB.
        // 2026-10-26 (T-8654), raised 104.2 -> 104.5 kB: #539 (the store's
        // refusal quoted in whole words, on its own line) landed beside it;
        // each fit alone, together they measure 104.37 kB.
        // 2026-10-26 (T-5446), lowered 104.5 -> 95 kB: no code changed, the
        // ruler did. This is now the bundle of entrypoints/content.ts, the
        // closure the build ships (scripts/measure-size.mjs), instead of each
        // listed file minified alone. Per-file minifying kept every exported
        // name full length and every import line, so splitting a module cost
        // bytes the shipped bundle never pays, and modules the realm imports
        // but the list missed (code-sharing-consent.js, code-share-funnel.js)
        // were never weighed. 104.43 kB per file is 91.9 kB bundled; the
        // production build's content.js is 94.48 kB, the difference being
        // WXT's own runtime wrapper. The limit is measured + ~3.1 kB.
        // 2026-10-28 (T-9569), raised 95 -> 96 kB: #592 (a store's "NOT
        // APPLIED" row is its answer) and #595 (the cart's "remove this
        // coupon?" dialog is confirmed after its fade-in, so a refused code
        // really comes off) used up the headroom. Measured 95.56 kB.
        // 2026-10-30 (T-10533), raised 96 -> 96.5 kB: a finder-picked box
        // keeps waiting after its total re-draws with the same number, so a
        // Shopify discount that lands 2-4 s later is read as a saving.
        // Measured 96.05 kB.
        // 2026-10-30 (T-10681), raised 96.5 -> 97 kB: the supported-store
        // cache is written packed (each selector once) so Safari's
        // storage.local quota accepts it, and a refused write is reported.
        // Measured 96.74 kB.
        // 2026-10-30 (T-10668), raised 97 -> 97.5 kB: a finder flag question
        // the background leaves unanswered is asked once more, then answered
        // from the last flag the server gave (under 30 minutes old,
        // finder-flag-memory.js), instead of turning the finder off for the
        // page. Measured 97.34 kB.
        // 2026-10-30 (T-10544), raised 97.5 -> 99.5 kB: a code refused
        // for the discount already on the order credits the earlier code that
        // landed late, read off the order's applied-code tags, with the
        // refusal matched in six languages. Measured 99.45 kB.
        // 2026-10-30 (T-10544), raised 99.5 -> 99.8 kB: those tags are also
        // read on Shopify's current checkout (a tag group whose button removes
        // a discount code), which has no #reduction-tags. Measured 99.61 kB.
        // 2026-10-30, raised 99.8 -> 101 kB: a cart with no promo box says
        // the codes go in at checkout and the finder asks once more there,
        // and on the discount-link path a total that falls because the cart
        // emptied is not credited as a saving. Measured 100.7 kB.
        // 2026-10-31 (T-11366), raised 101 -> 102.5 kB: a credited code is
        // held until the store settles, and its total and named code are read
        // again before the card, the "worked" report or the box save (the DOM
        // loop, the late-code credit, the discount-link path and the page a
        // submit reloads to). Measured 102.35 kB.
        // 2026-10-31 (T-11368), raised 102.5 -> 104 kB: a refusal a found or
        // saved box's store gave an earlier code and draws again after this
        // submit (node replaced, text set again, shown after hidden; watched
        // by a MutationObserver) is its answer to this code, so a refusal
        // that stays on the page no longer costs each later code the full
        // 10 s wait. Measured 103.9 kB.
        // 2026-10-31 (T-11368), raised 104 -> 104.2 kB: no watch until the
        // page has refused a code, and a refusal brought back by a re-drawn
        // promo box gives the total the re-draw wait (kipling-usa.com).
        // Measured 104.04 kB.
        // 2026-10-31 (T-11368), raised 104.2 -> 104.5 kB: the page-wide part
        // of that watch sees nodes and text only; style and class are watched
        // on the nodes saying an earlier refusal (a successful kipling-usa.com
        // code was 1-3.5 s slower with them watched page-wide). Measured
        // 104.49 kB.
        // 2026-11-02 (T-11601), raised 104.5 -> 107.5 kB: a run that
        // found nothing looks at the order once more before saying so, and
        // credits a code that landed after it was judged; the order's
        // applied code is read on any checkout (a row with its own remove
        // control, or a discount row with a negative amount), not only
        // Shopify's tags. Measured 107.37 kB.
        // 2026-11-02 (T-12408), raised 107.5 -> 107.8 kB: when the
        // discount-link path read the cart total after every code it tried
        // and none fell, the no-win card says so ("We tried N codes on your
        // cart and none lowered your total") instead of blaming auto-apply.
        // Measured 107.70 kB.
        // 2026-11-02 (T-12600), raised 107.8 -> 108.5 kB: every store request
        // on the discount-link path now has a deadline, so a store that never
        // answers ends that request instead of the whole run, and a drop is
        // credited to the code the cart shows as live. Measured 108.47 kB.
        // 2026-11-02 (T-12490), raised 108.5 -> 108.9 kB: a config's
        // priceContainer list is read in list order (the store's own total
        // first), not page order, which read store.franklinplanner.com's
        // Subtotal above its grand total; a part whose match shows no amount
        // gives way to the next. Measured 108.89 kB (+0.43 kB).
        // 2026-11-03 (1.4.33 neweracap hang), raised 108.9 -> 109.6 kB: the
        // discount-link run always ends with a card. The settle window ends
        // by the clock as well as by turns, a strike it cannot confirm cannot
        // hold it open, each try and the winner's re-apply have a hard cap,
        // and every /discount/ page body is stopped before the next code.
        // Measured 109.57 kB (+0.68 kB).
        // 2026-11-03 (T-13010), raised 109.6 -> 109.8 kB: a code the served
        // list holds twice is tried once, and "Coupon does not apply"
        // (BigCommerce) reads as the store refusing the code, so the run no
        // longer stops after two tries on store.franklinplanner.com.
        // Measured 109.71 kB (+0.14 kB).
        // 2026-11-03 (T-11238), raised 109.8 -> 110.0 kB: the codes of one
        // store are fetched once at a time, shared by the prompt check and the
        // run, and a failed fetch is never cached, so a slow failure can no
        // longer leave a store with codes showing "No codes for this store".
        // Measured 109.96 kB (+0.25 kB).
        // 2026-11-03 (T-13322), raised 110.0 -> 112.1 kB: a discount-link
        // run the store's own page reloads under carries on, on the next page,
        // from the code it was on (the run keeps its state with the
        // background before each try; the next page takes it, checks it and
        // resumes once). neweracap.com's Revy Bundles app reloads the cart
        // page on any /cart/ change and cost the shopper the card in 1 of 3
        // Firefox runs. Measured 112.08 kB (+2.08 kB).
        // 2026-11-03 (T-13791), raised 112.1 -> 112.2 kB: a run with no win
        // reports every code the store refused in its own words, each with
        // its own reason, not only the last one (funko.com: 8 refused, 1
        // reported, so the other 7 kept leading the list). Measured 112.12 kB
        // (+0.02 kB).
        // 2026-11-04 (T-13100), raised 112.2 -> 112.5 kB: a refusal read
        // beside a configured box ends the wait, and the waiters stop reading
        // the page once one has answered (store.franklinplanner.com: each
        // refused code 10-12 s -> a few s; a working code the store answers
        // with a gift-card refusal first still gets 4 s for its total).
        // Measured 112.39 kB locally, 112.44 kB in CI (+0.26 kB).
        // 2026-11-04 (T-13810), raised 112.5 -> 112.7 kB: ranking by value
        // keeps the app's refused and sunk groups as run boundaries, so a code
        // the stores refused is not lifted back over its tier peers. Measured
        // 112.52 kB locally (+0.13 kB).
        // 2026-11-05 (T-11267), raised 112.7 -> 116 kB: a store alert that
        // opened during a code attempt and answers it is read, closed through
        // its own control or Escape, and its refusal kept as that code's
        // answer, while any dialog already open is left alone. The overlay
        // helpers moved here from the finder (about 1.4 kB of this, see the
        // finder's budget below); the rest is the new apply step. Measured
        // 115.83 kB (+3.31 kB).
        // 2026-11-05 (T-11235), raised 116 -> 116.4 kB: a "no promo box on
        // this page" card notes its page, and a later URL takes it down so the
        // next checkout step is offered a run (Full Source's #shipping step
        // went unoffered behind the info step's card). Measured 116.10 kB.
        // 2026-11-06 (T-8654), raised 116.4 -> 116.7 kB: a page a submit
        // reloads to waits for a total the store draws after load (Magento,
        // 4inkjets.com), and a config run whose total read before the submit
        // but not after stops instead of chaining over a possible win.
        // Measured 116.45 kB.
        // 2026-11-12 (T-17452), raised 116.7 -> 116.9 kB: the consent card
        // says the choice syncs across the browser profile, and the sentence
        // is one shared constant the popup reads too (code-sharing-consent.js).
        // Measured 116.76 kB (+0.31 kB).
        // 2026-12-05, raised 116.9 -> 117.5 kB: at most two codes shoppers
        // keep reporting as failing are tried per run (never a proven one),
        // and Amazon's seller codes are shown to copy instead of tried, with
        // the card that says why (coupon-fetch.js caramelCapKeepsFailing /
        // caramelIsCodesOnlyStore). Measured 117.32 kB (+0.56 kB).
        // 2026-12-05, raised 117.5 -> 118 kB: a Shop Pay checkout on shop.app
        // is keyed on the merchant its header names, not on shop.app, so its
        // shoppers get that store's codes (dom-utils.js caramelStoreHost).
        // Measured 117.76 kB (+0.44 kB).
        // 2026-12-05, raised 118 -> 118.6 kB: Stripe-hosted checkouts
        // (buy./checkout.stripe.com) are keyed on the store the shopper came
        // from (dom-utils.js caramelStripeMerchantHost, with its list of
        // referrers that are not stores). Measured 118.46 kB (+0.70 kB).
        // 2026-12-06, raised 118.6 -> 118.9 kB: when a store's list holds a
        // proven code, at most two unproven codes are tried behind it; the
        // rest stay in the copy list (coupon-fetch.js
        // caramelCapUnprovenBehindProof). Measured 118.74 kB (+0.15 kB).
        // 2026-12-14, raised 118.9 -> 119.4 kB: the generated coupon
        // constants carry the 6 inconclusive pipeline statuses (running,
        // unknown, failed, auth_required, session_required,
        // minimum_order_not_met) in STATUSES, VISIBLE_STATUSES and
        // STATUS_META, so the popup badges them "Unverified" like pending
        // (caramel#817). Data, not code. Measured 119.19 kB (+0.45 kB).
        // 2026-12-24, raised 119.4 -> 119.9 kB: the sign-in relay's listener
        // takes the token message only from this window, this page's own
        // origin and the shape the site posts (coupon-runner.js
        // caramelSessionFromRelay). Measured 119.57 kB (+0.30 kB).
        // 2026-12-25, raised 119.9 -> 120.3 kB: the memory of tried codes
        // belongs to one cart, so a changed cart gets every code tried again
        // (coupon-apply.js caramelForgetTriedOnNewCart). Its first version
        // measured 119.94 kB; clearing dead codes first came on top.
        // 2026-12-26, raised 120.3 -> 121.3 kB: our boxes go into a cart drawer
        // that is an open modal <dialog>, or the shopper could not see or press
        // them (top-layer.js). Measured 121.09 kB (+0.79 kB).
        // 2026-12-27, raised 121.3 -> 127.2 kB: a cart that arrives with the
        // shopper's own code never ends up dearer, also in a store that reloads
        // after each code (coupon-own-discount.js). Measured 126.98 kB
        // (+5.93 kB). Same date, 127.2 -> 135 kB: three reviews of it found
        // carts it judged wrongly (amounts that say what came off, codes
        // that look like amounts, banners, codes the applied selector
        // misses, runs cut off between two codes, totals known only by
        // their label). Measured 134.63 kB (+7.65 kB). Same date, 135 ->
        // 136 kB: a fourth review, more names for the total that is paid.
        // Measured 135.54 kB (+0.91 kB).
        limit: '136 KB',
        brotli: false,
    },
    {
        name: 'popup-core.js (minified)',
        path: '.size-cache/popup.min.js',
        // 2026-08-10 — measured 28.29 kB minified, from 63.39 kB of source.
        // 2026-08-13 (P2), lowered 33 -> 6.5 kB: popup.js became
        // popup-core.js and every render moved to the React popup (its own
        // budget below) — what remains is the pinned logic, measured 5.67 kB.
        // A ratchet locks wins in, not just losses out.
        // 2026-08-14, raised 6.5 -> 9.6 kB: the Safari OAuth poll client came
        // back (tab + nonce flow, the poll loop, the pending-nonce resume —
        // Safari has no launchWebAuthFlow, so this is the only in-popup
        // sign-in it has). Real behaviour, measured 8.71 kB. This is the raise
        // the header sanctions: a whole flow arrived, not prose.
        // 2026-08-19, raised 9.6 -> 11 kB: permission-state.js joined this
        // group (it is popup-realm logic — see the GROUPS note in
        // measure-size.mjs). It is the missing-host-permission machinery: the
        // promise/callback bridge over the two permissions APIs, the
        // every-website match pattern per runtime, the reachability probe that
        // tells "the browser refused us" apart from "you are offline", and the
        // gesture-safe request. Measured 10.04 kB.
        // 2026-10-15: the sign-in sends the install's attribution (the exchange
        // body fields, the Safari authorize query and the unreadable-storage
        // report). Measured 10.81 kB, still under the unchanged 11 kB budget.
        limit: '11 KB',
        brotli: false,
    },
    {
        name: 'popup React views (ours, minified)',
        path: '.size-cache/popup-react.min.js',
        // 2026-08-13 (P2) — measured 27.04 kB minified: the App shell, the six
        // views (coupons w/ paging + star + guest gate, sign-in, settings,
        // profile, unsupported, load-error), toast, banner, and caramel-ui's
        // sources. Vendor react/react-dom are deliberately NOT weighed — see
        // measure-size.mjs — so growth here is always OUR code growing.
        // 2026-08-19, raised 30 -> 33.5 kB: a seventh view (PermissionView,
        // the browser-refused-us state that used to render as a connection
        // error) plus the AllSitesBanner component for the narrow-grant
        // install. Measured 30.39 kB — two real surfaces, not prose.
        // 2026-10-11, raised 33.5 -> 41 kB (issue #288): the popup's "Did it
        // work?" vote prompt, per-shopper hide, and the two collapsed
        // sections (reported-not-working, hidden) — three new components plus
        // the storage module behind them (couponVote.ts). Measured 31.33 ->
        // 37.97 kB (+6.64 kB): one new feature surface, not prose.
        // 2026-10-17, raised 41 -> 42 kB: Safari's own menu route for the
        // every-website grant became a shared component (SafariAllSitesSteps)
        // that the banner now shows too, because Safari's permissions.request()
        // resolves without granting and left the banner's Enable button dead.
        // Main already sat ~0.1 kB under 41 kB; this measured 41.04 kB.
        // 2026-12-25, raised 42 -> 42.5 kB: the popup says when the server ended
        // the session and offers the sign-in (SessionEndedCard, T-27403).
        // Measured 42.3 kB.
        limit: '42.5 KB',
        brotli: false,
    },
    {
        name: 'background (sw bundle, minified)',
        path: '.size-cache/background.min.js',
        // 2026-08-10 — measured 7.04 kB minified, from 21.96 kB of source.
        // 2026-08-10, raised 7.5 -> 7.8 kB: the fetchCoupons branch forwards a
        // page number and passes the route's page/total/hasMore envelope back
        // to the popup (measured 7.3 kB). Raised rather than left at 2.7%
        // headroom, which is close enough to the ceiling to red the next
        // honest edit — see the headroom note above.
        // 2026-10-02, raised 7.8 -> 9.2 kB: the submitShopperCode handler for
        // shopper code capture — the sign-in + server-flag gate, the 6h
        // features cache (storage.session, memory fallback) and the mapping of
        // the submit route's answers onto skipped-vs-error. Measured 8.4 kB
        // (was 6.41 kB): one new message route, not prose.
        // 2026-10-06, raised 9.2 -> 10 kB: submitShopperCode also reads the
        // checkoutCodeSharingConsent record (code-sharing-consent.js) and
        // answers no-consent, so nothing is sent before an explicit yes.
        // Measured 9.29 kB.
        // 2026-10-09, raised 10 -> 10.7 kB: the features cache now carries the
        // couponBoxDiscovery flag too, answered to the content script on its
        // own message route. Measured 9.85 kB (re-measured 2026-10-13; first
        // recorded as 9.67); raised rather than left at 1.5%
        // headroom (see the 2026-08-10 note above).
        // 2026-10-13, raised 10.7 -> 11.3 kB: the coupon-box pick request (its
        // flag, its message route, and one deadline over the flag read, the
        // token read and the request). Measured 10.52 kB.
        // 2026-10-15, raised 11.3 -> 13.4 kB: the opt-in code-sharing funnel
        // diagnostics (1.4.14): reportCodeShareFunnel, the consent + telemetry
        // id module (usage-diagnostics-consent.js), the payload allowlist
        // (code-share-funnel.js) and the shared permissions wrapper
        // (permissions-api.js) for the Firefox data-collection grant. Measured
        // 12.24 kB.
        // 2026-10-15 (review of PR #353), tightened 13.4 -> 12.7 kB: the 2 kB of
        // slack the first raise left would have let the next unrelated growth
        // through unnoticed. Measured 12.38 kB after the review fixes (id minted
        // only on accept, the consent re-read, device-local consent), so the
        // limit is measured + ~0.3 kB.
        // 2026-10-17, raised 12.7 -> 13.6 kB: the per-tab handoffs
        // (tab-handoff.js and its message route), which hold the pending
        // submit, the discount-link win and the run where the store's page
        // cannot write them. Measured 13.24 kB.
        // 2026-10-17 (review of PR #369), raised 13.6 -> 13.9 kB: the handoff
        // route answers only the tab's top, live document, forgets a tab the
        // browser replaces, writes down a refused record, and gains the
        // compare-and-set replace that makes a cancel one step. Measured
        // 13.60 kB.
        // On this branch, before it merged main through #348:
        // 2026-10-16, raised 11.3 -> 12.7 kB: the pick mode beside the flag,
        // the couponBoxLearned flag, and behind it the learned-answer opt-in
        // and the learned coupon box report (install id read, the POST, what
        // the server recorded). Measured 10.68 -> 11.77 kB.
        // 2026-10-17, raised 12.7 -> 15 kB: the learned-box memory moved here
        // from the page (a page can write its own storage): the background
        // reads and writes it for the sender tab's own host through
        // coupon-box-learned.js (validation and the selector grammar), holds
        // the box a run used across a reload per tab, and serialises writes
        // across tabs. Measured 13.57 kB.
        // 2026-10-17, unchanged at 15 kB: the per-tab handoff store
        // (tab-handoff.js) joined, and the box a run holds across a reload
        // moved onto it in place of its own copy. Measured 13.97 kB.
        // 2026-10-17, raised 15 -> 16.6 kB: main through #348 brings the
        // code-sharing funnel diagnostics (dated 2026-10-15 above) and the
        // handoff store's review fixes. Measured 16.2 kB.
        // 2026-10-20 (PR #384), raised 12.7 -> 13.4 kB: the toolbar badge
        // counts only the tab in front (re-badging on tab switch), shares one
        // request per domain and backs off after a 429, so it no longer spends
        // the per-IP burst budget the shopper's coupon list needs. Measured
        // 13.09 kB, so the limit is measured + ~0.3 kB.
        // 2026-10-20, merging main into #348: both raises above land together
        // (the per-tab handoffs and the toolbar badge). Measured 14.19 kB, so
        // the limit is measured + ~0.3 kB.
        // 2026-10-20, merging main (through #348) again: the learned-box
        // memory and pick mode above plus the toolbar badge from #384.
        // Measured 16.91 kB, so the limit is measured + ~0.3 kB.
        // 2026-10-26 (T-5446), 17.2 -> 21.5 kB with no code changed: this is
        // now the bundle of entrypoints/background.ts. The old list held
        // background.js alone, so the modules it imports (tab-handoff.js,
        // code-share-funnel.js, usage-diagnostics-consent.js, the consent and
        // permissions modules) shipped in the worker without being weighed.
        // Measured 20.44 kB bundled (16.91 kB was background.js by itself);
        // the production build's background.js is 21.1 kB with WXT's
        // wrapper. The limit is measured + ~1.06 kB.
        // 2026-10-30 (T-10668), raised 21.5 -> 21.8 kB: one features read is
        // bounded (8s, session cache 3s), the fetched finder flag is
        // remembered in storage.local, and a failed or late read answers that
        // remembered flag (read alongside the features) instead of a hard
        // "off". Measured 21.54 kB.
        // 2026-11-06 (T-10427), raised 21.8 -> 25.6 kB: the server's own
        // redaction rules (codeShapedTokens.ts, cartItemScrub.ts and
        // outlineScrub.ts, imported from the app, never copied) run here on
        // the cart rows, the box-pick outline and a store's refusal before
        // they leave the browser. Measured 25.34 kB.
        // 2026-12-05, raised 25.6 -> 25.9 kB: on a Shop Pay checkout tab
        // (shop.app/checkout/...) the popup's store comes from the page, which
        // the worker asks (getActiveTabDomainRecord storeHost). Measured
        // 25.61 kB (+0.27 kB).
        // 2026-12-24, raised 25.9 -> 26.5 kB: the worker drops a message from
        // another extension, refuses the popup's account calls from a content
        // script, and checks a coupon id and a caller id before using them.
        // Measured 26.17 kB (+0.53 kB).
        // 2026-12-24, raised 26.5 -> 29.5 kB: the toolbar badge decides on the
        // device whether a tab is a supported store, so the worker now holds the
        // store list's reader (store-list.js: the cache format and the host rule
        // it shares with the page) and the list's own refresh. Measured 29.15 kB
        // with both changes (25.64 kB before them: +0.53 kB and +2.97 kB).
        limit: '29.5 KB',
        brotli: false,
    },
    {
        name: 'coupon-box-outline.js (loaded on demand, minified)',
        path: '.size-cache/coupon-box-outline.min.js',
        // 2026-10-13 — measured 8.30 kB minified. Not injected on every page:
        // the finder imports it only when it is about to ask the server for a
        // box. About half of it is the word allowlist every name is filtered
        // through, which is data the server's eval was measured with.
        limit: '9.2 KB',
        brotli: false,
    },
    {
        name: 'coupon-box-finder.js (loaded on demand, minified)',
        path: '.size-cache/coupon-box-finder.min.js',
        // 2026-10-17 — measured 29.74 kB, built exactly as it ships
        // (scripts/finder-bundle.mjs). Not injected on every page: the
        // content script imports it only when the finder flag is on and the
        // page has no box a config describes. The nine-language vocabularies
        // and the field, button, toggle and total-row readers are most of it
        // (28.06 kB before it learned never to click a control that is not a
        // code, 28.64 kB before an apply button with no apply word was
        // limited to the box's own panel, 29.18 kB before it refused store
        // credit, gift cards and balances and bounded what each rule reads,
        // 29.65 kB before it refused the server's whole never-click list).
        // The limit is measured + ~0.75 kB.
        // 2026-10-17, raised 30.5 -> 32 kB: the per-tab pick memory (a cart
        // that reloads to show each answer keeps the server's box, found again
        // by name) ships in the finder. Measured 30.98 kB.
        // 2026-10-19, raised 32 -> 37.5 kB: the server pick mode, the
        // remembered coupon box and the checks on a learned apply ship in the
        // finder now that it loads on demand. Measured 36.73 kB.
        // 2026-10-26 (T-8654 round 2), raised 37.5 -> 38.8 kB: the total and
        // subtotal rows in 17 more languages (Danish to Arabic), partial
        // totals refused ("Totale parziale"), and the won, yuan, rupiah,
        // hryvnia and koruna amounts. Measured 38.31 kB.
        // 2026-10-30 (T-10535), raised 38.8 -> 41.3 kB: a toggle click from
        // which no box is used is undone (the popup it opened closed by its
        // own close control, Escape, or the toggle again), and the server's
        // pick never clicks the toggle the rules already tried. Measured
        // 38.36 -> 40.59 kB.
        // 2026-10-31 (T-11710), raised 41.3 -> 42.3 kB: a bag total drawn
        // before sales tax is read as its subtotal, and a row's screen-reader
        // copy of its amount is not counted (ikea.com/us). Measured 41.69 kB.
        // 2026-11-05 (T-11267), lowered 42.3 -> 40.8 kB: the overlay helpers
        // moved to dom-utils.js, shared with the apply flow's close of a store
        // alert. Measured 41.69 -> 40.29 kB.
        // 2026-11-06 (T-14872), raised 40.8 -> 43 kB: a sales tax the store
        // first shows as a code lands is set aside, and the code is judged by
        // the deduction line or shipping drop it drew (johnstonmurphy.com).
        // Measured 40.29 -> 42.42 kB.
        // It is written only here: tests/finder-module-build.test.mjs reads
        // it.
        limit: '43 KB',
        brotli: false,
    },
    {
        name: 'porkbun-alert (porkbun.com checkout only, bundle, minified)',
        path: '.size-cache/porkbun-alert.min.js',
        // 2026-10-15 (T-2480) — own MAIN-world content script for porkbun.com's
        // native coupon-failure alert(). 2026-10-16: the page-world capability
        // marker (extension-capabilities.js, bundled into it) took it from 1.18
        // to 1.86 kB minified; the same module adds ~0.8 kB to the per-page
        // content-scripts group above (116.69 -> 117.49 kB, inside its limit).
        // 2026-10-26 (T-5446), unchanged at 2 kB: now the bundle of
        // entrypoints/porkbun-alert.content.ts, which keeps only the marker
        // the shim uses. Measured 1.56 kB.
        limit: '2 KB',
        brotli: false,
    },
    {
        name: 'coupon-box-selectors.js (loaded on demand, minified)',
        path: '.size-cache/coupon-box-selectors.min.js',
        // 2026-10-16 — measured 3.55 kB minified. Not injected on every page:
        // the finder imports it only on a store with no config, to name a box
        // it may remember (stable selectors) and to save and report what a
        // run on that box showed (the per-install memory, LRU 200 domains).
        // Same date, raised 3.8 -> 4.5 kB: the selector grammar every learned
        // selector is built in and read through (a served or stored selector
        // outside it is never queried), and the one-element lookup the finder
        // reads a learned box with. Measured 3.55 -> 4.19 kB.
        // 2026-10-17, raised 4.5 -> 4.8 kB: the server's two refusals,
        // mirrored so a box it would refuse is never remembered nor sent (no
        // personal-data shapes in any selector; no apply or toggle that names
        // checkout, ordering, paying or removing). Measured 4.43 kB.
        // 2026-10-17, raised 4.8 -> 5.1 kB: the server's final rules for
        // both (long numbers only in attribute values other than id, even
        // split by spaces, dashes or dots; risky words only in the clicked
        // element, as whole words or pairs). Measured 4.88 kB.
        // 2026-10-17, raised 5.1 -> 5.4 kB: `checkout` is not risky when the
        // clicked element also names a coupon word (the cart's own coupon
        // apply). Measured 5.11 kB.
        limit: '5.4 KB',
        brotli: false,
    },
]
