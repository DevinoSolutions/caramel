// The content of /coupon-code-not-working: what the message under a shop's
// coupon box means and what to change.
//
// WHY THE MESSAGES: articles on this subject list general reasons. A shopper
// holds one sentence from one checkout. That sentence is written by the shop
// software, so it can be looked up word for word.
//
// WHERE EACH MESSAGE COMES FROM (rule for every edit): the text is copied from
// the shop software's own source code or help pages, linked in REFUSAL_SOURCES,
// and `meaning` says only what that code checks. Read on 25 December 2026:
// - WooCommerce trunk: includes/class-wc-coupon.php (texts),
//   includes/class-wc-discounts.php (the rule behind each text) and
//   includes/class-wc-cart.php (a code that must stay alone).
// - PrestaShop develop: classes/CartRule.php, checkValidity(), and
//   controllers/front/CartController.php (an unknown code).
// - Magento 2.4-develop: Checkout/Controller/Cart/CouponPost.php (the cart page)
//   and Quote/Model/CouponManagement.php (the checkout). One sentence for every
//   refusal: the code must exist AND still be on the cart after the
//   totals were counted, or the same "is not valid" appears.
// - Shopify: its help pages "Discounts FAQ" and "Combining discounts".
// CODE and $50 stand for the shopper's own code and the shop's own amount. In
// WooCommerce's "has already been applied", CODE is the code that was there first.
// Shops can reword or translate these texts, which the page says.

export const CODE_REFUSED_PATH = '/coupon-code-not-working'

/** The day the sources below were last read. */
export const CODE_REFUSED_CHECKED_ON = new Date('2026-12-25T00:00:00Z')

export const REFUSAL_SOURCES = {
    shopify: {
        system: 'Shopify',
        title: 'Discounts FAQ',
        url: 'https://help.shopify.com/en/manual/discounts/discounts-faq',
    },
    shopifyCombining: {
        system: 'Shopify',
        title: 'Combining discounts',
        url: 'https://help.shopify.com/en/manual/discounts/discount-combinations',
    },
    wooTexts: {
        system: 'WooCommerce',
        title: 'Coupon messages in the source code',
        url: 'https://github.com/woocommerce/woocommerce/blob/trunk/plugins/woocommerce/includes/class-wc-coupon.php',
    },
    wooRules: {
        system: 'WooCommerce',
        title: 'Coupon rules in the source code',
        url: 'https://github.com/woocommerce/woocommerce/blob/trunk/plugins/woocommerce/includes/class-wc-discounts.php',
    },
    prestashop: {
        system: 'PrestaShop',
        title: 'Voucher rules in the source code',
        url: 'https://github.com/PrestaShop/PrestaShop/blob/develop/classes/CartRule.php',
    },
    prestashopCart: {
        system: 'PrestaShop',
        title: 'Voucher form of the cart in the source code',
        url: 'https://github.com/PrestaShop/PrestaShop/blob/develop/controllers/front/CartController.php',
    },
    magento: {
        system: 'Magento',
        title: 'Coupon form of the cart in the source code',
        url: 'https://github.com/magento/magento2/blob/2.4-develop/app/code/Magento/Checkout/Controller/Cart/CouponPost.php',
    },
    magentoCheckout: {
        system: 'Magento',
        title: 'Coupon check at checkout in the source code',
        url: 'https://github.com/magento/magento2/blob/2.4-develop/app/code/Magento/Quote/Model/CouponManagement.php',
    },
} as const

export type RefusalSourceId = keyof typeof REFUSAL_SOURCES

export type RefusalReason = {
    /** The section's anchor, so an answer elsewhere can link to it. */
    id: string
    heading: string
    messages: ReadonlyArray<{ text: string; source: RefusalSourceId }>
    meaning: string
    todo: string
}

