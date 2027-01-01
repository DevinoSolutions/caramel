import type { StoreCouponFacts } from '@/lib/couponsRepo'
import {
    buildStoreDescription,
    buildStoreTitle,
    storeDisplayName,
} from '@/lib/seo/storeMetadata'
import { describe, expect, it } from 'vitest'

// Render time pinned: the month in a title depends on it.
const NOW = new Date('2026-10-16T20:00:00Z')

function facts(overrides: Partial<StoreCouponFacts> = {}): StoreCouponFacts {
    return {
        percentOffCodes: 18,
        bestPercentOff: 50,
        fixedAmountCodes: 0,
        provenCodes: 1,
        indexabilityCodes: 0,
        pageWasOpen: false,
        lastUpdated: new Date('2026-08-04T09:00:00Z'),
        ...overrides,
    }
}

describe('storeDisplayName', () => {
    it('title-cases the label in front of the public suffix', () => {
        expect(storeDisplayName('coursera.org')).toBe('Coursera')
        expect(storeDisplayName('philips-hue.com')).toBe('Philips Hue')
        expect(storeDisplayName('mymemory.co.uk')).toBe('Mymemory')
    })

    it('uses the brand spelling where title case gets it wrong, on any suffix', () => {
        expect(storeDisplayName('eharmony.ca')).toBe('eHarmony')
        expect(storeDisplayName('coursehero.com')).toBe('Course Hero')
        expect(storeDisplayName('dominos.com')).toBe("Domino's")
    })

    // The top 200 /coupons/<store> pages by Google impressions (28 days to
    // 2026-10-13) whose title-cased label is not the brand's own spelling,
    // read from each store's home page (og:site_name / <title>), 2026-10-16.
    const BRAND_CASING_SWEEP: Array<[string, string]> = [
        ['airdoctorpro.com', 'AirDoctor Pro'],
        ['amf.com', 'AMF'],
        ['anovaculinary.com', 'Anova Culinary'],
        ['ashleyfurniture.com', 'Ashley Furniture'],
        ['awd-it.co.uk', 'AWD-IT'],
        ['ballarddesigns.com', 'Ballard Designs'],
        ['baxterofcalifornia.com', 'Baxter of California'],
        ['bjs.com', "BJ's"],
        ['bloomchic.com', 'BloomChic'],
        ['bruntworkwear.com', 'Brunt Workwear'],
        ['bulksupplements.com', 'BulkSupplements'],
        ['chemistdirect.com.au', 'Chemist Direct'],
        ['chicos.com', "Chico's"],
        ['colibrirealestate.com', 'Colibri Real Estate'],
        ['contactlensking.com', 'Contact Lens King'],
        ['cultbeauty.co.uk', 'Cult Beauty'],
        ['customizedgirl.com', 'CustomizedGirl'],
        ['dare2b.com', 'Dare 2b'],
        ['dennys.com', "Denny's"],
        ['dhgate.com', 'DHgate'],
        ['discountgolfstore.co.uk', 'Discount Golf Store'],
        ['discountmugs.com', 'DiscountMugs'],
        ['eileenfisher.com', 'Eileen Fisher'],
        ['elietahari.com', 'Elie Tahari'],
        ['eset.com', 'ESET'],
        ['fivebelow.com', 'Five Below'],
        ['frenchtoast.com', 'French Toast'],
        ['furniturevillage.co.uk', 'Furniture Village'],
        ['galacticsnowsports.com', 'Galactic Snow Sports'],
        ['gifttree.com', 'GiftTree'],
        ['glassesdirect.co.uk', 'Glasses Direct'],
        ['globalgolf.com', 'GlobalGolf'],
        ['globalindustrial.com', 'Global Industrial'],
        ['gotprint.com', 'GotPrint'],
        ['grahamandgreen.co.uk', 'Graham and Green'],
        ['greatbigcanvas.com', 'Great Big Canvas'],
        ['hawaiianairlines.com', 'Hawaiian Airlines'],
        ['hawesandcurtis.com', 'Hawes & Curtis'],
        ['healthexpress.co.uk', 'Health Express'],
        ['hempbombs.com', 'Hemp Bombs'],
        ['hooverdirect.co.uk', 'Hoover Direct'],
        ['hotdiamonds.co.uk', 'Hot Diamonds'],
        ['hotelchocolat.co.uk', 'Hotel Chocolat'],
        ['htvront.com', 'HTVRONT'],
        ['hudabeauty.com', 'Huda Beauty'],
        ['igloocoolers.com', 'Igloo Coolers'],
        ['invictastores.com', 'Invicta Stores'],
        ['irobot.com', 'iRobot'],
        ['jerseymikes.com', "Jersey Mike's"],
        ['kachava.com', "Ka'Chava"],
        ['keenfootwear.com', 'KEEN Footwear'],
        ['keh.com', 'KEH'],
        ['kiehls.ca', "Kiehl's"],
        ['kindredbravely.com', 'Kindred Bravely'],
        ['kindscience.com', 'Kind Science'],
        ['kingsize.com', 'KingSize'],
        ['kitchenaid.com', 'KitchenAid'],
        ['kurtgeiger.com', 'Kurt Geiger'],
        ['laroche-posay.us', 'La Roche-Posay'],
        ['livingproof.com', 'Living Proof'],
        ['mackweldon.com', 'Mack Weldon'],
        ['melissaanddoug.com', 'Melissa & Doug'],
        ['michaelkors.co.uk', 'Michael Kors'],
        ['musclenation.org', 'Muscle Nation'],
        ['nobullproject.com', 'NOBULL Project'],
        ['oakfurnitureland.co.uk', 'Oak Furnitureland'],
        ['onetravel.com', 'OneTravel'],
        ['panerabread.com', 'Panera Bread'],
        ['petsmart.ca', 'PetSmart'],
        ['pgatoursuperstore.com', 'PGA Tour Superstore'],
        ['photobookuk.co.uk', 'Photobook UK'],
        ['psd.com', 'PSD'],
        ['pyramydair.com', 'Pyramyd Air'],
        ['raymourflanigan.com', 'Raymour & Flanigan'],
        ['ryzesuperfoods.com', 'Ryze Superfoods'],
        ['saksfifthavenue.com', 'Saks Fifth Avenue'],
        ['sarahraven.com', 'Sarah Raven'],
        ['scottsdalegolf.co.uk', 'Scottsdale Golf'],
        ['scrubsandbeyond.com', 'Scrubs & Beyond'],
        ['skinnydiplondon.com', 'Skinnydip London'],
        ['striderite.com', 'Stride Rite'],
        ['swimsuitsforall.com', 'Swimsuits For All'],
        ['taxslayer.com', 'TaxSlayer'],
        ['teacollection.com', 'Tea Collection'],
        ['thecbdistillery.com', 'The CBDistillery'],
        ['upliftdesk.com', 'Uplift Desk'],
        ['veronicabeard.com', 'Veronica Beard'],
        ['vistaprint.ca', 'VistaPrint'],
        ['vividseats.com', 'Vivid Seats'],
        ['webce.com', 'WebCE'],
        ['wolfandbadger.com', 'Wolf & Badger'],
    ]

    // 2026-12-15: stores whose Search Console queries (28 days to 2026-12-12)
    // spell the brand apart from the mashed domain ("humble bundle promo code"
    // for humblebundle.com), ranked by impressions, each spelling read from
    // the store's own site. Domain = the store's page with the most
    // impressions.
    const BRAND_NAME_SWEEP_2026_12: Array<[string, string]> = [
        ['1800contacts.com', '1-800 Contacts'],
        ['1800flowers.ca', '1-800-Flowers'],
        ['1800gotjunk.com', '1-800-GOT-JUNK'],
        ['1800petmeds.com', '1800PetMeds'],
        ['1upnutrition.com', '1 Up Nutrition'],
        ['23andme.com', '23andMe'],
        ['32degrees.com', '32 Degrees'],
        ['7amenfant.com', '7AM Enfant'],
        ['7forallmankind.com', '7 For All Mankind'],
        ['abbottlyon.com', 'Abbott Lyon'],
        ['abebooks.com', 'AbeBooks'],
        ['acehardware.com', 'Ace Hardware'],
        ['acmetools.com', 'Acme Tools'],
        ['airportparkingreservations.com', 'Airport Parking Reservations'],
        ['alexandani.com', 'Alex and Ani'],
        ['americangirl.com', 'American Girl'],
        ['americangolf.co.uk', 'American Golf'],
        ['applebees.com', "Applebee's"],
        ['appliancesdirect.co.uk', 'AppliancesDirect'],
        ['aspinaloflondon.com', 'Aspinal of London'],
        ['att.com', 'AT&T'],
        ['avantitravelinsurance.co.uk', 'Avanti Travel Insurance'],
        ['backmarket.com', 'Back Market'],
        ['bakedbymelissa.com', 'Baked by Melissa'],
        ['bakemeawish.com', 'Bake Me A Wish'],
        ['bambulab.com', 'Bambu Lab'],
        ['bananarepublic.com', 'Banana Republic'],
        ['barenecessities.com', 'Bare Necessities'],
        ['barnesandnoble.com', 'Barnes & Noble'],
        ['basspro.com', 'Bass Pro'],
        ['beautybay.com', 'Beauty Bay'],
        ['bedbathandbeyond.com', 'Bed Bath & Beyond'],
        ['betterhelp.com', 'BetterHelp'],
        ['betterworld.com', 'Better World'],
        ['bhphotovideo.com', 'B&H Photo Video'],
        ['big5sportinggoods.com', 'Big 5 Sporting Goods'],
        ['birchlane.com', 'Birch Lane'],
        ['blenderseyewear.com', 'Blenders Eyewear'],
        ['bodenusa.com', 'Boden USA'],
        ['boscovs.com', "Boscov's"],
        ['bostonproper.com', 'Boston Proper'],
        ['brooksrunning.com', 'Brooks Running'],
        ['brusselsairlines.com', 'Brussels Airlines'],
        ['buildabear.com', 'Build-A-Bear'],
        ['burtsbeesbaby.com', "Burt's Bees Baby"],
        ['butcherbox.com', 'ButcherBox'],
        ['canvasprints.com', 'Canvas Prints'],
        ['carphonewarehouse.com', 'Carphone Warehouse'],
        ['catfootwear.com', 'CAT Footwear'],
        ['chalktalksports.com', 'ChalkTalk Sports'],
        ['champssports.com', 'Champs Sports'],
        ['charlestyrwhitt.com', 'Charles Tyrwhitt'],
        ['charlotterusse.com', 'Charlotte Russe'],
        ['contactsdirect.com', 'ContactsDirect'],
        ['coxandcox.co.uk', 'Cox & Cox'],
        ['crewclothing.co.uk', 'Crew Clothing'],
        ['cricketwireless.com', 'Cricket Wireless'],
        ['currentcatalog.com', 'Current Catalog'],
        ['customink.com', 'Custom Ink'],
        ['cutsclothing.com', 'Cuts Clothing'],
        ['cyberghostvpn.com', 'CyberGhost VPN'],
        ['cyclegear.com', 'Cycle Gear'],
        ['davidsbridal.com', "David's Bridal"],
        ['davidstea.com', 'DAVIDsTEA'],
        ['dealdash.com', 'DealDash'],
        ['deepdiscount.com', 'Deep Discount'],
        ['dillards.com', "Dillard's"],
        ['disneystore.com', 'Disney Store'],
        ['dollskill.com', 'Dolls Kill'],
        ['easeus.com', 'EaseUS'],
        ['eatnpark.com', "Eat'n Park"],
        ['ediblearrangements.ca', 'Edible Arrangements'],
        ['ejuiceconnect.com', 'E-Juice Connect'],
        ['elementvape.com', 'Element Vape'],
        ['ernestjones.co.uk', 'Ernest Jones'],
        ['expressvpn.com', 'ExpressVPN'],
        ['fahertybrand.com', 'Faherty Brand'],
        ['famousfootwear.com', 'Famous Footwear'],
        ['fashionnova.com', 'Fashion Nova'],
        ['fcpeuro.com', 'FCP Euro'],
        ['fentybeauty.com', 'Fenty Beauty'],
        ['fineartamerica.com', 'Fine Art America'],
        ['finishline.com', 'Finish Line'],
        ['footlocker.ca', 'Foot Locker'],
        ['forever21.com', 'Forever 21'],
        ['fossilfarms.com', 'Fossil Farms'],
        ['fredericks.com', "Frederick's"],
        ['fromyouflowers.com', 'FromYouFlowers'],
        ['funkypigeon.com', 'Funky Pigeon'],
        ['gapfactory.com', 'Gap Factory'],
        ['garageclothing.com', 'Garage Clothing'],
        ['gardeningexpress.co.uk', 'Gardening Express'],
        ['gerberchildrenswear.com', 'Gerber Childrenswear'],
        ['gnc.com', 'GNC'],
        ['gocity.com', 'Go City'],
        ['golfgeardirect.co.uk', 'Golf Gear Direct'],
        ['gourmetgiftbaskets.com', 'Gourmet Gift Baskets'],
        ['grandinroad.com', 'Grandin Road'],
        ['greatwolf.com', 'Great Wolf'],
        ['gundrymd.com', 'Gundry MD'],
        ['harmankardon.com', 'Harman Kardon'],
        ['harveynichols.com', 'Harvey Nichols'],
        ['hellobello.com', 'Hello Bello'],
        ['hellomolly.com', 'Hello Molly'],
        ['hickoryfarms.com', 'Hickory Farms'],
        ['homechef.com', 'Home Chef'],
        ['homedepot.ca', 'Home Depot'],
        ['humblebundle.com', 'Humble Bundle'],
        ['itcosmetics.com', 'IT Cosmetics'],
        ['jimmyjohns.com', "Jimmy John's"],
        ['joebrowns.co.uk', 'Joe Browns'],
        ['johnlewis.com', 'John Lewis'],
        ['jossandmain.com', 'Joss & Main'],
        ['katespadeoutlet.com', 'Kate Spade Outlet'],
        ['legalzoom.com', 'LegalZoom'],
        ['lifeisgood.com', 'Life is Good'],
        ['linenchest.com', 'Linen Chest'],
        ['llbean.com', 'L.L.Bean'],
        ['loopearplugs.com', 'Loop Earplugs'],
        ['lovelyskin.com', 'LovelySkin'],
        ['macys.com', "Macy's"],
        ['mangooutlet.com', 'Mango Outlet'],
        ['marks.com', "Mark's"],
        ['mcafee.com', 'McAfee'],
        ['mcgeeandco.com', 'McGee & Co.'],
        ['menswearhouse.com', "Men's Wearhouse"],
        ['midwayusa.com', 'MidwayUSA'],
        ['misfitsmarket.com', 'Misfits Market'],
        ['neimanmarcus.com', 'Neiman Marcus'],
        ['newyorkpass.com', 'New York Pass'],
        ['nfl.com', 'NFL'],
        ['officedepot.com', 'Office Depot'],
        ['oralb.com', 'Oral-B'],
        ['oreilly.com', "O'Reilly"],
        ['orientaltrading.com', 'Oriental Trading'],
        ['pandaexpress.com', 'Panda Express'],
        ['peachyairportparking.com', 'Peachy Airport Parking'],
        ['penhaligons.com', "Penhaligon's"],
        ['perryellis.com', 'Perry Ellis'],
        ['petdrugsonline.co.uk', 'Pet Drugs Online'],
        ['pharmacyonline.com.au', 'Pharmacy Online'],
        ['pier1.com', 'Pier 1'],
        ['pinklily.com', 'Pink Lily'],
        ['playbaseball.com', 'Play Baseball'],
        ['prodirectsoccer.com', 'Pro:Direct Soccer'],
        ['publicdesire.com', 'Public Desire'],
        ['radissonhotels.com', 'Radisson Hotels'],
        ['revolutionbeauty.com', 'Revolution Beauty'],
        ['royalcanin.com', 'Royal Canin'],
        ['rugsusa.com', 'Rugs USA'],
        ['saxxunderwear.com', 'SAXX Underwear'],
        ['searspartsdirect.com', 'Sears PartsDirect'],
        ['shoecarnival.com', 'Shoe Carnival'],
        ['shoestation.com', 'Shoe Station'],
        ['sierralivingconcepts.com', 'Sierra Living Concepts'],
        ['sleepnumber.com', 'Sleep Number'],
        ['slipcovershop.com', 'Slipcover Shop'],
        ['smokecartel.com', 'Smoke Cartel'],
        ['softsurroundings.com', 'Soft Surroundings'],
        ['sparkpaws.com', 'Spark Paws'],
        ['spirithalloween.com', 'Spirit Halloween'],
        ['spoonfulofcomfort.com', 'Spoonful of Comfort'],
        ['sportsdirect.com', 'Sports Direct'],
        ['sportsmansguide.com', "Sportsman's Guide"],
        ['stanley1913.com', 'Stanley 1913'],
        ['stickermule.com', 'Sticker Mule'],
        ['stockx.com', 'StockX'],
        ['stuckonyou.com.au', 'Stuck On You'],
        ['suitdirect.co.uk', 'Suit Direct'],
        ['swansonvitamins.com', 'Swanson Vitamins'],
        ['tartecosmetics.com', 'Tarte Cosmetics'],
        ['tedbaker.com', 'Ted Baker'],
        ['thegamecollection.net', 'The Game Collection'],
        ['theiconic.com.au', 'The Iconic'],
        ['theluxurycloset.com', 'The Luxury Closet'],
        ['thenorthface.com', 'The North Face'],
        ['theordinary.com', 'The Ordinary'],
        ['theoutnet.com', 'The Outnet'],
        ['therealreal.com', 'The RealReal'],
        ['theworks.co.uk', 'The Works'],
        ['thisworks.com', 'This Works'],
        ['thriftbooks.com', 'ThriftBooks'],
        ['thrivecausemetics.com', 'Thrive Causemetics'],
        ['thrivemarket.com', 'Thrive Market'],
        ['tourradar.com', 'TourRadar'],
        ['toysrus.com', 'Toys"R"Us'],
        ['tractorsupply.com', 'Tractor Supply'],
        ['turtlebeach.com', 'Turtle Beach'],
        ['urbandecay.com', 'Urban Decay'],
        ['vicicollection.com', 'VICI Collection'],
        ['victorianplumbing.co.uk', 'Victorian Plumbing'],
        ['victoriassecret.com', "Victoria's Secret"],
        ['visiondirect.co.uk', 'Vision Direct'],
        ['viviennewestwood.com', 'Vivienne Westwood'],
        ['weightwatchers.com', 'WeightWatchers'],
        ['weirdfish.co.uk', 'Weird Fish'],
        ['whitefoxboutique.com.au', 'White Fox Boutique'],
        ['whitehouseblackmarket.com', 'White House Black Market'],
        ['whitestuff.com', 'White Stuff'],
        ['womanwithin.com', 'Woman Within'],
        ['worldmarket.com', 'World Market'],
        ['xfinitymobile.com', 'Xfinity Mobile'],
    ]

    // 2026-12-23: the indexable store pages Google still shows after the November
    // 2026 core update, each spelling read from the store's own site.
    const INDEXED_PAGES_SWEEP_2026_12_23: Array<[string, string]> = [
        ['aldoshoes.com', 'ALDO Shoes'],
        ['autods.com', 'AutoDS'],
        ['bellamihair.com', 'Bellami Hair'],
        ['carvertical.com', 'carVertical'],
        ['gant.co.uk', 'GANT'],
        ['hexclad.com', 'HexClad'],
        ['luvmehair.com', 'Luvme Hair'],
        ['mms.com', "M&M'S"],
        ['princesspolly.com', 'Princess Polly'],
        ['sportsshoes.com', 'SportsShoes'],
        ['steelseries.com', 'SteelSeries'],
        ['westmorebeauty.com', 'Westmore Beauty'],
    ]

    const ALL_SPELLINGS = [
        ...BRAND_CASING_SWEEP,
        ...BRAND_NAME_SWEEP_2026_12,
        ...INDEXED_PAGES_SWEEP_2026_12_23,
    ]

    it.each(ALL_SPELLINGS)('%s is shown as %s', (base, brand) => {
        expect(storeDisplayName(base)).toBe(brand)
    })

    // A spelling only re-cases, re-spaces or re-punctuates the domain label
    // ("&" may stand for "and" or for nothing): it never renames the store,
    // so the title still names exactly what the shopper searched.
    it.each(ALL_SPELLINGS)(
        '%s: the spelling is the domain label, re-cased',
        (base, brand) => {
            const letters = (text: string) =>
                text.toLowerCase().replace(/[^a-z0-9]/g, '')
            const label = letters(base.split('.')[0])
            expect([
                letters(brand),
                letters(brand.replace(/&/g, 'and')),
            ]).toContain(label)
        },
    )

    it.each(ALL_SPELLINGS)(
        '%s: every title stays within 60 characters',
        base => {
            for (const uk of [false, true]) {
                for (const total of [0, 1, 22, 1176]) {
                    const title = buildStoreTitle({
                        base,
                        total,
                        facts: facts({
                            lastUpdated: new Date('2026-10-01T00:00:00Z'),
                        }),
                        uk,
                        now: NOW,
                    })
                    expect(title.length).toBeLessThanOrEqual(60)
                    expect(title).toContain(storeDisplayName(base))
                }
            }
        },
    )

    it('a label on every suffix of the store takes the same spelling', () => {
        expect(storeDisplayName('1800flowers.com')).toBe('1-800-Flowers')
        expect(storeDisplayName('thenorthface.co.uk')).toBe('The North Face')
        expect(storeDisplayName('ediblearrangements.com')).toBe(
            'Edible Arrangements',
        )
    })

    it('a mashed domain with no verified spelling keeps the title-cased label', () => {
        // teacherspayteachers.com calls itself "TPT" on its own site, so no
        // spelling was added; 4imprint.com is already the brand's spelling.
        expect(storeDisplayName('teacherspayteachers.com')).toBe(
            'Teacherspayteachers',
        )
        expect(storeDisplayName('4imprint.com')).toBe('4imprint')
        expect(storeDisplayName('countrymusichalloffame.org')).toBe(
            'Countrymusichalloffame',
        )
    })

    it('the searched brand leads the store titles the sweep targeted', () => {
        const title = (base: string, uk: boolean, total: number) =>
            buildStoreTitle({
                base,
                total,
                facts: facts({ lastUpdated: new Date('2026-10-01T00:00:00Z') }),
                uk,
                now: NOW,
            })
        expect(title('humblebundle.com', false, 30)).toBe(
            'Humble Bundle Promo Codes & Coupons: 30 Codes, October 2026',
        )
        expect(title('joebrowns.co.uk', true, 12)).toBe(
            'Joe Browns Discount Codes & Vouchers: 12 Codes, October 2026',
        )
        expect(title('1800flowers.ca', false, 9)).toBe(
            '1-800-Flowers Promo Codes & Coupons: 9 Codes, October 2026',
        )
    })
})

