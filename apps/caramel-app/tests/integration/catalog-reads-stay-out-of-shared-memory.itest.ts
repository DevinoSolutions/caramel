import prisma from '@/lib/prisma'
import { afterAll, describe, expect, it } from 'vitest'

// T-29415: parallel workers fill the database container's small /dev/shm, and
// store pages then answer 500. The app's connections must not start any.
describe('the app database connection', () => {
    afterAll(() => prisma.$disconnect())

    it('runs every query in one process', async () => {
        const rows = await prisma.$queryRaw<
            { max_parallel_workers_per_gather: string }[]
        >`SHOW max_parallel_workers_per_gather`
        expect(rows[0]?.max_parallel_workers_per_gather).toBe('0')
    })

    it('does not compile queries before running them', async () => {
        const rows = await prisma.$queryRaw<{ jit: string }[]>`SHOW jit`
        expect(rows[0]?.jit).toBe('off')
    })
})
