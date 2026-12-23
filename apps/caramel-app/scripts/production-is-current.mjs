#!/usr/bin/env node
// Says when production has not followed `main` for too long, and why
// (watch-production-is-current.yml). Born 2026-12-23: three merged releases sat
// undeployed for a day and nothing said so. The build was green, the release was
// published, and the deploy platform was holding it.
//
// It reads only public facts: what the site serves (/api/version), the release
// records on GitHub (Deployments with task `dokploy:<key>`) and what the
// platform answered on them. An accepted release is answered within seconds, so
// the answer, or its absence, tells the three cases apart:
//   blocked  no answer at all: the platform is holding the release
//   waiting  accepted, but not finished
//   failed   the platform reported an error, or says "deployed" while the site
//            serves something else
//
// It lives in the app, not in .github: the site's image build type-checks the
// tests and holds only the app's own folder.
//
// Usage: node production-is-current.mjs   (env: see main() below)
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const HOUR = 3_600_000
const short = sha => sha.slice(0, 7)

/**
 * @param {object} facts
 * @param {string} facts.live          the commit the site serves
 * @param {string} facts.head          the newest commit on main
 * @param {string} facts.headAt        when that commit landed (ISO)
 * @param {string} facts.compare       GitHub's compare status of live...main
 * @param {{sha: string, createdAt: string, answers: {state: string, at: string, text: string}[]}[]} facts.releases
 *        newest first; `answers` newest first
 * @param {number} facts.now           ms since epoch
 * @param {number} facts.graceHours
 * @returns {{state: 'current'|'recent'|'behind', kind?: string, why?: string, sinceHours?: number, release?: string}}
 */
export function judge({
    live,
    head,
    headAt,
    compare,
    releases,
    now,
    graceHours,
}) {
    if (live === head || compare === 'identical') return { state: 'current' }

    // How long users have been waiting: since the oldest release that came
    // after the one being served, so a new merge never restarts the clock.
    const at = releases.findIndex(r => r.sha === live)
    const newer = at === -1 ? releases : releases.slice(0, at)
    const since = newer.length > 0 ? newer[newer.length - 1].createdAt : headAt
    const sinceHours = (now - Date.parse(since)) / HOUR
    if (sinceHours < graceHours) return { state: 'recent', sinceHours }

    const newest = newer[0]
    const behind = { state: 'behind', sinceHours, release: newest?.sha ?? head }
    if (compare === 'diverged' || compare === 'behind') {
        return {
            ...behind,
            kind: 'not on main',
            why: 'production serves a commit that main does not contain (a rollback, or a deploy from another branch)',
        }
    }
    if (!newest) {
        return {
            ...behind,
            kind: 'failed',
            why: 'no release was published for main: look at the "Dokploy" workflow run of this commit',
        }
    }
    const answer = newest.answers[0]
    if (!answer) {
        return {
            ...behind,
            kind: 'blocked',
            why: `the deploy platform never answered release ${short(newest.sha)}: it is holding it. The reason is on the service's General tab there. An old block stays until somebody with admin rights presses "Check now" there; a newer release does not lift it`,
        }
    }
    if (['queued', 'pending', 'in_progress'].includes(answer.state)) {
        return {
            ...behind,
            kind: 'waiting',
            why: `release ${short(newest.sha)} was accepted but never finished ("${answer.text}")`,
        }
    }
    if (answer.state === 'success') {
        return {
            ...behind,
            kind: 'failed',
            why: `release ${short(newest.sha)} is reported as deployed, but the site serves ${short(live)}`,
        }
    }
    return {
        ...behind,
        kind: 'failed',
        why: `release ${short(newest.sha)} ended as "${answer.state}": ${answer.text || 'no reason given'}`,
    }
}

/** What the tracking issue says; the first line alone decides whether it is news. */
export function report(verdict, live) {
    return [
        `**${verdict.kind}**: release ${short(verdict.release)} is not live, production serves ${short(live)}.`,
        '',
        `Why: ${verdict.why}.`,
        `Waiting for ${Math.floor(verdict.sinceHours)} hours.`,
    ].join('\n')
}

async function getJson(url, headers = {}) {
    for (let attempt = 1; ; attempt++) {
        try {
            const res = await fetch(url, {
                headers,
                signal: AbortSignal.timeout(30_000),
            })
            if (!res.ok) throw new Error(`${url} answered ${res.status}`)
            return await res.json()
        } catch (error) {
            if (attempt === 3) throw error
            await new Promise(done => setTimeout(done, attempt * 5_000))
        }
    }
}

async function main() {
    const { SITE, TASK, GITHUB_REPOSITORY, GITHUB_TOKEN, GRACE_HOURS } =
        process.env
    const api = path =>
        getJson(`https://api.github.com/repos/${GITHUB_REPOSITORY}${path}`, {
            authorization: `Bearer ${GITHUB_TOKEN}`,
            accept: 'application/vnd.github+json',
        })
    // A site that cannot be asked fails the run: uptime monitoring owns "down",
    // and "I could not look" must never read as "current".
    const live = (await getJson(`${SITE}/api/version`)).sha
    if (!/^[0-9a-f]{40}$/.test(live ?? ''))
        throw new Error('the site reported no commit')

    const head = await api('/commits/main')
    const compare = await api(`/compare/${live}...${head.sha}`)
    const deployments = await api(
        `/deployments?task=${encodeURIComponent(TASK)}&per_page=30`,
    )
    const releases = await Promise.all(
        deployments.map(async d => ({
            sha: d.sha,
            createdAt: d.created_at,
            answers: (
                await api(`/deployments/${d.id}/statuses?per_page=10`)
            ).map(s => ({
                state: s.state,
                at: s.created_at,
                text: s.description ?? '',
            })),
        })),
    )
    const verdict = judge({
        live,
        head: head.sha,
        headAt: head.commit.committer.date,
        compare: compare.status,
        releases,
        now: Date.now(),
        graceHours: Number(GRACE_HOURS),
    })
    const text = verdict.state === 'behind' ? report(verdict, live) : ''
    console.log(verdict.state, text)
    if (process.env.GITHUB_OUTPUT) {
        appendFileSync(
            process.env.GITHUB_OUTPUT,
            `state=${verdict.state}\nreport<<EOF_REPORT\n${text}\nEOF_REPORT\n`,
        )
    }
}

if (
    process.argv[1] &&
    import.meta.url === pathToFileURL(process.argv[1]).href
) {
    await main()
}
