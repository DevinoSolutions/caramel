// The text of /syrup-archived and its Markdown twin, for people who still use
// the coupon extension Syrup. Every fact about Syrup comes from its own public
// pages (SYRUP_SOURCES). Its codes being old is a fact; that many of them have
// expired is our guess, and the page says "probably".
export const SYRUP_GUIDE_PATH = '/syrup-archived'

/** The day every source below was last opened. Open them again before changing it. */
export const SYRUP_CHECKED_ON = new Date('2026-12-26T00:00:00Z')

export const SYRUP_BODY = {
    heading: 'Does the Syrup coupon extension still work?',
    summary:
        "It still opens in Firefox, but its codes are old. Syrup's maker archived the project on January 26, 2026. The Firefox version reads its codes from the project's own pages, and those were last changed on January 1, 2025, so many of the codes have probably expired.",
    optionsHeading: 'What you can do',
    installLead: 'Want to try Caramel?',
    sourceNote: ', on the public pages of Syrup and of the newer copy.',
} as const

export const SYRUP_OPTIONS = [
    {
        heading: 'Remove Syrup',
        text: "Type about:addons in Firefox's address bar and choose Extensions. Find Syrup, open the three dots beside it and choose Remove.",
        link: null,
    },
    {
        heading: 'Look at a newer copy by another developer',
        text: "Another developer, who worked on Syrup before, continues the code in a separate project. The developer says that it isn't an official continuation and that updates may be slow.",
        link: {
            label: 'The newer copy on GitHub',
            url: 'https://github.com/Abstra208/syrup',
        },
    },
    {
        heading: 'Try Caramel',
        text: "We make Caramel, so we aren't neutral. Like Syrup it's open source. It's free, needs no account and runs in Chrome, Firefox, Edge and Safari. It looks for codes at checkout and tries them on your cart, and it contains no affiliate code. Not every store has a working code.",
        link: null,
    },
] as const

export const SYRUP_SOURCES = [
    {
        label: 'Syrup on GitHub (archive date, code)',
        url: 'https://github.com/Abdallah-Alwarawreh/Syrup',
    },
    {
        label: "Syrup's code pages (last change)",
        url: 'https://github.com/Abdallah-Alwarawreh/Syrup/commits/gh-pages',
    },
    {
        label: 'Syrup on Firefox Add-ons (version 0.4)',
        url: 'https://addons.mozilla.org/en-US/firefox/addon/syrup/',
    },
    {
        label: 'The newer copy on GitHub',
        url: 'https://github.com/Abstra208/syrup',
    },
] as const
