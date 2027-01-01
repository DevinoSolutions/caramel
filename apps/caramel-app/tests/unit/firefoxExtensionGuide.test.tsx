// @vitest-environment jsdom
import CompareExtensionsPage from '@/app/(marketing)/compare/coupon-extensions/page'
import FirefoxCouponExtensionPage, {
    metadata,
} from '@/app/(marketing)/firefox-coupon-extension/page'
import HoneyExtensionPage from '@/app/(marketing)/honey-extension/page'
import { GET as getLlmsFull } from '@/app/llms-full.txt/route'
import { GET as getLlms } from '@/app/llms.txt/route'
import { GET as getMarkdownTwin } from '@/app/md/[...path]/route'
import FaqSection from '@/components/FaqSection'
import { trackGrowthEvent } from '@/lib/analytics/growthEvents'
import { FIREFOX_ADDONS_URL } from '@/lib/brandLinks'
import { faqPageJsonLd } from '@/lib/jsonLd'
import {
    FIREFOX_ANDROID_MIN_VERSION,
    FIREFOX_GUIDE_BODY,
    FIREFOX_GUIDE_FAQ,
    FIREFOX_GUIDE_PATH,
    FIREFOX_GUIDE_SECTIONS,
    FIREFOX_MIN_VERSION,
} from '@/lib/seo/firefoxExtensionGuide'
import { markdownText } from '@/lib/seo/markdownTwins/content'
import { SurfaceProvider } from '@/lib/surface/SurfaceProvider'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

// /firefox-coupon-extension states browser versions, a number of codes and what
// the extension says when nothing helped. Each is read here from the extension
// itself, so the page cannot keep saying what the extension no longer does.

vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: vi.fn() }))

afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.mocked(trackGrowthEvent).mockClear()
})

const EXT_ROOT = resolve(__dirname, '../../../caramel-extension')
const flat = (path: string): string =>
    readFileSync(resolve(EXT_ROOT, path), 'utf8').replace(/\s+/g, ' ')

const mount = (page: ReactNode = <FirefoxCouponExtensionPage />) =>
    render(<SurfaceProvider>{page}</SurfaceProvider>)

const linkTo = (container: HTMLElement, href: string) =>
    Array.from(container.querySelectorAll('a')).find(
        a => a.getAttribute('href') === href,
    )

const words = JSON.stringify([
    FIREFOX_GUIDE_BODY,
    FIREFOX_GUIDE_SECTIONS,
    FIREFOX_GUIDE_FAQ,
    metadata.title,
    metadata.description,
])

describe('/firefox-coupon-extension says what the extension does', () => {
    it('names the oldest Firefox versions the manifest allows', () => {
        const manifest = flat('wxt.config.ts')
        // No minimum of its own on a computer: Manifest V3 sets it, at 109.
        expect(flat('scripts/parity-golden-firefox.json')).toContain(
            '"manifest_version": 3',
        )
        expect(manifest.match(/strict_min_version/g)).toHaveLength(1)
        expect(FIREFOX_MIN_VERSION).toBe(109)
        expect(manifest).toContain(
            `gecko_android: { strict_min_version: '${FIREFOX_ANDROID_MIN_VERSION}.0' }`,
        )
    })

    it('says eight codes, and the extension tries eight at most', () => {
        expect(FIREFOX_GUIDE_BODY.summaryCaramel).toContain('up to eight codes')
        expect(flat('coupon-runner.js')).toContain('MAX_ATTEMPTS = 8')
    })

    it('says it tells you when no code helped, and the extension has that message', () => {
        expect(words).toContain('it tells you')
        expect(flat('coupon-runner.js')).toContain('none lowered your total')
    })

    it('leaves the phrase the home page ranks for out of its title and h1, and claims nothing about installed copies', () => {
        expect(`${metadata.title} ${FIREFOX_GUIDE_BODY.heading}`).not.toMatch(
            /honey alternative/i,
        )
        expect(words).not.toMatch(
            /stops? working|stopped working|guarantee|always|best|forever|instantly/i,
        )
    })

    it('keeps the title and description within what Google shows', () => {
        expect(String(metadata.title).length).toBeLessThanOrEqual(60)
        expect(String(metadata.description).length).toBeLessThanOrEqual(155)
        expect(metadata.alternates?.canonical).toMatch(
            /\/firefox-coupon-extension$/,
        )
    })
})

