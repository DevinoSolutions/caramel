// @vitest-environment node
import { createHmac } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
    readPictures,
    replacePreviews,
    signToken,
} from '../scripts/amo-previews.mjs'

// A stand-in for AMO's previews API that keeps a real list, so every test looks
// at what a visitor of the listing would see afterwards.
const servers = []
const dirs = []
afterEach(async () => {
    for (const server of servers.splice(0))
        await new Promise(resolve => server.close(resolve))
    for (const dir of dirs.splice(0))
        rmSync(dir, { recursive: true, force: true })
})

const SECRET = 'fake-secret'

async function fakeAmo({
    failUpload,
    failDelete,
    throttleOnce,
    wipesCaptions = 0,
} = {}) {
    const state = {
        default_locale: 'en-CA',
        previews: [
            { id: 1, position: 0, caption: null },
            { id: 2, position: 1, caption: null },
        ],
        fewest: 2,
        writes: 0,
    }
    let next = 10
    let uploads = 0
    let wipes = wipesCaptions
    let throttled = !throttleOnce
    const server = createServer(async (request, response) => {
        const chunks = []
        for await (const chunk of request) chunks.push(chunk)
        const body = Buffer.concat(chunks).toString('latin1')
        const send = (status, value, headers = {}) => {
            state.fewest = Math.min(state.fewest, state.previews.length)
            response.writeHead(status, headers)
            response.end(value === undefined ? '' : JSON.stringify(value))
        }
        const [head, payload, signature] = (request.headers.authorization ?? '')
            .replace('JWT ', '')
            .split('.')
        const expected = createHmac('sha256', SECRET)
            .update(`${head}.${payload}`)
            .digest('base64url')
        if (signature !== expected) return send(401, { detail: 'bad token' })
        if (request.method === 'GET') {
            // Captions that are gone again when they are read back.
            if (wipes > 0 && state.previews.some(item => item.caption)) {
                wipes--
                for (const item of state.previews) item.caption = null
            }
            // Like AMO: without a caption in US English a visitor gets none,
            // whatever other languages are stored.
            return send(200, {
                ...state,
                previews: state.previews.map(item => ({
                    ...item,
                    caption: item.caption?.['en-US'] ? item.caption : null,
                })),
            })
        }
        if (!throttled) {
            throttled = true
            return send(429, { detail: 'slow down' }, { 'Retry-After': '1' })
        }
        state.writes++
        const id = Number(request.url.match(/previews\/(\d+)\/$/)?.[1])
        if (request.method === 'POST') {
            if (++uploads === failUpload) return send(400, { image: 'bad' })
            const position = Number(
                body.match(/name="position"\r\n\r\n(\d+)/)[1],
            )
            state.previews.push({ id: next, position, caption: null })
            return send(201, { id: next++ })
        }
        if (request.method === 'PATCH') {
            const preview = state.previews.find(item => item.id === id)
            Object.assign(preview, JSON.parse(body))
            return send(200, preview)
        }
        if (id === failDelete) return send(500, { detail: 'no' })
        state.previews = state.previews.filter(item => item.id !== id)
        return send(204)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    servers.push(server)
    return { state, apiBase: `http://127.0.0.1:${server.address().port}` }
}

const pictures = ['a', 'b', 'c'].map(name => ({
    name: `${name}.png`,
    caption: `Caption ${name}`,
    bytes: Buffer.from(name),
}))
const run = (apiBase, over = {}) =>
    replacePreviews({
        pictures,
        issuer: 'user:1:1',
        secret: SECRET,
        apply: true,
        apiBase,
        log: () => {},
        sleep: async () => {},
        ...over,
    })

describe('replacing the pictures of the Firefox listing', () => {
    it('writes a caption again when it is gone on the read-back', async () => {
        const { state, apiBase } = await fakeAmo({ wipesCaptions: 2 })
        await run(apiBase)
        expect(state.previews.map(item => item.caption?.['en-CA'])).toEqual([
            'Caption a',
            'Caption b',
            'Caption c',
        ])
    })

    it('writes every caption in US English too, the one AMO shows abroad', async () => {
        const { state, apiBase } = await fakeAmo()
        await run(apiBase)
        for (const { caption } of state.previews)
            expect(caption['en-US']).toBe(caption['en-CA'])
    })

    it('keeps the old pictures when the captions never stay', async () => {
        const { state, apiBase } = await fakeAmo({ wipesCaptions: 99 })
        await expect(run(apiBase)).rejects.toThrow(/does not keep the captions/)
        expect(state.previews.map(item => item.id)).toEqual([1, 2])
    })

    it('gives the pictures already online their captions, in order, and uploads nothing', async () => {
        const { state, apiBase } = await fakeAmo()
        const two = pictures.slice(0, 2)
        await run(apiBase, {
            pictures: two,
            apply: false,
            captionsOnly: true,
        })
        expect(
            state.previews.map(item => [item.id, item.caption['en-CA']]),
        ).toEqual([
            [1, 'Caption a'],
            [2, 'Caption b'],
        ])
    })

    it('sends no caption when the listing has another number of pictures', async () => {
        const { state, apiBase } = await fakeAmo()
        await expect(
            run(apiBase, { apply: false, captionsOnly: true }),
        ).rejects.toThrow(/Nothing was sent/)
        expect(state.writes).toBe(0)
    })

    it('shows exactly the new pictures, in order and with captions, and is never empty on the way', async () => {
        const { state, apiBase } = await fakeAmo()
        await run(apiBase)
        expect(state.previews.map(item => item.caption['en-CA'])).toEqual([
            'Caption a',
            'Caption b',
            'Caption c',
        ])
        expect(state.fewest).toBeGreaterThanOrEqual(2)
    })

    it('sends nothing without --apply', async () => {
        const { state, apiBase } = await fakeAmo()
        await run(apiBase, { apply: false })
        expect(state.writes).toBe(0)
        expect(state.previews.map(item => item.id)).toEqual([1, 2])
    })

    it('leaves the old pictures as they were when an upload is refused', async () => {
        const { state, apiBase } = await fakeAmo({ failUpload: 3 })
        await expect(run(apiBase)).rejects.toThrow(/old pictures are untouched/)
        expect(state.previews.map(item => item.id)).toEqual([1, 2])
    })

    it('fails loudly when an old picture could not be removed', async () => {
        const { state, apiBase } = await fakeAmo({ failDelete: 2 })
        await expect(run(apiBase)).rejects.toThrow(/answered 500/)
        expect(state.previews).toHaveLength(4)
    })

    it('waits and goes on when AMO asks it to slow down', async () => {
        const { state, apiBase } = await fakeAmo({ throttleOnce: true })
        const waits = []
        await run(apiBase, { sleep: async ms => waits.push(ms) })
        // The first wait is AMO's; the later ones are for the captions.
        expect(waits[0]).toBe(1000)
        expect(state.previews).toHaveLength(3)
    })

    it('signs a token that lives one minute and never carries the secret', () => {
        const token = signToken({ issuer: 'user:1:1', secret: SECRET, now: 0 })
        const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'))
        expect(claims).toMatchObject({ iss: 'user:1:1', iat: 0, exp: 60 })
        expect(JSON.stringify(claims)).not.toContain(SECRET)
    })
})

const folder = captions => {
    const dir = mkdtempSync(join(tmpdir(), 'amo-previews-'))
    dirs.push(dir)
    writeFileSync(join(dir, '2.png'), 'two')
    writeFileSync(join(dir, '1.png'), 'one')
    writeFileSync(join(dir, 'captions.json'), JSON.stringify(captions))
    return dir
}

describe('reading the pictures', () => {
    it('takes them in file-name order with their captions', () => {
        const found = readPictures(folder({ '2.png': 'Two', '1.png': 'One' }))
        expect(found.map(item => item.caption)).toEqual(['One', 'Two'])
    })

    it('refuses a picture without a caption and a caption without a picture', () => {
        expect(() => readPictures(folder({ '1.png': 'One' }))).toThrow(
            /without caption: 2.png/,
        )
        expect(() =>
            readPictures(
                folder({ '1.png': 'One', '2.png': 'Two', '3.png': 'Three' }),
            ),
        ).toThrow(/without picture: 3.png/)
    })
})
