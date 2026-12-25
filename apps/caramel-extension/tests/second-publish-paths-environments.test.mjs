import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EXT_ROOT } from './_entry-modules.mjs'

// release-apple-app.yml (tags apple-v*) and submit-extension-chrome.yml are
// second ways to reach the same stores as release-extension.yml. Like it, every
// job that reads a store credential names a GitHub Environment, and a source
// guard that holds no credential runs first. Shape checks on the YAML text only.
const read = name =>
    readFileSync(
        join(EXT_ROOT, '..', '..', '.github', 'workflows', name),
        'utf8',
    )

function jobsOf(text) {
    const after = text.split(/^jobs:\s*$/m)[1]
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
const environmentOf = body => /^ {4}environment:\s*(.+?)\s*$/m.exec(body)?.[1]

describe.each([
    ['submit-extension-chrome.yml', 'submit', 'chrome-release'],
    ['release-apple-app.yml', 'apple', 'apple-release'],
])('%s', (file, jobName, environment) => {
    const text = read(file)
    const all = jobsOf(text)

    it('names its environment on the job that holds the credential', () => {
        expect(environmentOf(all[jobName])).toContain(environment)
    })

    it('has no job that reads a credential without an environment', () => {
        const bare = Object.entries(all)
            .filter(([, body]) => CREDENTIAL.test(body))
            .filter(([, body]) => !environmentOf(body))
            .map(([name]) => name)
        expect(bare).toEqual([])
    })

    it('reads no credential at workflow level, where no environment applies', () => {
        const top = text.split(/^jobs:\s*$/m)[0]
        expect(CREDENTIAL.test(top.replace(/^\s*#.*$/gm, ''))).toBe(false)
    })

    it('runs a source guard first that holds no credential', () => {
        expect(CREDENTIAL.test(all.source_guard)).toBe(false)
        expect(environmentOf(all.source_guard)).toBeUndefined()
        expect(all[jobName]).toMatch(/^ {4}needs:\s*source_guard\s*$/m)
        expect(all.source_guard).toContain(
            'github.event.repository.default_branch',
        )
        expect(all.source_guard).toMatch(/refs\/heads\/\$\{DEFAULT_BRANCH\}/)
        expect(all.source_guard).toMatch(
            /compare\/\$\{DEFAULT_BRANCH\}\.\.\.\$\{SHA\}/,
        )
        expect(all.source_guard).toMatch(/identical \| behind\)/)
    })
})

describe('release-apple-app.yml keeps pull requests free of the guard and the environment', () => {
    const all = jobsOf(read('release-apple-app.yml'))

    it('skips the source guard on a pull request', () => {
        expect(all.source_guard).toMatch(
            /^ {4}if:\s*github\.event_name != 'pull_request'\s*$/m,
        )
    })

    it('uses the environment only when the run is not a pull request', () => {
        expect(environmentOf(all.apple)).toMatch(
            /github\.event_name != 'pull_request' && 'apple-release'/,
        )
        expect(all.apple).toMatch(
            /github\.event_name == 'pull_request' \|\| needs\.source_guard\.result == 'success'/,
        )
    })
})
