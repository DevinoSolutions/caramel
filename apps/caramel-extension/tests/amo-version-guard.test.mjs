// @vitest-environment node
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
    checkAgainstAmo,
    checkIdentity,
    compareVersions,
    parseVersion,
} from '../scripts/amo-version-guard.mjs'
import { EXT_ROOT } from './_entry-modules.mjs'

// The AMO release guards used by release-extension.yml's publish_firefox job.
// Every refusal here is a red job with nothing submitted, so each "cannot
// verify" path is pinned to throw rather than to pass.

const GECKO_ID = 'caramel@devino.ca'
const dirs = []

function buildDir(manifest) {
    const dir = mkdtempSync(join(tmpdir(), 'amo-guard-'))
    dirs.push(dir)
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
    return dir
}

function firefoxManifest(version = '1.4.46', id = GECKO_ID) {
    return {
        manifest_version: 3,
        name: 'Caramel',
        version,
        ...(id ? { browser_specific_settings: { gecko: { id } } } : {}),
    }
}

function response(status, body) {
    return {
        status,
        ok: status >= 200 && status < 300,
        json: async () => {
            if (body instanceof Error) throw body
            return body
        },
    }
}

/** A fetch that answers from a queue and records every URL asked. */
function fakeFetch(...answers) {
    const urls = []
    const fetchFn = async url => {
        urls.push(url)
        const answer = answers.shift()
        if (answer instanceof Error) throw answer
        return answer
    }
    return { fetchFn, urls }
}

afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true })
})

describe('compareVersions', () => {
    it('orders numeric-dotted versions numerically, not as text', () => {
        expect(compareVersions('1.4.46', '1.4.45')).toBe(1)
        expect(compareVersions('1.4.9', '1.4.45')).toBe(-1)
        expect(compareVersions('1.10.0', '1.9.0')).toBe(1)
        expect(compareVersions('1.4.45', '1.4.45')).toBe(0)
    })

    it('counts missing trailing parts as zero', () => {
        expect(compareVersions('1.2', '1.2.0')).toBe(0)
        expect(compareVersions('1.2.1', '1.2')).toBe(1)
    })

    it('refuses anything that is not numeric-dotted', () => {
        expect(() => parseVersion('1.4.46-beta', 'x')).toThrow(
            /not numeric-dotted/,
        )
        expect(() => compareVersions('1.4.46', '1.4.45rc1')).toThrow(
            /not numeric-dotted/,
        )
        expect(() => parseVersion('', 'x')).toThrow(/not numeric-dotted/)
    })
})

describe('checkIdentity', () => {
    const expected = { expectedId: GECKO_ID, expectedVersion: '1.4.46' }

    it('accepts the right id at the right version', () => {
        expect(checkIdentity(buildDir(firefoxManifest()), expected)).toEqual({
            addonId: GECKO_ID,
            version: '1.4.46',
        })
    })

    it('refuses another gecko id, which web-ext sign would turn into a new add-on', () => {
        const dir = buildDir(firefoxManifest('1.4.46', 'other@devino.ca'))
        expect(() => checkIdentity(dir, expected)).toThrow(
            /not "caramel@devino.ca".*new add-on/s,
        )
    })

    it('refuses a manifest with no gecko id at all', () => {
        const dir = buildDir(firefoxManifest('1.4.46', null))
        expect(() => checkIdentity(dir, expected)).toThrow(/gecko id null/)
    })

    it('refuses a version other than the released one', () => {
        const dir = buildDir(firefoxManifest('1.4.45'))
        expect(() => checkIdentity(dir, expected)).toThrow(
            /is version "1.4.45", but this release is "1.4.46"/,
        )
    })

    it('refuses to run without both expectations', () => {
        const dir = buildDir(firefoxManifest())
        expect(() => checkIdentity(dir, { expectedId: GECKO_ID })).toThrow(
            /must both be set/,
        )
    })

    it('refuses a directory with no readable manifest', () => {
        const dir = mkdtempSync(join(tmpdir(), 'amo-guard-'))
        dirs.push(dir)
        expect(() => checkIdentity(dir, expected)).toThrow(/cannot read/)
    })
})

