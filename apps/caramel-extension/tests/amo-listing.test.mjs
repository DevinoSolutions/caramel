// @vitest-environment node
import { createServer } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import {
    LISTING_COMMENT,
    LISTING_TAGS,
    setListing,
} from '../scripts/amo-listing.mjs'

// A stand-in for AMO that keeps one listing and everything that was sent to it.
const servers = []
afterEach(async () => {
    for (const server of servers.splice(0))
        await new Promise(resolve => server.close(resolve))
})

async function fakeAmo({
    tags = [],
    developer_comments = null,
    ignores = false,
} = {}) {
    const state = { name: 'Caramel', tags, developer_comments, sent: [] }
    const server = createServer(async (request, response) => {
        const chunks = []
        for await (const chunk of request) chunks.push(chunk)
        const send = value => response.end(JSON.stringify(value))
        if (request.url === '/addons/tags/')
            return send(['coupon', 'privacy', 'shopping'])
        if (request.method === 'PATCH') {
            const body = JSON.parse(Buffer.concat(chunks).toString())
            state.sent.push(body)
            if (!ignores) Object.assign(state, body)
        }
        // Links come back wrapped, as the real store does it.
        const text = state.developer_comments?.['en-CA']?.replace(
            /https:\S+/,
            url =>
                `<a href="https://outgoing.test/x" rel="nofollow">${url}</a>`,
        )
        return send({
            name: state.name,
            tags: state.tags,
            developer_comments: text ? { 'en-CA': text } : null,
        })
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    servers.push(server)
    return { state, apiBase: `http://127.0.0.1:${server.address().port}` }
}

const run = (apiBase, over = {}) =>
    setListing({
        issuer: 'user:1:1',
        secret: 'fake-secret',
        apply: true,
        apiBase,
        log: () => {},
        ...over,
    })

describe('setting the tags and the comment of the Firefox listing', () => {
    it('sends the two and nothing else', async () => {
        const { state, apiBase } = await fakeAmo()
        await expect(run(apiBase)).resolves.toMatchObject({ applied: true })
        expect(state.sent).toEqual([
            {
                tags: LISTING_TAGS,
                developer_comments: { 'en-CA': LISTING_COMMENT },
            },
        ])
    })

    it('sends nothing in a dry run or when both are there already', async () => {
        const empty = await fakeAmo()
        await run(empty.apiBase, { apply: false })
        const set = await fakeAmo({
            tags: ['shopping', 'coupon'],
            developer_comments: { 'en-CA': LISTING_COMMENT },
        })
        await run(set.apiBase)
        expect([...empty.state.sent, ...set.state.sent]).toEqual([])
    })

    it('stops before sending a tag the store does not have', async () => {
        const { state, apiBase } = await fakeAmo()
        await expect(run(apiBase, { tags: ['honey'] })).rejects.toThrow(
            'no such tag: honey',
        )
        expect(state.sent).toEqual([])
    })

    it('fails when the listing does not show them afterwards', async () => {
        const { apiBase } = await fakeAmo({ ignores: true })
        await expect(run(apiBase)).rejects.toThrow('The listing shows:')
    })
})
