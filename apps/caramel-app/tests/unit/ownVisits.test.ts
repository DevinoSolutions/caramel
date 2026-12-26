// @vitest-environment jsdom
import {
    ownVisitMarks,
    registerOwnVisitMarks,
    type OwnVisitMarks,
} from '@/lib/analytics/ownVisits'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('our own visits', () => {
    beforeEach(() => window.localStorage.clear())
    afterEach(() => vi.restoreAllMocks())

    it('leaves a visitor who never opened the flag unmarked', () => {
        expect(ownVisitMarks('', false)).toEqual({})
        expect(ownVisitMarks('?utm_source=x', false)).toEqual({})
    })

    it('marks this page and every later one, until ?internal=0', () => {
        expect(ownVisitMarks('?internal=1', false)).toEqual({
            is_internal: 'true',
        })
        expect(ownVisitMarks('', false)).toEqual({ is_internal: 'true' })
        expect(ownVisitMarks('?internal=0', false)).toEqual({})
        expect(ownVisitMarks('', false)).toEqual({})
    })

    it('ignores any other value', () => {
        expect(ownVisitMarks('?internal=true', false)).toEqual({})
    })

    it('says so when a program drives the browser', () => {
        expect(ownVisitMarks('', true)).toEqual({ automated_browser: true })
    })

    it('still obeys the address when storage is blocked, and never throws', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('Access is denied', 'SecurityError')
        })
        expect(ownVisitMarks('?internal=1', false)).toEqual({
            is_internal: 'true',
        })
    })

    it('takes an old mark off and keeps a current one', () => {
        const client = {
            register: vi.fn<(properties: OwnVisitMarks) => void>(),
            unregister: vi.fn<(property: string) => void>(),
        }
        registerOwnVisitMarks(client, { is_internal: 'true' })
        expect(client.unregister.mock.calls).toEqual([['automated_browser']])
        expect(client.register).toHaveBeenCalledWith({ is_internal: 'true' })
        client.register.mockClear()
        registerOwnVisitMarks(client, {})
        expect(client.unregister).toHaveBeenCalledWith('is_internal')
        expect(client.register).not.toHaveBeenCalled()
    })
})
