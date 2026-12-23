/**
 * Release guards for the Firefox (AMO) submission in
 * .github/workflows/release-extension.yml, `publish_firefox` job. CI-only; no
 * dependencies, so it runs before (and without) a package install.
 *
 *   node scripts/amo-version-guard.mjs identity <unpacked firefox build dir>
 *   node scripts/amo-version-guard.mjs newer    <unpacked firefox build dir>
 *
 * `identity` reads `manifest.json` from the directory that `web-ext sign` is
 * about to package and requires the gecko id in EXPECTED_GECKO_ID and the
 * version in EXPECTED_VERSION. `web-ext sign` creates a NEW add-on for any id
 * AMO does not know, so a wrong id must stop the run before anything is sent;
 * a wrong version means the build is not the one the release guards cleared.
 * Exit 1 on any mismatch.
 *
 * `newer` takes the gecko id and the version from that same manifest and asks
 * the PUBLIC add-on endpoint (`/api/v5/addons/addon/<gecko id>/`, no
 * credentials) for `current_version.version`.
 *
 *   - manifest version GREATER than the listed one -> `newer=true`, exit 0.
 *   - manifest version EQUAL or LOWER             -> `newer=false`, exit 1, with an
 *     `::error::` and a run-summary line saying nothing was submitted. A release
 *     that submits nothing is a failed release, so the run is red instead of a
 *     green run that looks like a submission, and a re-run of a version that is
 *     already public fails here, before the upload.
 *   - anything it cannot verify (no network, a 404, no `current_version`, a
 *     version that is not numeric-dotted)          -> exit 1. It never degrades
 *     to a pass, because "could not check" must not mean "go ahead".
 *
 * A 429 or a 5xx from AMO (and a network error or an unreadable body) is
 * retried, 3 attempts, 2 s then 4 s apart, before the guard gives up; any other
 * 4xx is final.
 *
 * Known blind spot, shared with the Chrome freeze guard in the same workflow: a
 * version that is submitted and still waiting for Mozilla's review is invisible
 * here (the public endpoint keeps reporting the approved one). AMO itself
 * rejects a duplicate version number, so a second submission fails there.
 *
 * Under GitHub Actions `newer` also writes `newer`, `listed`, `manifest` and
 * `addon-id` to $GITHUB_OUTPUT and one line to $GITHUB_STEP_SUMMARY.
 *
 * Covered by tests/amo-version-guard.test.mjs.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DEFAULT_API_BASE = 'https://addons.mozilla.org/api/v5'
const ATTEMPTS = 3

/** `1.2.10` -> [1, 2, 10]. Throws on anything that is not numeric-dotted. */
export function parseVersion(version, label) {
    const parts = String(version).split('.')
    if (!parts.every(part => /^\d+$/.test(part))) {
        throw new Error(
            `${label} version ${JSON.stringify(version)} is not numeric-dotted, so it cannot be compared`,
        )
    }
    return parts.map(Number)
}

/** -1, 0 or 1. Missing trailing parts count as 0, so 1.2 equals 1.2.0. */
export function compareVersions(a, b) {
    const left = parseVersion(a, 'first')
    const right = parseVersion(b, 'second')
    const width = Math.max(left.length, right.length)
    for (let i = 0; i < width; i++) {
        const x = left[i] ?? 0
        const y = right[i] ?? 0
        if (x !== y) return x < y ? -1 : 1
    }
    return 0
}

function readManifest(dir) {
    const file = join(dir, 'manifest.json')
    let manifest
    try {
        manifest = JSON.parse(readFileSync(file, 'utf8'))
    } catch (error) {
        throw new Error(`cannot read ${file}: ${error.message}`)
    }
    return {
        file,
        addonId: manifest.browser_specific_settings?.gecko?.id,
        version: manifest.version,
    }
}

/**
 * The build in `dir` must be the add-on `expectedId` at `expectedVersion`.
 * Returns what it found; throws on any mismatch.
 */
export function checkIdentity(dir, { expectedId, expectedVersion }) {
    if (!expectedId || !expectedVersion) {
        throw new Error(
            'EXPECTED_GECKO_ID and EXPECTED_VERSION must both be set',
        )
    }
    const { file, addonId, version } = readManifest(dir)
    if (addonId !== expectedId) {
        throw new Error(
            `${file} carries gecko id ${JSON.stringify(addonId ?? null)}, not ${JSON.stringify(expectedId)}. Signing it would create a new add-on instead of a new version of the listing. Nothing was submitted`,
        )
    }
    if (version !== expectedVersion) {
        throw new Error(
            `${file} is version ${JSON.stringify(version ?? null)}, but this release is ${JSON.stringify(expectedVersion)}. Nothing was submitted`,
        )
    }
    return { addonId, version }
}

