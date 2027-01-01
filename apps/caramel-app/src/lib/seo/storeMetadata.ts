// The /coupons/<store> page's <title>, meta description and display name.
//
// WHY THIS EXISTS. Search Console, 28 days to 2026-10-13: /coupons/coursera.org
// took 27.4k impressions at an average position of 4.6 and earned no clicks.
// /coupons/anthropologie.com (6.8k, position 4.8), groupon.com (6.3k, 3.2) and
// tradeinn.com (5.8k, 3.5) did the same: top-5 positions, zero clicks. The
// queries are "<brand> promo code" / "coupon code" / "discount code"
// ("coursera discount code" 711, "coursera promo code" 478, "coursera coupon"
// 439), and the old title answered them with a lowercase domain and a
// sentence: "coursera.org coupons & promo codes — 22 active codes | Caramel".
// The result next to it reads "Coursera Promo Code: ...". The snippet now
// leads with the brand, names the three words people search, and states what
// the page actually holds.
//
// CLAIM INTEGRITY (same rule as storeFaq.ts): every number comes from the
// catalog read the page already makes. The display name is the store's own
// domain label, title-cased (coursera.org -> "Coursera"), or a brand spelling
// from the short list below; nothing else about the store is said. The month
// is the month the store's list was last updated (its newest updated_at, the
// date the FAQ prints), and it appears only while that month is the current
// one: a title never dates a list to a month it was not updated in.
import { isCodesOnlyStore } from '@/lib/codesOnlyStores'
import type { StoreCouponFacts } from '@/lib/couponsRepo'
import { storeIntentPilotFor } from '@/lib/seo/storeIntentPilot'
import { parse } from 'tldts'

// Google cuts titles at about 600px (roughly 60 characters) and descriptions
// at about 155-160 characters. The builders pick the longest candidate that
// fits, so nothing is cut mid-word in the result.
const TITLE_MAX = 60
const DESCRIPTION_MAX = 155
const SITE_SUFFIX = ' | Caramel'
// A title calls the listed codes "Active" only while the store's list was
// updated within this window. The count itself is always the live count the
// page lists; "Active" is a freshness claim, and a list nobody has touched
// since August (coursera.org, 2026-10-16) cannot back it. Nor can a list on
// which no code is verified.
const ACTIVE_CLAIM_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