describe('checkAgainstAmo', () => {
    const listed = version => response(200, { current_version: { version } })
    const withAnswers = (...answers) => {
        const fake = fakeFetch(...answers)
        return {
            fake,
            options: {
                apiBase: 'https://amo.test/api/v5',
                fetchFn: fake.fetchFn,
                retryDelayMs: 0,
            },
        }
    }

    it('asks the public endpoint for the manifest gecko id and reports a newer version', async () => {
        const { fake, options } = withAnswers(listed('1.4.45'))
        const result = await checkAgainstAmo(
            buildDir(firefoxManifest()),
            options,
        )
        expect(result).toEqual({
            addonId: GECKO_ID,
            manifest: '1.4.46',
            listed: '1.4.45',
            newer: true,
        })
        expect(fake.urls).toEqual([
            'https://amo.test/api/v5/addons/addon/caramel%40devino.ca/',
        ])
    })

    it('reports an equal or lower version as not newer', async () => {
        for (const publicVersion of ['1.4.46', '1.4.47']) {
            const { options } = withAnswers(listed(publicVersion))
            const result = await checkAgainstAmo(
                buildDir(firefoxManifest()),
                options,
            )
            expect(result.newer).toBe(false)
        }
    })

    it('gives up after three attempts at a 429, a 5xx and a network error', async () => {
        const { fake, options } = withAnswers(
            response(429, {}),
            response(503, {}),
            new TypeError('fetch failed'),
        )
        await expect(
            checkAgainstAmo(buildDir(firefoxManifest()), options),
        ).rejects.toThrow(/could not read the public AMO listing/)
        expect(fake.urls).toHaveLength(3)
    })

    it('recovers from a 429 and an unreadable 200 when the third try is good', async () => {
        const { fake, options } = withAnswers(
            response(429, {}),
            response(200, new SyntaxError('<html>')),
            listed('1.4.45'),
        )
        const result = await checkAgainstAmo(
            buildDir(firefoxManifest()),
            options,
        )
        expect(result.newer).toBe(true)
        expect(fake.urls).toHaveLength(3)
    })

    it('does not retry a 404, which is final', async () => {
        const { fake, options } = withAnswers(response(404, {}))
        await expect(
            checkAgainstAmo(buildDir(firefoxManifest()), options),
        ).rejects.toThrow(/HTTP 404/)
        expect(fake.urls).toHaveLength(1)
    })

    it('fails when the listing has no approved version', async () => {
        for (const body of [{ current_version: null }, {}]) {
            const { options } = withAnswers(response(200, body))
            await expect(
                checkAgainstAmo(buildDir(firefoxManifest()), options),
            ).rejects.toThrow(/no current_version\.version/)
        }
    })

    it('fails on a listed version it cannot compare', async () => {
        const { options } = withAnswers(listed('1.4.45-pre'))
        await expect(
            checkAgainstAmo(buildDir(firefoxManifest()), options),
        ).rejects.toThrow(/not numeric-dotted/)
    })

    it('fails on a manifest with no gecko id or no version, before any request', async () => {
        const { fake, options } = withAnswers()
        await expect(
            checkAgainstAmo(buildDir(firefoxManifest('1.4.46', null)), options),
        ).rejects.toThrow(/no browser_specific_settings\.gecko\.id/)
        const noVersion = firefoxManifest()
        delete noVersion.version
        await expect(
            checkAgainstAmo(buildDir(noVersion), options),
        ).rejects.toThrow(/has no version/)
        expect(fake.urls).toHaveLength(0)
    })
})

const execFileAsync = promisify(execFile)
const SCRIPT = join(EXT_ROOT, 'scripts/amo-version-guard.mjs')

