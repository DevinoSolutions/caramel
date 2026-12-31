/**
 * Stores with an older check date (T-29179). Their pages say "it worked" about a
 * code only once every valid code there was tried after CHECK_DATES_SINCE
 * (couponsRepo.ts listStoreCoupons, `openChecks`). New tries open a page by
 * themselves; a store whose codes all have a newer date can leave the list.
 */
export const CHECK_DATES_SINCE = new Date('2026-12-30T19:27:00Z')

export const STORES_WITH_OLDER_CHECK_DATES: readonly string[] = [
    '360training.com',
    '4wheelonline.com',
    'alamy.com',
    'als.com',
    'athleta.gap.com',
    'aveda.com',
    'avira.com',
    'brilliantearth.com',
    'corel.com',
    'coreldraw.com',
    'cricut.com',
    'crowdcow.com',
    'dentalplans.com',
    'esteelauder.com',
    'evilcontrollers.com',
    'factor75.com',
    'fresh.com',
    'gfore.com',
    'giftexpress.com',
    'hellofresh.co.uk',
    'inkcartridges.com',
    'itead.cc',
    'jdwilliams.co.uk',
    'marshall.com',
    'nationalbusinessfurniture.com',
    'naturamarket.ca',
    'oldnavy.gap.com',
    'penhaligons.com',
    'perfume.com',
    'petcaresupplies.com',
    'rosettastone.com',
    'scentbox.com',
    'shoecarnival.com',
    'simpleswap.io',
    'snipesusa.com',
    'spirithalloween.com',
    'tennis-warehouse.com',
    'tradeinn.com',
    'trekkinn.com',
]