// Brand spellings a title-cased domain label gets wrong, for stores with
// Search Console impressions (or a home-page card). Keyed by the label in
// front of the public suffix, so eharmony.ca and eharmony.com share one entry.
//
// A spelling only re-cases, re-spaces or re-punctuates the label (an "&" may
// stand for "and"): it never renames the store, so getbioma.com stays
// "Getbioma" even though the site calls itself Bioma. The 2026-10-16 sweep
// covered the top 200 /coupons pages by Google impressions (28 days to
// 2026-10-13), each spelling read from the store's own home page
// (og:site_name or <title>); where the page refused the fetch, only spellings
// the brand uses everywhere were added. All-caps styling is kept only for
// initialisms (PSD, ESET, KEH) and names never written otherwise (HTVRONT,
// KEEN). The 2026-12-15 sweep added the stores whose Search Console queries
// (28 days to 2026-12-12) spell the brand apart from the mashed domain
// ("humble bundle promo code" for humblebundle.com, shown as "Humblebundle"),
// ranked by impressions; each spelling was read from the store's own site
// (og:site_name, <title> or home-page text; 1800flowers from the company's
// own corporate site, the store refusing every fetch). Stores whose own site
// could not be read were left out. The 2026-12-23 sweep did the same for the
// indexable store pages Google still shows (28 days to 2026-12-21): "westmore
// beauty coupon code" had 13 impressions on a page titled "Westmorebeauty".
// The welcome page's "Try it now" block shows only shops spelled here or listed
// in lib/shopsToTry.ts; BloomChic, NOBULL Project and Stride Rite came with it
// (each read on the store's own site, 2027-01-01).
// tests/unit/storeMetadata.test.ts pins every entry.
const BRAND_SPELLINGS: Readonly<Record<string, string>> = {
    '1800contacts': '1-800 Contacts',
    '1800flowers': '1-800-Flowers',
    '1800gotjunk': '1-800-GOT-JUNK',
    '1800petmeds': '1800PetMeds',
    '1upnutrition': '1 Up Nutrition',
    '23andme': '23andMe',
    '32degrees': '32 Degrees',
    '7amenfant': '7AM Enfant',
    '7forallmankind': '7 For All Mankind',
    abbottlyon: 'Abbott Lyon',
    abebooks: 'AbeBooks',
    acehardware: 'Ace Hardware',
    acmetools: 'Acme Tools',
    airdoctorpro: 'AirDoctor Pro',
    airportparkingreservations: 'Airport Parking Reservations',
    aldoshoes: 'ALDO Shoes',
    alexandani: 'Alex and Ani',
    americangirl: 'American Girl',
    americangolf: 'American Golf',
    amf: 'AMF',
    anovaculinary: 'Anova Culinary',
    applebees: "Applebee's",
    appliancesdirect: 'AppliancesDirect',
    ashleyfurniture: 'Ashley Furniture',
    aspinaloflondon: 'Aspinal of London',
    att: 'AT&T',
    autods: 'AutoDS',
    avantitravelinsurance: 'Avanti Travel Insurance',
    'awd-it': 'AWD-IT',
    backmarket: 'Back Market',
    bakedbymelissa: 'Baked by Melissa',
    bakemeawish: 'Bake Me A Wish',
    ballarddesigns: 'Ballard Designs',
    bambulab: 'Bambu Lab',
    bananarepublic: 'Banana Republic',
    barenecessities: 'Bare Necessities',
    barnesandnoble: 'Barnes & Noble',
    basspro: 'Bass Pro',
    baxterofcalifornia: 'Baxter of California',
    beautybay: 'Beauty Bay',
    bedbathandbeyond: 'Bed Bath & Beyond',
    bellamihair: 'Bellami Hair',
    bestbuy: 'Best Buy',
    betterhelp: 'BetterHelp',
    betterworld: 'Better World',
    bhphotovideo: 'B&H Photo Video',
    big5sportinggoods: 'Big 5 Sporting Goods',
    birchlane: 'Birch Lane',
    bjs: "BJ's",
    blenderseyewear: 'Blenders Eyewear',
    bloomchic: 'BloomChic',
    bodenusa: 'Boden USA',
    boscovs: "Boscov's",
    bostonproper: 'Boston Proper',
    brooksrunning: 'Brooks Running',
    bruntworkwear: 'Brunt Workwear',
    brusselsairlines: 'Brussels Airlines',
    buildabear: 'Build-A-Bear',
    bulksupplements: 'BulkSupplements',
    burtsbeesbaby: "Burt's Bees Baby",
    butcherbox: 'ButcherBox',
    canvasprints: 'Canvas Prints',
    carphonewarehouse: 'Carphone Warehouse',
    carvertical: 'carVertical',
    catfootwear: 'CAT Footwear',
    chalktalksports: 'ChalkTalk Sports',
    champssports: 'Champs Sports',
    charlestyrwhitt: 'Charles Tyrwhitt',
    charlotterusse: 'Charlotte Russe',
    chemistdirect: 'Chemist Direct',
    chicos: "Chico's",
    colibrirealestate: 'Colibri Real Estate',
    contactlensking: 'Contact Lens King',
    contactsdirect: 'ContactsDirect',
    coursehero: 'Course Hero',
    coxandcox: 'Cox & Cox',
    crewclothing: 'Crew Clothing',
    cricketwireless: 'Cricket Wireless',
    cultbeauty: 'Cult Beauty',
    currentcatalog: 'Current Catalog',
    customink: 'Custom Ink',
    customizedgirl: 'CustomizedGirl',
    cutsclothing: 'Cuts Clothing',
    cyberghostvpn: 'CyberGhost VPN',
    cyclegear: 'Cycle Gear',
    dare2b: 'Dare 2b',
    davidsbridal: "David's Bridal",
    davidstea: 'DAVIDsTEA',
    dealdash: 'DealDash',
    deepdiscount: 'Deep Discount',
    dennys: "Denny's",
    dhccare: 'DHC Care',
    dhgate: 'DHgate',
    dillards: "Dillard's",
    discountgolfstore: 'Discount Golf Store',
    discountmugs: 'DiscountMugs',
    disneystore: 'Disney Store',
    dollskill: 'Dolls Kill',
    dominos: "Domino's",
    easeus: 'EaseUS',
    eatnpark: "Eat'n Park",
    ebay: 'eBay',
    ediblearrangements: 'Edible Arrangements',
    eharmony: 'eHarmony',
    eileenfisher: 'Eileen Fisher',
    ejuiceconnect: 'E-Juice Connect',
    elementvape: 'Element Vape',
    elietahari: 'Elie Tahari',
    ernestjones: 'Ernest Jones',
    eset: 'ESET',
    expressvpn: 'ExpressVPN',
    fahertybrand: 'Faherty Brand',
    famousfootwear: 'Famous Footwear',
    fashionnova: 'Fashion Nova',
    fcpeuro: 'FCP Euro',
    fentybeauty: 'Fenty Beauty',
    fineartamerica: 'Fine Art America',
    finishline: 'Finish Line',
    fivebelow: 'Five Below',
    footlocker: 'Foot Locker',
    forever21: 'Forever 21',
    fossilfarms: 'Fossil Farms',
    fredericks: "Frederick's",
    frenchtoast: 'French Toast',
    fromyouflowers: 'FromYouFlowers',
    funkypigeon: 'Funky Pigeon',
    furniturevillage: 'Furniture Village',
    galacticsnowsports: 'Galactic Snow Sports',
    gant: 'GANT',
    gapfactory: 'Gap Factory',
    garageclothing: 'Garage Clothing',
    gardeningexpress: 'Gardening Express',
    gerberchildrenswear: 'Gerber Childrenswear',
    getthelabel: 'Get The Label',
    gifttree: 'GiftTree',
    glassesdirect: 'Glasses Direct',
    globalgolf: 'GlobalGolf',
    globalindustrial: 'Global Industrial',
    gnc: 'GNC',
    gocity: 'Go City',
    golfgeardirect: 'Golf Gear Direct',
    gotprint: 'GotPrint',
    gourmetgiftbaskets: 'Gourmet Gift Baskets',
    grahamandgreen: 'Graham and Green',
    grandinroad: 'Grandin Road',
    greatbigcanvas: 'Great Big Canvas',
    greatwolf: 'Great Wolf',
    gundrymd: 'Gundry MD',
    harmankardon: 'Harman Kardon',
    harveynichols: 'Harvey Nichols',
    hawaiianairlines: 'Hawaiian Airlines',
    hawesandcurtis: 'Hawes & Curtis',
    healthexpress: 'Health Express',
    hellobello: 'Hello Bello',
    hellomolly: 'Hello Molly',
    hempbombs: 'Hemp Bombs',
    hexclad: 'HexClad',
    hickoryfarms: 'Hickory Farms',
    homechef: 'Home Chef',
    homedepot: 'Home Depot',
    hooverdirect: 'Hoover Direct',
    hotdiamonds: 'Hot Diamonds',
    hotelchocolat: 'Hotel Chocolat',
    htvront: 'HTVRONT',
    hudabeauty: 'Huda Beauty',
    humblebundle: 'Humble Bundle',
    humehealth: 'Hume Health',
    igloocoolers: 'Igloo Coolers',
    invictastores: 'Invicta Stores',
    irobot: 'iRobot',
    itcosmetics: 'IT Cosmetics',
    jerseymikes: "Jersey Mike's",
    jimmyjohns: "Jimmy John's",
    joebrowns: 'Joe Browns',
    johnlewis: 'John Lewis',
    jossandmain: 'Joss & Main',
    kachava: "Ka'Chava",
    katespadeoutlet: 'Kate Spade Outlet',
    keenfootwear: 'KEEN Footwear',
    keh: 'KEH',
    kiehls: "Kiehl's",
    kindredbravely: 'Kindred Bravely',
    kindscience: 'Kind Science',
    kingsize: 'KingSize',
    kitchenaid: 'KitchenAid',
    kurtgeiger: 'Kurt Geiger',
    'laroche-posay': 'La Roche-Posay',
    legalzoom: 'LegalZoom',
    lifeisgood: 'Life is Good',
    linenchest: 'Linen Chest',
    livingproof: 'Living Proof',
    llbean: 'L.L.Bean',
    loopearplugs: 'Loop Earplugs',
    lovelyskin: 'LovelySkin',
    luvmehair: 'Luvme Hair',
    mackweldon: 'Mack Weldon',
    macys: "Macy's",
    mangooutlet: 'Mango Outlet',
    marks: "Mark's",
    mcafee: 'McAfee',
    mcgeeandco: 'McGee & Co.',
    melissaanddoug: 'Melissa & Doug',
    menswearhouse: "Men's Wearhouse",
    michaelkors: 'Michael Kors',
    midwayusa: 'MidwayUSA',
    misfitsmarket: 'Misfits Market',
    mms: "M&M'S",
    mountainwarehouse: 'Mountain Warehouse',
    musclenation: 'Muscle Nation',
    mypillow: 'MyPillow',
    neimanmarcus: 'Neiman Marcus',
    newyorkpass: 'New York Pass',
    nfl: 'NFL',
    nobullproject: 'NOBULL Project',
    oakfurnitureland: 'Oak Furnitureland',
    officedepot: 'Office Depot',
    onetravel: 'OneTravel',
    oralb: 'Oral-B',
    oreilly: "O'Reilly",
    orientaltrading: 'Oriental Trading',
    pandaexpress: 'Panda Express',
    panerabread: 'Panera Bread',
    parksleepfly: 'ParkSleepFly',
    peachyairportparking: 'Peachy Airport Parking',
    penhaligons: "Penhaligon's",
    perryellis: 'Perry Ellis',
    petdrugsonline: 'Pet Drugs Online',
    petsmart: 'PetSmart',
    pgatoursuperstore: 'PGA Tour Superstore',
    pharmacyonline: 'Pharmacy Online',
    photobookuk: 'Photobook UK',
    pier1: 'Pier 1',
    pinklily: 'Pink Lily',
    playbaseball: 'Play Baseball',
    prettylittlething: 'PrettyLittleThing',
    princesspolly: 'Princess Polly',
    prodirectsoccer: 'Pro:Direct Soccer',
    psd: 'PSD',
    publicdesire: 'Public Desire',
    pyramydair: 'Pyramyd Air',
    radissonhotels: 'Radisson Hotels',
    raymourflanigan: 'Raymour & Flanigan',
    revolutionbeauty: 'Revolution Beauty',
    royalcanin: 'Royal Canin',
    rugsusa: 'Rugs USA',
    ryzesuperfoods: 'Ryze Superfoods',
    saksfifthavenue: 'Saks Fifth Avenue',
    sarahraven: 'Sarah Raven',
    saxxunderwear: 'SAXX Underwear',
    scottsdalegolf: 'Scottsdale Golf',
    scrubsandbeyond: 'Scrubs & Beyond',
    searspartsdirect: 'Sears PartsDirect',
    shoecarnival: 'Shoe Carnival',
    shoestation: 'Shoe Station',
    sierralivingconcepts: 'Sierra Living Concepts',
    simplybe: 'Simply Be',
    skinnydiplondon: 'Skinnydip London',
    sleepnumber: 'Sleep Number',
    slipcovershop: 'Slipcover Shop',
    smokecartel: 'Smoke Cartel',
    softsurroundings: 'Soft Surroundings',
    sparkpaws: 'Spark Paws',
    spirithalloween: 'Spirit Halloween',
    spoonfulofcomfort: 'Spoonful of Comfort',
    sportsdirect: 'Sports Direct',
    sportsmansguide: "Sportsman's Guide",
    sportsshoes: 'SportsShoes',
    stanley1913: 'Stanley 1913',
    steelseries: 'SteelSeries',
    stickermule: 'Sticker Mule',
    stockx: 'StockX',
    striderite: 'Stride Rite',
    stuckonyou: 'Stuck On You',
    suitdirect: 'Suit Direct',
    swansonvitamins: 'Swanson Vitamins',
    swimsuitsforall: 'Swimsuits For All',
    tartecosmetics: 'Tarte Cosmetics',
    taxslayer: 'TaxSlayer',
    teacollection: 'Tea Collection',
    tedbaker: 'Ted Baker',
    thecbdistillery: 'The CBDistillery',
    thegamecollection: 'The Game Collection',
    theiconic: 'The Iconic',
    theluxurycloset: 'The Luxury Closet',
    thenorthface: 'The North Face',
    theordinary: 'The Ordinary',
    theoutnet: 'The Outnet',
    therealreal: 'The RealReal',
    theworks: 'The Works',
    thisworks: 'This Works',
    thriftbooks: 'ThriftBooks',
    thrivecausemetics: 'Thrive Causemetics',
    thrivemarket: 'Thrive Market',
    tourradar: 'TourRadar',
    toysrus: 'Toys"R"Us',
    tractorsupply: 'Tractor Supply',
    turtlebeach: 'Turtle Beach',
    upliftdesk: 'Uplift Desk',
    urbandecay: 'Urban Decay',
    veronicabeard: 'Veronica Beard',
    vicicollection: 'VICI Collection',
    victorianplumbing: 'Victorian Plumbing',
    victoriassecret: "Victoria's Secret",
    visiondirect: 'Vision Direct',
    vistaprint: 'VistaPrint',
    vividseats: 'Vivid Seats',
    viviennewestwood: 'Vivienne Westwood',
    webce: 'WebCE',
    weightwatchers: 'WeightWatchers',
    weirdfish: 'Weird Fish',
    westmarine: 'West Marine',
    westmorebeauty: 'Westmore Beauty',
    whitefoxboutique: 'White Fox Boutique',
    whitehouseblackmarket: 'White House Black Market',
    whitestuff: 'White Stuff',
    wolfandbadger: 'Wolf & Badger',
    womanwithin: 'Woman Within',
    worldmarket: 'World Market',
    xfinitymobile: 'Xfinity Mobile',
}