/** Runs the guard as the workflow does; resolves with the exit code and output. */
async function runGuard(args, env = {}) {
    try {
        const { stdout, stderr } = await execFileAsync(
            process.execPath,
            [SCRIPT, ...args],
            { env: { PATH: process.env.PATH, ...env } },
        )
        return { code: 0, stdout, stderr }
    } catch (error) {
        return {
            code: error.code,
            stdout: error.stdout ?? '',
            stderr: error.stderr ?? '',
        }
    }
}

describe('the command line (exit codes the workflow relies on)', () => {
    it('prints usage and exits 2 without a mode and a directory', async () => {
        const result = await runGuard([])
        expect(result.code).toBe(2)
        expect(result.stderr).toMatch(/usage:/)
        expect((await runGuard(['bogus', '.'])).code).toBe(2)
        expect((await runGuard(['newer'])).code).toBe(2)
    })

    it('identity exits 0 for the right build and 1 for the wrong one', async () => {
        const expectations = {
            EXPECTED_GECKO_ID: GECKO_ID,
            EXPECTED_VERSION: '1.4.46',
        }
        const good = await runGuard(
            ['identity', buildDir(firefoxManifest())],
            expectations,
        )
        expect(good.code).toBe(0)
        expect(good.stdout).toMatch(/Confirmed/)

        const bad = await runGuard(
            ['identity', buildDir(firefoxManifest('1.4.45'))],
            expectations,
        )
        expect(bad.code).toBe(1)
        expect(bad.stderr).toMatch(/::error::/)
    })

    it('newer exits 1 with nothing submitted when AMO cannot be reached', async () => {
        // Port 9 (discard) on loopback is closed: every attempt is refused, and
        // the 2 s + 4 s retry back-off runs out before the guard gives up.
        const result = await runGuard(['newer', buildDir(firefoxManifest())], {
            AMO_API_BASE: 'http://127.0.0.1:9/api/v5',
        })
        expect(result.code).toBe(1)
        expect(result.stderr).toMatch(/::error::.*could not read/)
    }, 30_000)

    describe('against a local fake AMO that lists 1.4.45', () => {
        let server
        let apiBase
        const scratch = mkdtempSync(join(tmpdir(), 'amo-guard-out-'))

        beforeAll(async () => {
            server = createServer((request, reply) => {
                reply.setHeader('content-type', 'application/json')
                reply.end(
                    JSON.stringify({ current_version: { version: '1.4.45' } }),
                )
            })
            await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
            apiBase = `http://127.0.0.1:${server.address().port}/api/v5`
        })

        afterAll(async () => {
            await new Promise(resolve => server.close(resolve))
            rmSync(scratch, { recursive: true })
        })

        const runNewer = async version => {
            const summary = join(scratch, `summary-${version}.md`)
            const output = join(scratch, `output-${version}.txt`)
            const result = await runGuard(
                ['newer', buildDir(firefoxManifest(version))],
                {
                    AMO_API_BASE: apiBase,
                    GITHUB_STEP_SUMMARY: summary,
                    GITHUB_OUTPUT: output,
                },
            )
            return { ...result, summary, output }
        }

        it('exits 0 and outputs newer=true for a greater version', async () => {
            const result = await runNewer('1.4.46')
            expect(result.code).toBe(0)
            expect(readFileSync(result.output, 'utf8')).toContain('newer=true')
            expect(readFileSync(result.summary, 'utf8')).toMatch(
                /submitting `1\.4\.46`/,
            )
        })

        it('exits 1, says nothing was submitted, for an equal version', async () => {
            const result = await runNewer('1.4.45')
            expect(result.code).toBe(1)
            expect(result.stdout).toMatch(/Firefox was NOT submitted/)
            expect(readFileSync(result.summary, 'utf8')).toMatch(
                /Nothing was submitted to AMO/,
            )
            expect(readFileSync(result.output, 'utf8')).toContain('newer=false')
        })

        it('exits 1 for a lower version', async () => {
            expect((await runNewer('1.4.44')).code).toBe(1)
        })
    })
})
