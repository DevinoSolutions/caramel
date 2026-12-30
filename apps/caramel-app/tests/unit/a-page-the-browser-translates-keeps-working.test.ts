// @vitest-environment jsdom
// A visitor whose browser translates the page must never land on the error
// screen (T-14229). Real React on a real DOM: the translator changes the text
// on the page, then the page moves on.
import { TRANSLATED_PAGE_GUARD_SCRIPT } from '@/lib/translatedPageGuard'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Translator = (text: Text) => void

const wrap = (text: Text, inside: string | Text) => {
    const font = text.ownerDocument.createElement('font')
    text.replaceWith(font)
    font.append(inside)
}

const TRANSLATORS: [string, Translator][] = [
    [
        'puts its own text in place of ours',
        text => wrap(text, `ja:${text.data}`),
    ],
    ['wraps our text', text => wrap(text, text)],
    ['takes our text away', text => text.remove()],
]

function textsBelow(root: Element): Text[] {
    const found: Text[] = []
    const visit = (node: Node) => {
        if (node.nodeType === 3) found.push(node as Text)
        else node.childNodes.forEach(visit)
    }
    visit(root)
    return found
}

/** A page of its own, so that one test's guard is gone in the next. */
function freshPage(body: string): Window & typeof globalThis {
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const page = frame.contentWindow as Window & typeof globalThis
    page.document.body.innerHTML = body
    return page
}

const Page = ({ done }: { done: boolean }) =>
    h(
        'p',
        null,
        done ? h('strong', null, 'SAVE20') : null,
        ' Codes. ',
        done ? null : 'Loading the codes',
        h('a', { href: '#' }, 'Help'),
        done ? h('i', null, ' All loaded.') : ' One moment.',
    )

/** Shows a list that loads, lets the translator at it, then shows the codes. */
async function loadTranslateShow(translate: Translator, guarded: boolean) {
    const page = freshPage("<div id='root'></div>")
    const told: string[] = []
    page.console.warn = (line: string) => told.push(line)
    if (guarded) page.eval(TRANSLATED_PAGE_GUARD_SCRIPT)

    const failures: unknown[] = []
    const host = page.document.getElementById('root') as HTMLElement
    const root = createRoot(host, {
        onUncaughtError: error => failures.push(error),
    })
    await act(async () => root.render(h(Page, { done: false })))
    textsBelow(host).forEach(translate)
    try {
        await act(async () => root.render(h(Page, { done: true })))
    } catch (error) {
        failures.push(error)
    }
    return { failures, shown: host.textContent ?? '', told }
}

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
    vi.unstubAllGlobals()
    document.body.replaceChildren()
})

describe('a page the browser translates', () => {
    it.each(TRANSLATORS)(
        'still shows the codes when the translator %s',
        async (_how, translate) => {
            const { failures, shown, told } = await loadTranslateShow(
                translate,
                true,
            )
            expect(failures).toEqual([])
            expect(shown).toContain('SAVE20')
            expect(told).toHaveLength(1)
        },
    )

    it.each(TRANSLATORS)(
        'is lost without the guard when the translator %s',
        async (_how, translate) => {
            const { failures, shown } = await loadTranslateShow(
                translate,
                false,
            )
            expect(failures.length).toBeGreaterThan(0)
            expect(shown).not.toContain('SAVE20')
        },
    )

    it('is left alone when nothing translates it', async () => {
        const { failures, shown, told } = await loadTranslateShow(
            () => {},
            true,
        )
        expect(failures).toEqual([])
        expect(shown).toBe('SAVE20 Codes. Help All loaded.')
        expect(told).toEqual([])
    })
})

describe('the guard', () => {
    it('still throws on a real mistake', () => {
        const page = freshPage('<main><i></i></main><b></b>')
        page.eval(TRANSLATED_PAGE_GUARD_SCRIPT)
        const main = page.document.querySelector('main') as HTMLElement
        const elsewhere = page.document.querySelector('b') as HTMLElement
        const loose = page.document.createElement('u')
        const notFound = expect.objectContaining({ name: 'NotFoundError' })
        expect(() => main.removeChild(elsewhere)).toThrow(notFound)
        expect(() => main.removeChild(loose)).toThrow(notFound)
        expect(() => main.insertBefore(loose, elsewhere)).toThrow(notFound)
    })

    it('is loaded in the head of every page', () => {
        const layout = readFileSync(
            join(process.cwd(), 'src/app/layout.tsx'),
            'utf8',
        )
        const head = layout.slice(
            layout.indexOf('<head>'),
            layout.indexOf('</head>'),
        )
        expect(head).toContain('__html: TRANSLATED_PAGE_GUARD_SCRIPT')
    })
})