describe('/firefox-coupon-extension as a page', () => {
    it('shows one h1, every point and every answer, with the FAQ data built from the same questions', () => {
        const { container } = mount()
        expect(container.querySelectorAll('h1')).toHaveLength(1)
        const text = container.textContent ?? ''
        for (const section of FIREFOX_GUIDE_SECTIONS) {
            expect(text).toContain(section.heading)
            for (const point of section.points) {
                expect(text).toContain(point.text)
            }
        }
        for (const { question, answer } of FIREFOX_GUIDE_FAQ) {
            expect(text).toContain(question)
            expect(text).toContain(answer)
        }
        const data = Array.from(
            container.querySelectorAll('script[type="application/ld+json"]'),
        ).map(node => JSON.parse(node.textContent ?? 'null'))
        expect(data).toContainEqual(
            JSON.parse(JSON.stringify(faqPageJsonLd(FIREFOX_GUIDE_FAQ))),
        )
    })

    it('has one install button, to the Firefox listing, and counts its click', () => {
        const { container } = mount()
        const button = linkTo(container, FIREFOX_ADDONS_URL)
        expect(button?.textContent).toBe(FIREFOX_GUIDE_BODY.installLabel)
        fireEvent.click(button!)
        expect(trackGrowthEvent).toHaveBeenCalledWith(
            'install_cta_click',
            expect.objectContaining({
                store: 'firefox',
                placement: 'firefox_guide',
            }),
        )
    })

    it('sends an iPhone to the apps page, where the Safari version is', () => {
        vi.stubGlobal('navigator', {
            userAgent:
                'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/130.0 Mobile/15E148 Safari/605.1.15',
            maxTouchPoints: 5,
        })
        const { container } = mount()
        expect(linkTo(container, FIREFOX_ADDONS_URL)).toBeUndefined()
        expect(linkTo(container, '/apps')?.textContent).toBe('Get Caramel')
    })
})

describe('/firefox-coupon-extension in the rest of the site', () => {
    it('is linked from the home page questions, the comparison and the Honey guide', () => {
        for (const page of [
            <FaqSection key="faq" />,
            <CompareExtensionsPage key="compare" />,
            <HoneyExtensionPage key="honey" />,
        ]) {
            const { container } = mount(page)
            expect(
                linkTo(container, FIREFOX_GUIDE_PATH)?.textContent,
            ).toContain('coupon extension for Firefox')
            cleanup()
        }
    })

    it('has a Markdown twin and both llms files carry it', async () => {
        const res = await getMarkdownTwin(
            new Request(`https://grabcaramel.com${FIREFOX_GUIDE_PATH}.md`),
            {
                params: Promise.resolve({
                    path: [FIREFOX_GUIDE_PATH.slice(1)],
                }),
            },
        )
        expect(res.status).toBe(200)
        const twin = await res.text()
        const full = await getLlmsFull().text()
        for (const { question, answer } of FIREFOX_GUIDE_FAQ) {
            expect(twin).toContain(markdownText(answer))
            expect(full).toContain(`### ${question}\n\n${answer}`)
        }
        for (const section of FIREFOX_GUIDE_SECTIONS) {
            for (const point of section.points) {
                expect(twin).toContain(markdownText(point.text))
                expect(full).toContain(point.text)
            }
        }
        expect(await getLlms().text()).toContain(`${FIREFOX_GUIDE_PATH})`)
    })
})
