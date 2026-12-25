import { render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { initCaramelBase } from '../caramel-base.js'
import { initCouponConstants } from '../coupon-constants.generated.js'
import { ToastProvider } from '../entrypoints/popup/components/toast'
import type { AppApi, Coupon } from '../entrypoints/popup/types'
import { CouponsView } from '../entrypoints/popup/views/CouponsView'

// On a shop with codes the popup offers only Copy. Until 2026-12-25 nothing in
// it said that Caramel can try the codes by itself, or where that happens.

const TRIES = /At the cart or checkout, Caramel can offer to try/

const CODE = {
    id: '1',
    code: 'SAVE10',
    title: '10% off',
    status: 'valid',
} as unknown as Coupon

beforeAll(() => {
    // The browser is a TEST DOUBLE: storage answers empty, messages get no reply.
    const area = {
        get: (_keys: unknown, cb?: (items: object) => void) => cb?.({}),
        set: (_items: unknown, cb?: () => void) => cb?.(),
        remove: (_keys: unknown, cb?: () => void) => cb?.(),
    }
    vi.stubGlobal('chrome', {
        runtime: {
            id: 'test',
            getURL: (path: string) => path,
            getManifest: () => ({ version: '0' }),
            sendMessage: (_message: unknown, cb?: (reply: object) => void) =>
                cb?.({}),
            onMessage: { addListener: () => {}, removeListener: () => {} },
        },
        storage: {
            sync: area,
            local: area,
            session: area,
            onChanged: { addListener: () => {}, removeListener: () => {} },
        },
    })
    initCouponConstants()
    initCaramelBase()
})

function openOn(domain: string, coupons: Coupon[]) {
    const api: AppApi = {
        openSignIn: vi.fn(),
        closeOverlay: vi.fn(),
        refresh: vi.fn(),
    }
    render(
        <ToastProvider>
            <CouponsView
                coupons={coupons}
                user={null}
                domain={domain}
                page={{ coupons, page: 1, total: coupons.length }}
                api={api}
            />
        </ToastProvider>,
    )
}

describe('the coupon list says where Caramel tries the codes', () => {
    it('on a shop where it does', () => {
        openOn('example-shop.com', [CODE])
        expect(screen.getByText(TRIES)).toBeInTheDocument()
    })

    it('not on Amazon, whose codes are only shown to copy', () => {
        openOn('amazon.com', [CODE])
        expect(screen.getByText('SAVE10')).toBeInTheDocument()
        expect(screen.queryByText(TRIES)).toBeNull()
    })

    it('not above an empty list', () => {
        openOn('example-shop.com', [])
        expect(screen.queryByText(TRIES)).toBeNull()
    })
})
