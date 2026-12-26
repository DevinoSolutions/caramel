import {
    type CatalogFreshness,
    readCatalogFreshness,
} from '@/lib/catalogFreshness'
import { authorize, timedCheck } from '@/lib/health'
import prisma from '@/lib/prisma'
import { type NextRequest, NextResponse } from 'next/server'

interface CatalogCheck {
    status: 'ok' | 'error'
    service: 'catalog'
    latencyMs: number
    // Structured freshness on a reachable catalog; the raw error message on an
    // unexpected throw (DB/table unreachable) — matching timedCheck's string
    // `details` convention for the failure case.
    details: CatalogFreshness | string
}

// Freshness + non-emptiness probe of the app's OWN published coupon catalog
// (DATABASE_URL — models Coupon/StoreConfig/Source, W4 of the Coupons
// Ownership Inversion). Replaces the pre-W4 `coupons_db` probe of the external
// Python-owned caramel_coupons Postgres, retired in W4-D3 along with the
// porsager couponsSql client + the whole local "degraded mode".
//
// Status is 'ok' iff the aggregate query SUCCEEDS AND the catalog is NON-EMPTY;
// 'error' when the query throws (DB/table unreachable) OR the catalog is empty
// (count === 0). §1's "stale → degraded" signal is the observable `stale` flag
// surfaced in the details — deliberately NOT a hard error: only an unreachable
// or EMPTY catalog is a 503, so the gate never flaps on the seeded-but-unsynced
// state (the static seed ages past the threshold in CI/local) or on legitimate
// sync lag.
async function checkCatalog(): Promise<CatalogCheck> {
    const start = Date.now()
    try {
        const details = await readCatalogFreshness()
        return {
            status: details.count > 0 ? 'ok' : 'error',
            service: 'catalog',
            latencyMs: Date.now() - start,
            details,
        }
    } catch (err) {
        return {
            status: 'error',
            service: 'catalog',
            latencyMs: Date.now() - start,
            details: err instanceof Error ? err.message : String(err),
        }
    }
}

// F-001 — probes the two data dependencies of this app: the Prisma/auth DB
// (`SELECT 1`) and the app-owned coupon catalog (non-emptiness + freshness,
// see checkCatalog). Body shape {status, checks:{auth_db, catalog}}; the
// external Uptime-Kuma monitor keys on the HTTP status code + top-level
// `status`, both preserved. 200 iff BOTH checks are ok, else 503. Bearer-gated
// (UPKUMA_HEALTH_SECRET) — 401 without it, so no DB is touched unauthenticated.
export async function GET(request: NextRequest) {
    if (!authorize(request))
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const [auth_db, catalog] = await Promise.all([
        timedCheck('auth_db', async () => {
            await prisma.$queryRaw`SELECT 1`
        }),
        checkCatalog(),
    ])

    const status =
        auth_db.status === 'ok' && catalog.status === 'ok' ? 'ok' : 'error'

    return NextResponse.json(
        { status, checks: { auth_db, catalog } },
        { status: status === 'ok' ? 200 : 503 },
    )
}