/** The labels above: stores whose name we spell the way they do. */
export const SPELLED_STORE_LABELS: readonly string[] =
    Object.keys(BRAND_SPELLINGS)

/** The name a shopper searches a store by: "Coursera" for coursera.org,
 *  "Philips Hue" for philips-hue.com. Falls back to the domain itself when it
 *  has no label in front of its public suffix. */
export function storeDisplayName(base: string): string {
    const label = parse(base).domainWithoutSuffix
    if (!label) return base
    const known = BRAND_SPELLINGS[label]
    if (known) return known
    return label
        .split('-')
        .filter(Boolean)
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ')
}

export type StoreMetadataInput = {
    /** Registrable store domain (resolveStoreDomain). */
    base: string
    /** Active (visible) codes: the count the page lists. */
    total: number
    facts: StoreCouponFacts
    /** UK store: "discount code" / "voucher" vocabulary. */
    uk: boolean
    /** Render time. A parameter so tests can pin it. */
    now: Date
}

function fitting(candidates: string[], max: number): string {
    return (
        candidates.find(candidate => candidate.length <= max) ??
        candidates[candidates.length - 1]
    )
}

function updatedRecently(lastUpdated: Date | null, now: Date): boolean {
    if (!lastUpdated) return false
    const age = now.getTime() - lastUpdated.getTime()
    return age >= 0 && age <= ACTIVE_CLAIM_MAX_AGE_MS
}