describe('buildStoreTitle', () => {
    it('never says "Active" for a list without a verified code', () => {
        const title = (provenCodes: number) =>
            buildStoreTitle({
                base: 'lacoste.com',
                total: 81,
                facts: facts({
                    provenCodes,
                    lastUpdated: new Date('2026-09-30T00:00:00Z'),
                }),
                uk: false,
                now: NOW,
            })
        expect(title(1)).toContain('81 Active Codes')
        expect(title(0)).toBe(
            'Lacoste Promo Codes & Coupons: 81 Codes | Caramel',
        )
    })

    it('coursera.org (catalog last updated in August): brand first, the live count, no month, and not "Active"', () => {
        // 73 days without an update: the count is what the page lists, but a
        // headline calling those codes "active" would claim a freshness the
        // catalog cannot show.
        expect(
            buildStoreTitle({
                base: 'coursera.org',
                total: 22,
                facts: facts(),
                uk: false,
                now: NOW,
            }),
        ).toBe('Coursera Promo Codes & Coupons: 22 Codes | Caramel')
    })

    it('says "Active" only for a list updated in the last 30 days', () => {
        const input = { base: 'coursera.org', total: 22, uk: false, now: NOW }
        expect(
            buildStoreTitle({
                ...input,
                facts: facts({
                    lastUpdated: new Date('2026-09-20T00:00:00Z'),
                }),
            }),
        ).toBe('Coursera Promo Codes & Coupons: 22 Active Codes | Caramel')
        expect(
            buildStoreTitle({
                ...input,
                facts: facts({
                    lastUpdated: new Date('2026-09-15T00:00:00Z'),
                }),
            }),
        ).toBe('Coursera Promo Codes & Coupons: 22 Codes | Caramel')
        expect(
            buildStoreTitle({ ...input, facts: facts({ lastUpdated: null }) }),
        ).toBe('Coursera Promo Codes & Coupons: 22 Codes | Caramel')
    })

    it('names the month only when the list was updated this month', () => {
        const input = {
            base: 'coursera.org',
            total: 22,
            uk: false,
            now: NOW,
        }
        expect(
            buildStoreTitle({
                ...input,
                facts: facts({
                    lastUpdated: new Date('2026-10-02T00:00:00Z'),
                }),
            }),
        ).toBe('Coursera Promo Codes & Coupons: 22 Codes, Oct 2026 | Caramel')
        // Two days earlier, but last month: no month at all, rather than a
        // title dated to a month the list was not updated in.
        expect(
            buildStoreTitle({
                ...input,
                facts: facts({
                    lastUpdated: new Date('2026-09-30T23:00:00Z'),
                }),
                now: new Date('2026-10-01T01:00:00Z'),
            }),
        ).toBe('Coursera Promo Codes & Coupons: 22 Active Codes | Caramel')
    })

    it('spells the month out when it fits', () => {
        expect(
            buildStoreTitle({
                base: 'nike.com',
                total: 64,
                facts: facts({
                    lastUpdated: new Date('2026-10-14T00:00:00Z'),
                }),
                uk: false,
                now: NOW,
            }),
        ).toBe('Nike Promo Codes & Coupons: 64 Codes, October 2026 | Caramel')
    })

    it('UK stores speak discount codes and vouchers', () => {
        expect(
            buildStoreTitle({
                base: 'argos.co.uk',
                total: 9,
                facts: facts(),
                uk: true,
                now: NOW,
            }),
        ).toBe('Argos Discount Codes & Vouchers: 9 Codes | Caramel')
    })

    it('a store with no codes gets the generic title, never a count', () => {
        expect(
            buildStoreTitle({
                base: 'preply.com',
                total: 0,
                facts: facts({ bestPercentOff: null, lastUpdated: null }),
                uk: false,
                now: NOW,
            }),
        ).toBe('Preply Coupons & Promo Codes | Caramel')
    })

    it('drops the suffix, then the count, before passing 60 characters', () => {
        const title = buildStoreTitle({
            base: 'countrymusichalloffame.org',
            total: 1,
            facts: facts(),
            uk: false,
            now: NOW,
        })
        expect(title).toBe(
            'Countrymusichalloffame Promo Codes & Coupons: 1 Code',
        )
    })
})

