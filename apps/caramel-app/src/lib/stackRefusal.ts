// src/lib/stackRefusal.ts
//
// Is a store's failure reason a STACK refusal: the code was refused because a
// discount is already on the order ("X couldn't be used with your existing
// discounts", "Cannot be combined with other offers")? Such a reason describes
// the CART, not the code, so it must never count toward a code's failure quorum.
//
// A run can try several codes on a cart that already carries a discount the
// extension did not detect (an automatic offer, a code the shopper added), and
// every code then comes back with that sentence. Counting those as failures
// would sink codes that work on any other cart. The extension already withholds
// them when it SEES the discount (coupon-runner.js `preExistingDiscount`); this
// guard covers the runs where it does not, for every extension version in use.
//
// Ported from apps/caramel-extension/coupon-apply.js
// (CARAMEL_EXISTING_DISCOUNT_RE + _CARAMEL_REFUSES_CODE_RE). Conservative on
// purpose: a reason that ALSO calls the code invalid, expired or unknown still
// counts, so a dead code cannot hide behind a combinability caveat.
// TODO(2026-12-06): one shared module for both copies; the extension is not a
// package the app can import today. tests/unit/stack-refusal.test.ts pins the
// sentences both must agree on.

const DISCOUNT_WORDS = '(discount|offer|promo|coupon|voucher|deal|reduction)'
const CODE_WORDS = '(discount|offer|promo|coupon|voucher|code)'

const EXISTING_DISCOUNT_RE = new RegExp(
    String.raw`\b(existing|current|other) ${DISCOUNT_WORDS}|already (been )?applied(?! to (an?|another|a previous|a prior) order)|already (has|have|contains?) an? ${DISCOUNT_WORDS}|n.?t (be )?(combined|stacked|used (together )?with [^.!?]{0,30}${CODE_WORDS})|(not |non-?)(combin|stack)able|only one ${CODE_WORDS}|one ${CODE_WORDS}s? per order|nicht (mit (anderen|bestehenden|weiteren)|kombinierbar)|kombiniert werden|bereits (ein (rabatt|gutschein)|angewendet)|cumulab|ne peut (pas )?.tre (combin|cumul)|autres? (r.duction|remise|promotion|offre)|d.j. appliqu|no (se )?pueden? (combinar|acumular)|otr[oa]s? (descuento|cup|promoci|oferta)|ya (est. |se ha |ha sido )?aplicad|non (pu.|possono) essere (combinat|cumulat)|altri (sconti|codici|coupon|buoni)|gi. applicat|niet (te )?(combineren|stapelen)|niet (worden )?gecombineerd|andere (korting|actie|aanbieding)|\bal toegepast`,
    'i',
)

const REFUSES_CODE_RE =
    /\b(invalid|not valid|isn.t valid|is not an? valid|no longer valid|expired|not recogni[sz]ed|does not exist|doesn.t exist|not found|incorrect (code|coupon|promo|voucher)|unknown (code|coupon|promo|voucher)|ung[üu]ltig|abgelaufen|no es v[aá]lido|n.est pas valide|non valid[oa]|ongeldig)\b/i

/** True when `reason` refuses the code only because the order already has a discount. */
export function isStackRefusalReason(
    reason: string | null | undefined,
): boolean {
    const text = String(reason ?? '')
        .replace(/\s+/g, ' ')
        .trim()
    if (!text) return false
    return EXISTING_DISCOUNT_RE.test(text) && !REFUSES_CODE_RE.test(text)
}