async function fetchListedVersion(addonId, apiBase, fetchFn, retryDelayMs) {
    const url = `${apiBase}/addons/addon/${encodeURIComponent(addonId)}/`
    let lastError
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
        try {
            const response = await fetchFn(url, {
                headers: { Accept: 'application/json' },
                signal: AbortSignal.timeout(30_000),
            })
            if (response.status === 429 || response.status >= 500) {
                throw new Error(`HTTP ${response.status}`)
            }
            if (!response.ok) {
                // A 4xx will not get better by asking again (a 404 means a wrong
                // id, or a delisted add-on whose published version cannot be
                // verified).
                throw Object.assign(
                    new Error(`HTTP ${response.status} from ${url}`),
                    { final: true },
                )
            }
            const body = await response.json()
            const listed = body?.current_version?.version
            if (!listed) {
                throw Object.assign(
                    new Error(
                        `${url} carried no current_version.version: the listing has no approved version, so the published version cannot be verified`,
                    ),
                    { final: true },
                )
            }
            return listed
        } catch (error) {
            lastError = error
            if (error.final || attempt === ATTEMPTS) break
            await new Promise(resolve =>
                setTimeout(resolve, attempt * retryDelayMs),
            )
        }
    }
    throw new Error(
        `could not read the public AMO listing for ${addonId}: ${lastError.message}`,
    )
}

/** Compares the manifest in `dir` with what AMO serves. */
export async function checkAgainstAmo(
    dir,
    { apiBase = DEFAULT_API_BASE, fetchFn = fetch, retryDelayMs = 2000 } = {},
) {
    const { file, addonId, version } = readManifest(dir)
    if (!addonId) {
        throw new Error(`${file} has no browser_specific_settings.gecko.id`)
    }
    if (!version) throw new Error(`${file} has no version`)
    const listed = await fetchListedVersion(
        addonId,
        apiBase,
        fetchFn,
        retryDelayMs,
    )
    return {
        addonId,
        manifest: version,
        listed,
        newer: compareVersions(version, listed) > 0,
    }
}

function setOutput(name, value) {
    if (process.env.GITHUB_OUTPUT) {
        appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`)
    }
}

async function runNewer(dir) {
    const apiBase = process.env.AMO_API_BASE || DEFAULT_API_BASE
    const result = await checkAgainstAmo(dir, { apiBase })
    console.log(
        `${result.addonId}: AMO lists ${result.listed}; manifest is ${result.manifest}`,
    )
    setOutput('newer', String(result.newer))
    setOutput('listed', result.listed)
    setOutput('manifest', result.manifest)
    setOutput('addon-id', result.addonId)
    if (!result.newer) {
        console.log(
            `::error::Firefox was NOT submitted: manifest version ${result.manifest} is not greater than the ${result.listed} already public on AMO. Bump the version and run again.`,
        )
        process.exitCode = 1
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
        const summary = result.newer
            ? `AMO lists \`${result.listed}\`, submitting \`${result.manifest}\`.`
            : `**Nothing was submitted to AMO.** The manifest version \`${result.manifest}\` is not greater than \`${result.listed}\`, which addons.mozilla.org already serves. Bump the version before releasing.`
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n${summary}\n`)
    }
}

function runIdentity(dir) {
    const { addonId, version } = checkIdentity(dir, {
        expectedId: process.env.EXPECTED_GECKO_ID,
        expectedVersion: process.env.EXPECTED_VERSION,
    })
    console.log(`Confirmed: the build to sign is ${addonId} ${version}.`)
}

async function main() {
    const [mode, dir] = process.argv.slice(2)
    if ((mode !== 'identity' && mode !== 'newer') || !dir) {
        console.error(
            'usage: node scripts/amo-version-guard.mjs <identity|newer> <unpacked firefox build dir>',
        )
        process.exitCode = 2
        return
    }
    if (mode === 'identity') runIdentity(dir)
    else await runNewer(dir)
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href
) {
    main().catch(error => {
        console.error(`::error::${error.message}`)
        process.exitCode = 1
    })
}
