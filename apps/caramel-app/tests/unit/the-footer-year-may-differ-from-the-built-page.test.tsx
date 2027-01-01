// @vitest-environment jsdom
import { act } from '@testing-library/react'
import type { ReactElement } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The pages are built ahead of time. A page built in December still says the
// old year on 1 January, while the browser's clock says the new one. React
// then threw the whole built page away and drew it a second time.
async function footerIn(year: number): Promise<ReactElement> {
    vi.resetModules()
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(Date.UTC(year, 5, 1)) })
    const { default: Footer } = await import('@/layouts/Footer/Footer')
    return <Footer />
}

afterEach(() => {
    vi.useRealTimers()
    vi.resetModules()
    document.body.innerHTML = ''
})

describe('the footer of a page that was built last year', () => {
    it('is taken over by the browser without drawing the page again', async () => {
        vi.stubGlobal(
            'IntersectionObserver',
            class {
                observe() {}
                unobserve() {}
                disconnect() {}
            },
        )
        const container = document.createElement('div')
        document.body.append(container)
        container.innerHTML = renderToString(await footerIn(2026))
        expect(container.textContent).toContain('© 2026 Caramel')
        const builtFooter = container.querySelector('footer')
        expect(builtFooter).not.toBeNull()

        const problems: string[] = []
        const browserFooter = await footerIn(2027)
        await act(async () => {
            hydrateRoot(container, browserFooter, {
                onRecoverableError: error => problems.push(String(error)),
            })
        })

        expect(problems).toEqual([])
        expect(container.querySelector('footer')).toBe(builtFooter)
    })
})