function sameUtcMonth(a: Date, b: Date): boolean {
    return (
        a.getUTCFullYear() === b.getUTCFullYear() &&
        a.getUTCMonth() === b.getUTCMonth()
    )
}

/** "October 2026" and "Oct 2026" for a list updated this month, else null. */
function updatedThisMonth(
    lastUpdated: Date | null,
    now: Date,
): { long: string; short: string } | null {
    if (!lastUpdated || !sameUtcMonth(lastUpdated, now)) return null
    const format = (month: 'long' | 'short') =>
        lastUpdated.toLocaleDateString('en-US', {
            month,
            year: 'numeric',
            timeZone: 'UTC',
        })
    return { long: format('long'), short: format('short') }
}

export function buildStoreTitle(input: StoreMetadataInput): string {
    const { base, total, facts, uk, now } = input
    const name = storeDisplayName(base)
    if (total <= 0) {
        // Noindexed empty state: no count, no date.
        const empty = uk
            ? `${name} Discount Codes & Voucher Codes`
            : `${name} Coupons & Promo Codes`
        return fitting([`${empty}${SITE_SUFFIX}`, empty], TITLE_MAX)
    }
    // T-7856 pilot (storeIntentPilot.ts): four stores lead with the term order
    // their query uses. Every other store takes the default head.
    const head =
        storeIntentPilotFor(base)?.titleHead ??
        (uk
            ? `${name} Discount Codes & Vouchers`
            : `${name} Promo Codes & Coupons`)
    const count = total.toLocaleString('en-US')
    const codes = total === 1 ? 'Code' : 'Codes'
    const month = updatedThisMonth(facts.lastUpdated, now)
    const dated = month
        ? [
              `${head}: ${count} ${codes}, ${month.long}${SITE_SUFFIX}`,
              `${head}: ${count} ${codes}, ${month.short}${SITE_SUFFIX}`,
              `${head}: ${count} ${codes}, ${month.long}`,
              `${head}: ${count} ${codes}, ${month.short}`,
          ]
        : []
    return fitting(
        [
            ...dated,
            ...(facts.provenCodes > 0 && updatedRecently(facts.lastUpdated, now)
                ? [`${head}: ${count} Active ${codes}${SITE_SUFFIX}`]
                : []),
            `${head}: ${count} ${codes}${SITE_SUFFIX}`,
            `${head}: ${count} ${codes}`,
            `${head}${SITE_SUFFIX}`,
            head,
        ],
        TITLE_MAX,
    )
}

