import { GA_ALLOWED_HOSTS, isGaHost } from '@/lib/gtag'
import { describe, expect, it } from 'vitest'

describe('isGaHost', () => {
    it.each(['grabcaramel.com', 'www.grabcaramel.com', 'GrabCaramel.com'])(
        'allows %s',
        host => expect(isGaHost(host)).toBe(true),
    )

    it.each([
        'dev.grabcaramel.com',
        'localhost',
        '127.0.0.1',
        'pr-12.grabcaramel.com',
        'caramel-git-branch.vercel.app',
        'grabcaramel.com.evil.example',
        'evilgrabcaramel.com',
        '',
    ])('denies %s', host => expect(isGaHost(host)).toBe(false))

    it('lists exactly the production hosts', () => {
        expect([...GA_ALLOWED_HOSTS]).toEqual([
            'grabcaramel.com',
            'www.grabcaramel.com',
        ])
    })
})