describe('buildStoreDescription', () => {
    it('groupon.com: the searched words, the domain, the best listed discount and what to do', () => {
        const description = buildStoreDescription({
            base: 'groupon.com',
            total: 22,
            facts: facts(),
            uk: false,
            now: NOW,
        })
        expect(description).toBe(
            "22 Groupon promo codes, coupons & discount codes for groupon.com, up to 50% off. Copy a code, or let Caramel's free extension try them at checkout.",
        )
    })

    // T-7856 pilot (storeIntentPilot.ts) changed this one: coursera.org now
    // says what the store is. tests/unit/storeIntentPilot.test.tsx pins it.

    it('claims no percentage when no listed code states one', () => {
        expect(
            buildStoreDescription({
                base: 'groupon.com',
                total: 40,
                facts: facts({ bestPercentOff: null }),
                uk: false,
                now: NOW,
            }),
        ).not.toContain('% off')
    })
})

describe('every title and description fits the snippet', () => {
    const stores: Array<[string, boolean]> = [
        ['coursera.org', false],
        ['anthropologie.com', false],
        ['prettylittlething.com', false],
        ['mountainwarehouse.com', false],
        ['countrymusichalloffame.org', false],
        ['getthelabel.com', false],
        ['simplybe.co.uk', true],
        // The longest UK store in the live sitemap (2026-10-16).
        ['choicefurnituresuperstore.co.uk', true],
        ['electronicwhiteboardswarehouse.com', false],
        ['countrystorecatalog.com', false],
    ]
    for (const [base, uk] of stores) {
        for (const total of [0, 1, 22, 1176]) {
            it(`${base} with ${total} codes`, () => {
                const input = {
                    base,
                    total,
                    facts: facts({
                        bestPercentOff: 12.5,
                        lastUpdated: new Date('2026-10-01T00:00:00Z'),
                    }),
                    uk,
                    now: NOW,
                }
                expect(buildStoreTitle(input).length).toBeLessThanOrEqual(60)
                expect(buildStoreDescription(input).length).toBeLessThanOrEqual(
                    155,
                )
            })
        }
    }
})