export const REFUSAL_REASONS: ReadonlyArray<RefusalReason> = [
    {
        id: 'minimum',
        heading: 'Your cart is below the minimum',
        messages: [
            {
                text: 'The minimum spend for coupon "CODE" is $50.',
                source: 'wooRules',
            },
            {
                text: 'The minimum amount to benefit from this promo code is $50.',
                source: 'prestashop',
            },
        ],
        meaning:
            'The code exists, but it only works from that amount. The shop compares the amount with the items in the cart. Shipping usually does not count.',
        todo: 'Compare the amount with your subtotal, not with the total at the bottom. If you are just below it, add something you need anyway. Check that the code works before you pay: it may still not cover your items.',
    },
    {
        id: 'maximum',
        heading: 'Your cart is above the maximum',
        messages: [
            {
                text: 'The maximum spend for coupon "CODE" is $200.',
                source: 'wooRules',
            },
        ],
        meaning: 'The shop limits the code to smaller orders.',
        todo: 'Take something out, or place two orders if the shipping cost still makes that worth it.',
    },
    {
        id: 'items',
        heading: 'The code does not cover what is in your cart',
        messages: [
            {
                text: "CODE discount code isn't valid for the items in your cart",
                source: 'shopify',
            },
            {
                text: 'Sorry, coupon "CODE" is not applicable to selected products.',
                source: 'wooRules',
            },
            {
                text: 'Sorry, coupon "CODE" is not applicable to the products: NAME.',
                source: 'wooRules',
            },
            {
                text: 'You cannot use this voucher with these products',
                source: 'prestashop',
            },
        ],
        meaning:
            'The code is for certain products, brands or categories. The same sentence can also mean that you need more items, or that everything in your cart is already reduced.',
        todo: 'If the message names a product, take it out and enter the code again. If not, read the small print of the offer: it often names the category. For a "buy two, get one" code, put all the items in the cart first.',
    },
    {
        id: 'sale-items',
        heading: 'Something in your cart is already reduced',
        messages: [
            {
                text: 'Sorry, coupon "CODE" is not valid for sale items.',
                source: 'wooRules',
            },
            {
                text: 'You cannot use this voucher on products on sale',
                source: 'prestashop',
            },
        ],
        meaning:
            'The code is only for full-price items. "Not valid for sale items" means that one reduced item is enough to block it. "On products on sale" means that everything in your cart is reduced.',
        todo: 'Take the reduced items out and enter the code again. If it works, check whether two orders are cheaper, with shipping. If everything is reduced, the code is not for this order.',
    },
    {
        id: 'does-not-exist',
        heading: 'The shop does not know the code',
        messages: [
            { text: 'Enter a valid discount code', source: 'shopify' },
            {
                text: 'Coupon "CODE" cannot be applied because it does not exist.',
                source: 'wooRules',
            },
            {
                text: 'This voucher does not exist.',
                source: 'prestashopCart',
            },
        ],
        meaning:
            'No active code with this name exists in this shop. On Shopify you see the same sentence for a code that has ended, is switched off or has not started yet.',
        todo: 'Copy and paste the code, without a space before or after. Check that you are in the right country version of the shop. Still refused? The offer has most likely ended.',
    },
    {
        id: 'dates',
        heading: 'The code is too old, or too early',
        messages: [
            { text: 'Coupon "CODE" has expired.', source: 'wooRules' },
            { text: 'This voucher has expired', source: 'prestashop' },
            { text: 'This voucher is not valid yet', source: 'prestashop' },
        ],
        meaning:
            "A code can have a first and a last day. The shop's clock decides, not yours.",
        todo: 'For "not valid yet", come back on the first day of the offer. For "expired", ask the shop\'s support if the end was only hours ago. They can say no, but they are the only ones who can say yes.',
    },
    {
        id: 'used-up',
        heading: 'The code is used up',
        messages: [
            {
                text: 'Usage limit for coupon "CODE" has been reached.',
                source: 'wooTexts',
            },
            {
                text: 'The CODE discount code has already been used',
                source: 'shopify',
            },
            {
                text: 'This voucher has already been used',
                source: 'prestashop',
            },
            {
                text: 'You cannot use this voucher anymore (usage limit reached)',
                source: 'prestashop',
            },
        ],
        meaning:
            'Shops can limit how often a code works, for everybody together or for each customer. An order you started and did not finish can hold the code too.',
        todo: 'Did a payment just fail? Try the code again a little later, because some shops free it by themselves. If your account shows an unpaid order, pay that one. Still refused? Ask the shop for a new code.',
    },
    {
        id: 'other-code',
        heading: 'Another discount is in the way',
        messages: [
            {
                text: "Discount couldn't be used with your existing discounts",
                source: 'shopifyCombining',
            },
            {
                text: "Some discount codes couldn't be used together. We applied the best combination",
                source: 'shopify',
            },
            {
                text: 'Sorry, coupon "CODE" has already been applied and cannot be used in conjunction with other coupons.',
                source: 'wooTexts',
            },
            {
                text: 'This voucher is not combinable with an other voucher already in your cart',
                source: 'prestashop',
            },
        ],
        meaning:
            'The new code does not work together with a discount already on your order. That can be a code you entered or one the shop added by itself. If the sentence says a code "has already been applied", it names the first code, not the new one.',
        todo: 'If the shop says it applied the best combination, you are done. Otherwise note your total, remove the first code, try the new one and keep the lower total.',
    },
    {
        id: 'who-and-where',
        heading: 'The code depends on who you are or where it goes',
        messages: [
            {
                text: 'Please enter a valid email at checkout to use coupon code "CODE".',
                source: 'wooTexts',
            },
            {
                text: 'You cannot use this voucher - Please log in first',
                source: 'prestashop',
            },
            { text: 'You cannot use this voucher', source: 'prestashop' },
            {
                text: 'You cannot use this voucher in your country of delivery',
                source: 'prestashop',
            },
            {
                text: 'You cannot use this voucher with this carrier',
                source: 'prestashop',
            },
        ],
        meaning:
            'Some codes belong to one customer, one group of customers, one email address, one country or one way of shipping.',
        todo: 'Use the email address the code was sent to: sign in with it, or type it at checkout. Fill in the delivery address and choose the shipping, then enter the code again.',
    },
    {
        id: 'no-reason',
        heading: 'It only says "not valid"',
        messages: [
            { text: 'The coupon code "CODE" is not valid.', source: 'magento' },
            {
                text: "The coupon code isn't valid. Verify the code and try again.",
                source: 'magentoCheckout',
            },
        ],
        meaning:
            'Some shops do not tell you why. A Magento shop shows the same sentence for a typing mistake, an old code and a cart that does not fit: the first one in the cart, the second one at checkout.',
        todo: 'Paste the code again. Check the end date of the offer. Compare your subtotal with the minimum. Take reduced items out and remove other codes. Still refused? Ask the shop.',
    },
]

