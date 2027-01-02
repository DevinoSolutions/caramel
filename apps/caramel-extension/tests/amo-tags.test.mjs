// @vitest-environment node
import { createServer } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { LISTING_TAGS, setTags } from '../scripts/amo-tags.mjs'

// A stand-in for AMO that keeps one listing and everything that was sent to it.
const servers = []
afterEach(async () => {
    for (const server of servers.splice(0))
        await new Promise(resolve => server.close(resolve))
})

async function fakeAmo({ tags = [], ignores = false } = {}) {
    const state = { name: 'Caramel', tags, sent: [] }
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
        return send({ name: state.name, tags: state.tags })
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    servers.push(server)
    return { state, apiBase: `http://127.0.0.1:${server.address().port}` }
}

const run = (apiBase, over = {}) =>
    setTags({
        issuer: 'user:1:1',
        secret: 'fake-secret',
        apply: true,
        apiBase,
        log: () => {},
        ...over,
    })

describe('setting the tags of the Firefox listing', () => {
    it('sends the tags and nothing else', async () => {
        const { state, apiBase } = await fakeAmo()
        await expect(run(apiBase)).resolves.toMatchObject({ applied: true })
        expect(state.sent).toEqual([{ tags: LISTING_TAGS }])
    })

    it('sends nothing in a dry run or when the tags are there already', async () => {
        const empty = await fakeAmo()
        await run(empty.apiBase, { apply: false })
        const set = await fakeAmo({ tags: ['shopping', 'coupon'] })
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

    it('fails when the listing does not show the tags afterwards', async () => {
        const { apiBase } = await fakeAmo({ ignores: true })
        await expect(run(apiBase)).rejects.toThrow('The listing shows: none')
    })
})
