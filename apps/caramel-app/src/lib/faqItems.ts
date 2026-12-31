// The landing FAQ, as data. ONE array feeds three surfaces so they can never
// drift: the visible <details> accordion + its FAQPage JSON-LD
// (src/components/FaqSection.tsx, pinned by tests/unit/faq-section.test.tsx)
// and the answer-engine document at /llms-full.txt
// (src/app/llms-full.txt/route.ts). Moved out of FaqSection.tsx verbatim on
// 2026-09-12 so the route handler can import the strings without pulling a
// React component (and react-icons) into a text/plain endpoint.
//
// CLAIM INTEGRITY (verified 2026-07-28 — engines quote this copy verbatim):
// - affiliate answer: zero affiliate/referral/utm logic in apps/caramel-extension.
// - free answer: PricingSection ("Free Forever Plan", no paid tier).
// - data answer: extension network surface = background.js (fetchCoupons by
//   store domain, classifyCart page/cart signals, reportOutcome worked/failed)
//   + cart-signals.js payload (title/meta/up to 6 item names, no payment data);
//   sign-in token lives in browser extension storage (popup.js/coupon-runner.js).
//   Checkout sharing (owner-approved 2026-10-06, same facts as PrivacyPolicy.tsx):
//   code-capture.js sends only {site, code} a signed-in shopper typed, after the
//   store accepted it, and ONLY with the shopper's explicit consent: it is OFF
//   by default and turns on when they accept the in-extension prompt or switch
//   on the "Share codes I enter at checkout" setting (SettingsView.tsx), both of
//   which write the checkoutCodeSharingConsent record (extension 1.4.8). Say
//   "off by default", never that it is on unless you turn it off.
// - browsers: the four live store listings in src/lib/brandLinks.ts.
// - Safari answer: the App Store listing (SAFARI_APP_STORE_URL) fetched
//   2026-09-12 states iPhone "Requires iOS 16.4 or later", iPad, Mac
//   "Requires macOS 13.0 or later" (versions deliberately not quoted here).
// - SimplyCodes answer: simplycodes.com fetched 2026-09-12 (200) links no
//   source code / GitHub anywhere — the same absence test claim-inventory
//   applies to Honey, Capital One Shopping, Rakuten and Coupert. Nothing
//   else about SimplyCodes is asserted.
// - Same-as-Honey answer: exists because ~400 impressions/90 days land on
//   the home page from people searching for Honey itself (`honey coupons`
//   187 impr, `honey coupon finder` 48, `honey code finder` 38 — positions
//   9–11); it answers them truthfully instead of pretending to be Honey.
// - numbers: 107,827 visible codes (GET /api/coupons?limit=1 → total) /
//   4,314 stores with live codes (sitemap /coupons/<store> URLs) from PROD on
//   2026-09-11, rounded DOWN. Never round up, and never derive the catalog
//   size from /api/coupons/stats (a valid-only trust census that undercounts).
// - no-coupons answer (2026-12-15, the support desk's most repeated question
//   that month): both quoted headings are the popup's own strings in
//   apps/caramel-extension/entrypoints/popup/views/UnsupportedView.tsx (the
//   covered-but-dry body ends "We'll keep looking."; the supplier pipeline
//   keeps pushing catalog deltas to /api/ingest/catalog); "Request Support" is
//   the button on a /coupons/<store> page for a store Caramel does not cover
//   (SuggestionForm, `unknownStore` branch). Pinned by
//   tests/unit/faq-items-no-coupons-claims.test.ts.
export const faqItems: ReadonlyArray<{ question: string; answer: string }> = [
    {
        question: 'Does Caramel replace or hijack creator affiliate links?',
        answer: 'No. The Caramel coupon extension never replaces, overrides, or injects affiliate links — there is no affiliate code anywhere in the extension, and because it is open source you can verify that yourself. Creators keep 100% of their commissions when you shop with Caramel installed.',
    },
    {
        question: 'Is Caramel really free?',
        answer: 'Yes. Caramel is free forever — there is no premium tier, no hidden fees, and no credit card required. The project is open source and maintained by Devino Solutions together with community contributors.',
    },
    {
        question: 'What data does the Caramel extension collect?',
        answer: "The extension never sells your personal information and shares it only with the service providers named in our privacy policy, and it contains no ads and no third-party trackers. To do its job it talks to Caramel's own servers: as you browse, it asks whether Caramel has codes for the current site's domain so the toolbar badge can show a count; when you reach checkout on a supported store it fetches those codes, sends the page and cart context (page title and item names — never payment details) so the right category of codes is chosen, and reports whether a code worked (linked to your account only if you're signed in) so rankings stay accurate for everyone. If you're signed in and you agree to the extension's own prompt, or switch on the extension setting \"Share codes I enter at checkout\" (it is off by default), it also sends a code you typed yourself once the store accepts it, with the store and your account, and never your cart, order or payment details; shared codes appear to other shoppers without your name, and you can turn the setting off at any time. Your settings and optional sign-in are kept in your browser's extension storage. If you press Allow on the extension's \"Help improve Caramel?\" card, or switch on \"Send anonymous usage diagnostics\" in its settings (it is off by default), it also sends anonymous diagnostics when you're at checkout on a supported store: which store, whether the code-sharing offer appeared, and why a code wasn't shared, and never your codes, your cart, the other pages you visit, or anything that identifies you; you can switch that off at any time in Settings. Switching it off deletes this device's random diagnostics ID; anything already sent can't be linked back to you.",
    },
    {
        question: 'Is Caramel the same as Honey?',
        answer: "No. Caramel is an independent coupon extension, not affiliated with Honey or PayPal. Like Honey, it looks up coupon codes for the store you are checking out on and tries them for you; unlike Honey, its extension and web app are open source, it contains no affiliate code, and it leaves creators' affiliate links untouched.",
    },
    {
        question: 'How is Caramel different from Honey?',
        answer: "Creators allege in a lawsuit that Honey replaced their affiliate links with its own, and we found no published source code for it, so its behavior can't be independently audited. Caramel is the opposite by design: fully open source under the AGPL-3.0 license, it never touches affiliate links, and it is free with no premium tier.",
    },
    {
        question: 'How is Caramel different from SimplyCodes?',
        answer: "We found no published source code for SimplyCodes, so what its extension does with your data and with affiliate links can only be taken on trust. Caramel's extension and web app are published under the AGPL-3.0 license for anyone to audit, it contains no affiliate code at all, and it works without an account.",
    },
    {
        question: 'Which browsers does Caramel support?',
        answer: 'Caramel is available for Chrome on the Chrome Web Store, for Firefox on Firefox Add-ons, for Microsoft Edge on Edge Add-ons, and for Safari through the App Store.',
    },
    {
        question: 'Is there a Caramel coupon extension for Safari?',
        answer: 'Yes. Caramel ships as a Safari extension through the App Store for Mac (macOS) and for iPhone and iPad (iOS), and it is free there like every other version — the same open-source coupon extension as the Chrome, Firefox and Edge builds.',
    },
    {
        question: 'How many coupon codes does Caramel have?',
        answer: "Caramel's catalog holds over 100,000 coupon codes across more than 4,000 online stores, and it is refreshed continuously as new codes are found and dead ones are retired. At more than 3,000 of those stores the extension also tries the codes for you at checkout.",
    },
    {
        question: 'Do I need an account to use Caramel?',
        answer: 'No. You can install Caramel and let it apply coupons at checkout without creating an account. Signing in is optional.',
    },
    {
        question: 'Can I share a coupon code with Caramel?',
        answer: "Yes. Sign in, open the store's page on Caramel and use Add a code — it shows to other shoppers as Unverified until someone reports it worked. The extension can also share a code for you, but only if you agree: this is off by default, and it turns on only when you accept the extension's own prompt or switch on the extension setting \"Share codes I enter at checkout\". Once it is on, it sends a code you typed yourself once the store accepts it, and you can turn that off at any time in the extension's settings. Either way we store only the code, the store, and your account (to limit abuse), never your cart, order or payment details, and shared codes appear to other shoppers without your name.",
    },
    {
        question: "Can I stop Caramel's prompt on one store?",
        answer: 'Yes. Open Caramel while you are on that store, go to Settings and turn on "Pause on" next to the store\'s address. The checkout prompt then stays away on that store until you turn it off again. Every other store keeps working as before.',
    },
    {
        question: 'What if Caramel has no coupons for a store?',
        answer: 'The extension tells you which case it is. "No coupons for this site yet" means Caramel doesn\'t cover that store yet. If Caramel covers the store but has no code to show right now, it says that instead and keeps looking. To ask us to add a store, open the store\'s page on Caramel and use Request Support.',
    },
]
