import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// dokploy.yml builds the web image from repository variables (PROD_* on main, DEV_* on dev).
// This repo is public and a step's `env:` block is printed in the run log, so the step must
// receive only the variables it builds from, each named, and never the whole `vars` context
// as JSON (CM-3). The file is read as text: the checks are on its shape.
const WORKFLOW = readFileSync(
    fileURLToPath(
        new URL('../../../.github/workflows/dokploy.yml', import.meta.url),
    ),
    'utf8',
)

const stepNamed = name => {
    const start = WORKFLOW.indexOf(`- name: ${name}`)
    expect(start, `step "${name}" exists`).toBeGreaterThan(-1)
    const next = WORKFLOW.indexOf('\n      - ', start + 1)
    return WORKFLOW.slice(start, next === -1 ? undefined : next)
}

describe('dokploy.yml hands the build step its variables by name', () => {
    it('never serializes a whole context into a step', () => {
        expect(WORKFLOW).not.toMatch(
            /toJSON\(\s*(vars|secrets|github|env|inputs)\b/,
        )
        expect(WORKFLOW).not.toContain('VARS_JSON')
    })

    it('passes PROD_ and DEV_ copies of exactly the build argument names, each from its own variable', () => {
        const step = stepNamed('Collect the build arguments')
        const names = /NAMES: >-\n([\s\S]*?)\n\s+REF:/
            .exec(step)?.[1]
            .split(/\s+/)
            .filter(Boolean)
        expect(names?.length).toBeGreaterThan(5)

        const mapped = [
            ...step.matchAll(
                /^ {10}((?:PROD|DEV)_[A-Z0-9_]+): \$\{\{ vars\.([A-Z0-9_]+) \}\}$/gm,
            ),
        ].map(([, env, variable]) => [env, variable])

        const expected = ['PROD_', 'DEV_'].flatMap(prefix =>
            names.map(name => [`${prefix}${name}`, `${prefix}${name}`]),
        )
        expect(mapped.sort()).toEqual(expected.sort())
    })

    it('reads them back by name, with a missing variable counting as empty', () => {
        const step = stepNamed('Collect the build arguments')
        expect(step).toContain('var="${prefix}${name}"')
        expect(step).toContain('value="${!var:-}"')
    })

    it('reads no other repository variable in that step', () => {
        const step = stepNamed('Collect the build arguments')
        const others = [...step.matchAll(/vars\.([A-Z0-9_]+)/g)]
            .map(m => m[1])
            .filter(v => !/^(PROD|DEV)_NEXT_PUBLIC_/.test(v))
        expect(others).toEqual([])
    })
})