export const CODE_REFUSED_BODY = {
    heading: 'Coupon code not working? What the message at checkout means',
    summary:
        'Look at the sentence the shop shows under the coupon box. It usually names the rule your order breaks: a minimum spend, a reduced item, another code, a date. Find your sentence below and see what to change.',
    sourceNote:
        '. The messages are copied from the source code or help pages of four systems many online shops run on: Shopify, WooCommerce, PrestaShop and Magento. A shop can reword or translate them, so look for the meaning, not for every word.',
    jumpHeading: 'What does yours say?',
    messagesLabel: 'The shop says',
    meaningLabel: 'What it means',
    todoLabel: 'What to do',
    installLead: 'Tired of trying codes by hand?',
    faqHeading: 'Questions people ask',
    onwardBefore: 'Looking for a code for one shop? See the ',
    directoryLink: 'store directory',
    onwardBetween: '. Have a code to share? See ',
    submitLink: 'how to submit a coupon code',
    onwardAfter: " to a store's page.",
    badgeBefore: ' To read what the labels on a code mean, see ',
    badgeLink: 'what Verified means on a coupon code',
    badgeAfter: '.',
} as const

export const CODE_REFUSED_FAQ: ReadonlyArray<{
    question: string
    answer: string
}> = [
    {
        question: 'Why does a code say invalid when it is real?',
        answer: 'Because some shops give the same answer to every refusal. The code can be real and still not fit: your cart is below the minimum, the offer is over, or the code is for other customers.',
    },
    {
        question: 'Does clearing cookies or using another browser help?',
        answer: 'Rarely. None of the messages on this page is about your browser: the shop refuses the code because of a rule on the code. Change the cart first. Another browser is worth a try only when the button does nothing and no message appears.',
    },
    {
        question: 'Can I use two coupon codes on one order?',
        answer: 'Only if the shop allows it for those codes. On Shopify, codes do not combine unless the shop switches it on, and then an order can take up to five product or order codes and one shipping code. In a WooCommerce shop a code can be set to stand alone.',
    },
    {
        question:
            'My payment failed and now the code says it was used. Is it lost?',
        answer: 'Usually not. An order that never finished can hold the code. Try it again later. If your account shows an unpaid order, pay that one. If the code stays blocked, ask the shop for a new one.',
    },
    {
        question: 'Does the minimum spend include shipping and tax?',
        answer: 'Shipping usually does not count. Tax depends on the shop. Go by the subtotal of the items, and if you are close to the amount, test the code before you pay.',
    },
    {
        question: 'What does Caramel do when a code is refused?',
        answer: "Caramel is a free browser extension. It tries up to eight codes for the shop at checkout and keeps one that lowers your total. If none works, it shows the shop's reason when there is one, and codes you can copy.",
    },
]
