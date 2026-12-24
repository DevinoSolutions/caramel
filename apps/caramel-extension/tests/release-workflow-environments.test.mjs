import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EXT_ROOT } from './_entry-modules.mjs'

// release-extension.yml holds the credentials that publish this extension to
// four stores. Every job that reads one names a GitHub Environment, so the
// owner can put reviewers and a branch rule on it; a run from outside the
// default branch is refused before any of those jobs starts; and the third-party
// actions that see a credential are pinned to a commit. This reads the file as
// text: the checks are on its shape, not on what GitHub does with it.
const WORKFLOW = readFileSync(
    join(EXT_ROOT, '..', '..', '.github', 'workflows', 'release-extension.yml'),
    'utf8',
)

// { name -> body } for each job under `jobs:` (two-space keys).
function jobs() {
    const after = WORKFLOW.split(/^jobs:\s*$/m)[1]
    const out = {}
    let current = null
    for (const line of after.split('\n')) {
        const head = /^ {2}([a-z_][a-z0-9_]*):\s*$/.exec(line)
        if (head) {
            current = head[1]
            out[current] = []
        } else if (current) out[current].push(line)
    }
    return Object.fromEntries(
        Object.entries(out).map(([name, lines]) => [name, lines.join('\n')]),
    )
}

const CREDENTIAL = /secrets\.(AMO|CHROME|EDGE|ASC|APPLE)_/
const environmentOf = body => /^ {4}environment:\s*(\S+)\s*$/m.exec(body)?.[1]

describe('release-extension.yml protects the store credentials', () => {
    const all = jobs()

    it('finds the jobs it is about', () => {
        expect(Object.keys(all)).toEqual(
            expect.arrayContaining([
                'source_guard',
                'guard',
                'publish_chrome',
                'publish_firefox',
                'publish_edge',
                'publish_safari',
            ]),
        )
    })

    it('every job that reads a store credential names an environment', () => {
        const bare = Object.entries(all)
            .filter(([, body]) => CREDENTIAL.test(body))
            .filter(([, body]) => !environmentOf(body))
            .map(([name]) => name)
        expect(bare).toEqual([])
    })

    it('uses one environment per store', () => {
        expect(
            Object.fromEntries(
                [
                    'guard',
                    'publish_chrome',
                    'publish_firefox',
                    'publish_edge',
                    'publish_safari',
                ].map(name => [name, environmentOf(all[name])]),
            ),
        ).toEqual({
            guard: 'chrome-release',
            publish_chrome: 'chrome-release',
            publish_firefox: 'amo-release',
            publish_edge: 'edge-release',
            publish_safari: 'apple-release',
        })
    })

    it('the source guard holds no credential and runs before everything else', () => {
        expect(CREDENTIAL.test(all.source_guard)).toBe(false)
        expect(environmentOf(all.source_guard)).toBeUndefined()
        expect(all.guard).toMatch(/^ {4}needs:\s*source_guard\s*$/m)
        // Every other job reaches the guard, so none starts without it.
        for (const name of [
            'package',
            'publish_chrome',
            'publish_firefox',
            'publish_edge',
            'publish_safari',
        ])
            expect(all[name], name).toMatch(/needs:.*\bguard\b/)
    })

    it('the source guard refuses a branch other than the default one, and a tag off it', () => {
        expect(all.source_guard).toContain(
            'github.event.repository.default_branch',
        )
        expect(all.source_guard).toMatch(/refs\/heads\/\$\{DEFAULT_BRANCH\}/)
        expect(all.source_guard).toMatch(
            /compare\/\$\{DEFAULT_BRANCH\}\.\.\.\$\{SHA\}/,
        )
        expect(all.source_guard).toMatch(/identical \| behind\)/)
    })

    it('the actions that see a store credential, or build what is shipped, are pinned to a commit', () => {
        const pinned = /uses:\s*(\S+)@([0-9a-f]{40})\s+#\s*v\d/
        for (const action of [
            'mnao305/chrome-extension-upload',
            'pnpm/action-setup',
            'maxim-lobanov/setup-xcode',
            'wdzeng/edge-addon',
        ]) {
            const uses = WORKFLOW.split('\n').filter(l =>
                l.includes(`uses: ${action}@`),
            )
            expect(uses.length, action).toBeGreaterThan(0)
            for (const line of uses) expect(line, action).toMatch(pinned)
        }
    })
})
