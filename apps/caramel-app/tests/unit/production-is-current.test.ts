import { describe, expect, it } from 'vitest'
import {
    judge,
    report,
} from '../../../../.github/workflows/scripts/production-is-current.mjs'

// The decision behind .github/workflows/watch-production-is-current.yml: is
// production behind main for too long, and is the newest release blocked,
// waiting or failed? The first case is the real one of 2026-12-22 (three merged
// releases nobody saw were stuck), with its real times and answers. Pure
// function, no network; every other commit below is a MOCK.
const LIVE = 'a51cd83dbf9a0ccd95d6425b36f00f11479380df'
const FIRST = '1'.repeat(40)
const SECOND = '2'.repeat(40)
const HEAD = '3'.repeat(40)

type Release = Parameters<typeof judge>[0]['releases'][number]
const MOCK_release = (
    sha: string,
    createdAt: string,
    ...answers: [state: string, text: string][]
): Release => ({
    sha,
    createdAt,
    answers: answers.map(([state, text]) => ({ state, at: createdAt, text })),
})

const SUPERSEDED: [string, string] = [
    'inactive',
    'Superseded by a newer deployment; Dokploy deployed the newest only',
]
const SERVED = MOCK_release(
    LIVE,
    '2026-12-20T02:58:03Z',
    ['success', 'Deployed by Dokploy'],
    ['in_progress', 'Dokploy accepted the deployment'],
)

const ask = (over: Partial<Parameters<typeof judge>[0]> = {}) =>
    judge({
        live: LIVE,
        head: HEAD,
        headAt: '2026-12-23T04:01:00Z',
        compare: 'ahead',
        releases: [
            MOCK_release(HEAD, '2026-12-23T04:03:50Z'),
            MOCK_release(SECOND, '2026-12-22T05:03:08Z', SUPERSEDED),
            MOCK_release(FIRST, '2026-12-22T04:47:06Z', SUPERSEDED),
            SERVED,
        ],
        now: Date.parse('2026-12-23T04:47:06Z'),
        graceHours: 2,
        ...over,
    })

const newest = (...answers: [string, string][]) => [
    MOCK_release(HEAD, '2026-12-23T01:00:00Z', ...answers),
    SERVED,
]

describe('production behind main', () => {
    it('reports 2026-12-22 as blocked, counted from the first stuck release and not from the newest merge', () => {
        const verdict = ask()
        expect(verdict).toMatchObject({
            state: 'behind',
            kind: 'blocked',
            sinceHours: 24,
            release: HEAD,
        })
        expect(report(verdict, LIVE)).toContain(
            '**blocked**: release 3333333 is not live, production serves a51cd83.',
        )
        expect(report(verdict, LIVE)).toContain('Waiting for 24 hours.')
    })

    it('tells an accepted release that never finished apart from a blocked one', () => {
        const verdict = ask({
            releases: newest([
                'in_progress',
                'Dokploy accepted the deployment',
            ]),
        })
        expect(verdict.kind).toBe('waiting')
        expect(verdict.why).toContain('Dokploy accepted the deployment')
    })

    it('gives the platform\u2019s own words when a release failed', () => {
        const verdict = ask({
            releases: newest(['failure', 'MOCK image could not be pulled']),
        })
        expect(verdict.kind).toBe('failed')
        expect(verdict.why).toContain('MOCK image could not be pulled')
    })

    it('does not believe "deployed" while the site serves another commit', () => {
        const verdict = ask({
            releases: newest(['success', 'Deployed by Dokploy']),
        })
        expect(verdict.kind).toBe('failed')
        expect(verdict.why).toContain('the site serves a51cd83')
    })

    it('reports a merge that never became a release, counted from the merge', () => {
        const verdict = ask({
            releases: [SERVED],
            headAt: '2026-12-23T01:47:06Z',
        })
        expect(verdict).toMatchObject({ kind: 'failed', sinceHours: 3 })
        expect(verdict.why).toContain('no release was published')
    })

    it('says so when production serves a commit main does not contain', () => {
        expect(ask({ compare: 'diverged' }).kind).toBe('not on main')
    })
})

describe('nothing to report', () => {
    it('is quiet when production serves the newest commit', () => {
        expect(ask({ live: HEAD, compare: 'identical' })).toEqual({
            state: 'current',
        })
    })

    it('is quiet inside the two hours a normal release may take', () => {
        const releases = [MOCK_release(HEAD, '2026-12-23T03:00:00Z'), SERVED]
        expect(ask({ releases }).state).toBe('recent')
        expect(
            ask({ releases, now: Date.parse('2026-12-23T05:00:00Z') }).state,
        ).toBe('behind')
    })
})
