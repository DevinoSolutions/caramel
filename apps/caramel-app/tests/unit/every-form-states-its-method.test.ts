/**
 * A form without a method is sent by GET when its button is pressed before the page's script has
 * loaded. The browser then writes every named field into the address: at sign-in and sign-up that is
 * the password, and the address goes on to logs and analytics.
 *
 * REAL: the source of every form in the website and the extension. Nothing is mocked.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const APPS = path.resolve(__dirname, '../../..')
const ROOTS = ['caramel-app/src', 'caramel-extension/entrypoints']

function componentFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(directory, entry.name)
        if (entry.isDirectory()) return componentFiles(full)
        return entry.name.endsWith('.tsx') ? [full] : []
    })
}

/** The opening tag of each form, up to the `>` that is not inside `{…}`. */
function formTags(source: string): string[] {
    return [...source.matchAll(/<form\b/g)].map(match => {
        let depth = 0
        let end = match.index
        for (; end < source.length; end += 1) {
            const character = source[end]
            if (character === '{') depth += 1
            else if (character === '}') depth -= 1
            else if (character === '>' && depth === 0) break
        }
        return source.slice(match.index, end)
    })
}

const forms = ROOTS.flatMap(root =>
    componentFiles(path.join(APPS, root)).flatMap(file =>
        formTags(readFileSync(file, 'utf8')).map(tag => ({
            file: path.relative(APPS, file).split(path.sep).join('/'),
            tag,
        })),
    ),
)

describe('a form never writes what was typed into the address', () => {
    it('finds the forms it is meant to check', () => {
        const files = forms.map(form => form.file).join('\n')
        for (const page of [
            'LoginPageClient',
            'SignupPageClient',
            'ResetPasswordPageClient',
            'SignInView',
        ]) {
            expect(files).toContain(page)
        }
    })

    it('every form is sent by post', () => {
        const without = forms.filter(form => !/\smethod="post"/.test(form.tag))
        expect(without.map(form => form.file)).toEqual([])
    })
})

describe('the sign-in, sign-up and password pages', () => {
    it.each(
        forms.map(form => form.file).filter(file => file.includes('/(auth)/')),
    )('%s keeps its button inactive until the page is ready', file => {
        expect(readFileSync(path.join(APPS, file), 'utf8')).toMatch(
            /disabled=\{[^}]*!pageIsReady\}/,
        )
    })
})
