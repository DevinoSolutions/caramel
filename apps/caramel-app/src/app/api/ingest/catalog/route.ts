import { withRoute } from '@/lib/api/withRoute'
import { applyCatalogRows } from '@/lib/catalog/applyCatalogRows'
import {
    INGEST_CATALOG_MAX_BODY_BYTES,
    IngestCatalogPayloadSchema,
} from '@/lib/catalog/ingestSchemas'
import { noteOpenStorePagesBeforeIngest } from '@/lib/seo/storePageOpenings'
import { resetSupportedStoresCache } from '@/lib/supportedStoresCache'
import { NextResponse } from 'next/server'

// POST /api/ingest/catalog — the ONE idempotent ingest endpoint of the coupons
// ownership inversion. The external coupons pipeline (a trusted supplier, NOT a
// browser) pushes catalog rows here the moment they change; the app owns the
// catalog and this is its only write door for supplier data.
//
// Auth: a server-only bearer (INGEST_API_KEY) via withRoute's apiKey:'ingest'
// gate (rateLimit.ts's isIngestAuthorized — constant-time, fail-closed on an
// unset key). Distinct from COUPONS_ADMIN_SECRET; never shipped to any client.
//
// Semantics (see src/lib/catalog/applyCatalogRows.ts): a pure DELTA UPSERT —
// each row applied only-if-newer by its own updated_at (idempotent, retry- and
// out-of-order-safe), the whole push transaction-atomic, and a push that would
// tombstone/expire >20% of the visible catalog is refused (409) unless the body
// carries force:true. Personal referral codes are kept out of the catalog (new
// ones skipped, stored ones expired; `skippedReferral` in the response). A row
// whose id is stored with a DIFFERENT coupon (site or code) is never written
// (`skippedIdMismatch`, ids logged and returned as `skippedIdMismatchIds`).
// `insertOnly: true` never writes a coupon already stored (`skippedExisting`);
// with `reassignCollidingIds: true` as well, a coupon whose id holds another
// coupon is inserted under a fresh reserved id, returned in `reassignedIds`.
// A store config whose stored row is newer
// than the pushed `updated_at` is not written; the response names it
// (`applied.storeConfigs.skippedOlder` / `skippedOlderStoreNames`) so the
// pipeline can resend it with a fresh `updated_at`. A 1-row push and a 23k-row
// push take the identical path.
//
// NO CORS / NO OPTIONS / NO rate-limit: this is server-to-server (no browser
// Origin, no preflight), the bearer gate is the access control, and the trusted
// supplier is deliberately un-throttled so it can push changes as they happen.
// Anything that throws out of applyCatalogRows (bad data mid-batch, DB loss, …)
// propagates to withRoute's try/catch → handleRouteError → Sentry. Never
// swallowed.
export const POST = withRoute(
    {
        method: 'POST',
        routeName: 'ingest/catalog',
        apiKey: 'ingest',
        body: IngestCatalogPayloadSchema,
        // Equals Next's own 4mb body ceiling (see ingestSchemas.ts): a chunked
        // body longer than that is truncated by Next before this route runs, so
        // it arrives at exactly the cap and answers 422 (invalid JSON), not 413.
        maxBodyBytes: INGEST_CATALOG_MAX_BODY_BYTES,
    },
    async ({ body }) => {
        if (body.dryRun !== true) await noteOpenStorePagesBeforeIngest()
        const result = await applyCatalogRows(body)
        if (result.gated) {
            // 409 Conflict — the sanity gate refused this push. `result.gate` is
            // present here by the ApplyResult discriminated union (no assertion).
            return NextResponse.json(
                {
                    error: `Ingest refused: this push would expire ${result.gate.wouldTombstone} of ${result.gate.visibleBefore} visible coupons (>${result.gate.thresholdPct}% of the catalog). Resend with force:true if this is intentional.`,
                    gate: result.gate,
                },
                { status: 409 },
            )
        }
        // GET /api/extension/supported-stores serves a 5-min in-process cache
        // of the serialized store_configs projection; drop it the moment a
        // push changes that table so new selectors are live on the next hit.
        const dryRun = body.dryRun === true
        if (result.storeConfigs.upserted > 0 && !dryRun) {
            resetSupportedStoresCache()
        }
        return NextResponse.json(
            { ok: true, applied: result, ...(dryRun ? { dryRun } : {}) },
            { status: 200 },
        )
    },
)
