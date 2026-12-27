// @vitest-environment jsdom
import CouponCodeNotWorkingPage, {
    metadata,
} from '@/app/(marketing)/coupon-code-not-working/page'
import { GET as getLlmsFull } from '@/app/llms-full.txt/route'
import { GET as getLlms } from '@/app/llms.txt/route'
import { faqPageJsonLd } from '@/lib/jsonLd'
import {
    CODE_REFUSED_BODY,
    CODE_REFUSED_FAQ,
    CODE_REFUSED_PATH,
    REFUSAL_REASONS,
    REFUSAL_SOURCES,
} from '@/lib/seo/codeRefusedGuide'
import { guidePageBuilders } from '@/lib/seo/markdownTwins/guidePages'
import { SurfaceProvider } from '@/lib/surface/SurfaceProvider'
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// /coupon-code-not-working quotes shop software word for word, so what is
// pinned here is that every quoted message names a system whose source the
// page links, and that the text versions carry what the page shows.

const { trackMock } = vi.hoisted(() => ({ trackMock: vi.fn() }))
vi.mock('@/lib/analytics/growthEvents', () => ({ trackGrowthEvent: trackMock }))

function mount() {
    return render(
        <SurfaceProvider>
            <CouponCodeNotWorkingPage />
        </SurfaceProvider>,
    )
}

beforeEach(() => {
    trackMock.mockReset()
    Object.defineProperty(window.navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36',
        configurable: true,
    })
})
afterEach(cleanup)

describe('/coupon-code-not-working', () => {
    it('every section can be reached from the list at the top', () => {
        const { container } = mount()
        const jumps = Array.from(
            container.querySelectorAll('nav a[href^="#"]'),
        ).map(link => link.getAttribute('href'))
        expect(jumps).toEqual(REFUSAL_REASONS.map(reason => `#${reason.id}`))
        for (const { id } of REFUSAL_REASONS) {
            expect(
                container.querySelector(`section[id="${id}"]`),
                id,
            ).toBeTruthy()
        }
    })

    it('shows every message with the system it comes from, and links that source', () => {
        const { container } = mount()
        const hrefs = Array.from(container.querySelectorAll('a')).map(link =>
            link.getAttribute('href'),
        )
        for (const reason of REFUSAL_REASONS) {
            const section = container.querySelector(
                `section[id="${reason.id}"]`,
            )
            expect(reason.messages.length, reason.id).toBeGreaterThan(0)
            for (const { text, source } of reason.messages) {
                const line = Array.from(
                    section?.querySelectorAll('li') ?? [],
                ).find(li => li.textContent?.includes(text))
                expect(line?.textContent, text).toContain(
                    REFUSAL_SOURCES[source].system,
                )
                expect(hrefs).toContain(REFUSAL_SOURCES[source].url)
            }
        }
    })

    it('the same sentence never stands under two meanings', () => {
        const texts = REFUSAL_REASONS.flatMap(reason =>
            reason.messages.map(message => message.text),
        )
        expect(new Set(texts).size).toBe(texts.length)
    })

    it('has one h1 and FAQPage JSON-LD that is exactly the visible FAQ', () => {
        const { container } = mount()
        expect(container.querySelectorAll('h1')).toHaveLength(1)
        const scripts = Array.from(
            container.querySelectorAll('script[type="application/ld+json"]'),
        ).map(script => JSON.parse(script.textContent || '') as unknown)
        expect(scripts).toContainEqual(faqPageJsonLd(CODE_REFUSED_FAQ))
        expect(
            Array.from(container.querySelectorAll('h3')).map(
                h3 => h3.textContent,
            ),
        ).toEqual(CODE_REFUSED_FAQ.map(item => item.question))
        for (const item of CODE_REFUSED_FAQ) {
            expect(screen.getByText(item.answer)).toBeTruthy()
        }
    })

    it('has a title and description short enough for a search result', () => {
        expect(String(metadata.title).length).toBeLessThanOrEqual(60)
        expect(String(metadata.description).length).toBeLessThanOrEqual(160)
    })

    it('reports install clicks under its own placement', async () => {
        const { container } = mount()
        await waitFor(() =>
            expect(
                container.querySelector('[data-surface="web"]'),
            ).toBeTruthy(),
        )
        fireEvent.click(screen.getByText('Add to Chrome'))
        expect(trackMock).toHaveBeenCalledWith(
            'install_cta_click',
            expect.objectContaining({ placement: 'code_refused_guide' }),
        )
    })

    it('the Markdown twin and llms-full.txt carry every meaning and answer', async () => {
        const twin = await guidePageBuilders['/coupon-code-not-working']()
        const full = await getLlmsFull().text()
        expect(full).toContain(CODE_REFUSED_BODY.summary)
        for (const { meaning, todo, messages } of REFUSAL_REASONS) {
            expect(full).toContain(meaning)
            expect(full).toContain(todo)
            for (const { text } of messages) expect(full).toContain(text)
        }
        expect(twin.body.match(/^## /gm)).toHaveLength(
            REFUSAL_REASONS.length + 2,
        )
        for (const { answer } of CODE_REFUSED_FAQ) {
            expect(full).toContain(answer)
        }
    })

    it('llms.txt lists the page', async () => {
        expect(await getLlms().text()).toContain(`${CODE_REFUSED_PATH})`)
    })
})