export function buildStoreDescription(input: StoreMetadataInput): string {
    const { base, total, facts, uk } = input
    const name = storeDisplayName(base)
    if (total <= 0) {
        return uk
            ? `Find ${name} discount codes, voucher codes and promo codes for ${base}, refreshed as new codes are found.`
            : `Find ${name} coupon codes, promo codes and discounts for ${base}, refreshed as new codes are found.`
    }
    const count = total.toLocaleString('en-US')
    const one = total === 1
    // The biggest percent-off amount among the listed codes: the same number
    // the FAQ states ("up to N% off").
    const upTo =
        facts.bestPercentOff !== null
            ? `, up to ${Number(facts.bestPercentOff.toFixed(1))}% off`
            : ''
    const full = uk
        ? one
            ? 'discount code'
            : 'discount codes, voucher codes & promo codes'
        : one
          ? 'promo code'
          : 'promo codes, coupons & discount codes'
    const short = uk
        ? one
            ? 'discount code'
            : 'discount codes & vouchers'
        : one
          ? 'promo code'
          : 'promo codes & coupons'
    // The extension never tries codes at a codes-only store (codesOnlyStores.ts).
    const action = isCodesOnlyStore(base)
        ? one
            ? 'Copy it if it matches your item.'
            : 'Copy the one that matches your item.'
        : one
          ? "Copy it, or let Caramel's free extension try it at checkout."
          : "Copy a code, or let Caramel's free extension try them at checkout."
    // T-7856 pilot: say what the store is first, so "coursehero promo code"
    // readers see Coursera is the online-course platform. Tried before the
    // default candidates; they remain the fallback when it does not fit.
    const descriptor = storeIntentPilotFor(base)?.descriptor
    const described = descriptor
        ? [
              `${name}, ${descriptor}: ${count} ${full}${upTo}. ${action}`,
              `${name}, ${descriptor}: ${count} ${short}${upTo}. ${action}`,
              `${name}, ${descriptor}: ${count} ${short}${upTo}.`,
          ]
        : []
    return fitting(
        [
            ...described,
            `${count} ${name} ${full} for ${base}${upTo}. ${action}`,
            `${count} ${name} ${full}${upTo}. ${action}`,
            `${count} ${name} ${short}${upTo}. ${action}`,
            `${count} ${name} ${short}${upTo}.`,
        ],
        DESCRIPTION_MAX,
    )
}
