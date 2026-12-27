// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'

// The first page is counted by `config`; every page change without a load is
// counted by us, with the cleaned address.

const VALUE = 'q7Zk2Vb9Xw4Lp8Rt3Ns6'

afterEach(() => vi.unstubAllEnvs())

it('counts a page change once, without what signs somebody in', async () => {
    vi.resetModules()
    vi.stubEnv('NODE_ENV', 'production')
    vi.stubEnv('NEXT_PUBLIC_GOOGLE_ANALYTICS_ID', 'G-TEST')
    const sent: unknown[][] = []
    const location = new URL(`https://grabcaramel.com/verify?token=${VALUE}`)
    vi.stubGlobal('window', {
        location,
        gtag: (...args: unknown[]) => void sent.push(args),
    })
    const { pageView } = await import('@/lib/gtag')
    pageView('/verify')

    expect(sent.map(call => call.slice(0, 2))).toEqual([
        ['set', expect.anything()],
        ['event', 'page_view'],
    ])
    expect(sent[1]?.[2]).toMatchObject({ page_path: '/verify' })
    expect(JSON.stringify(sent)).toContain('https://grabcaramel.com/verify')
    expect(JSON.stringify(sent)).not.toContain(VALUE)
    vi.unstubAllGlobals()
})
