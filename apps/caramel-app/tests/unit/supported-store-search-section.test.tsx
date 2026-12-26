// @vitest-environment jsdom
import SearchSection from '@/components/supported-site/search-section'
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A failed search used to answer "We don't support that store yet", about
// stores Caramel supports. The network is a TEST DOUBLE (fetchMock).

vi.mock('@/components/growth/InstallCallout', () => ({ default: () => null }))

const NOT_SUPPORTED = /We don’t support that store yet/
const FAILED = /The search didn’t go through/
const fetchMock = vi.fn()

const answer = (sites: string[]) => Response.json({ sites })
const type = (value: string) =>
    fireEvent.change(screen.getByLabelText('Search for a supported store'), {
        target: { value },
    })

beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<SearchSection initialTopSites={[]} recentlyAddedStores={[]} />)
})
afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('the supported-store search box', () => {
    it.each([
        [
            'a server error',
            () => Response.json({ error: 'x' }, { status: 500 }),
        ],
        ['a rate limit', () => Response.json({ error: 'x' }, { status: 429 })],
    ])('says so after %s, and searching again works', async (_, failure) => {
        fetchMock.mockResolvedValueOnce(failure())
        type('nike')
        expect(await screen.findByText(FAILED)).toBeTruthy()
        expect(screen.queryByText(NOT_SUPPORTED)).toBeNull()

        fetchMock.mockResolvedValueOnce(answer(['nike.com']))
        fireEvent.click(screen.getByRole('button', { name: 'Search again' }))
        await waitFor(() =>
            expect(
                document.querySelector('a[href="/coupons/nike.com"]'),
            ).toBeTruthy(),
        )
        expect(screen.queryByText(FAILED)).toBeNull()
    })

    it('still offers the request form for a store that is not there', async () => {
        fetchMock.mockResolvedValueOnce(answer([]))
        type('no such store')
        expect(await screen.findByText(NOT_SUPPORTED)).toBeTruthy()
        // A name is no address, so the form asks for one instead of
        // refusing what it filled in itself.
        expect(
            (screen.getByLabelText('Store URL') as HTMLInputElement).value,
        ).toBe('')
    })

    it('ignores an answer that arrives after the box was cleared', async () => {
        let reply: (res: Response) => void = () => {}
        fetchMock.mockReturnValueOnce(
            new Promise<Response>(resolve => {
                reply = resolve
            }),
        )
        type('nike')
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
        type('')
        reply(answer([]))
        await new Promise(resolve => setTimeout(resolve, 20))
        expect(screen.queryByText(NOT_SUPPORTED)).toBeNull()
    })
})
