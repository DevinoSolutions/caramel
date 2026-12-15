-- Re-keyed supplier coupons (T-27546). The 2026-08-08 seed gave the catalog ids
-- 1..103514 from the dev coupons DB; the prod pipeline re-minted ids from 74351,
-- so a pipeline id in 74351..103514 can name a DIFFERENT coupon here. An
-- insert-only push that asks for it (`reassignCollidingIds`) gets such a coupon
-- inserted under an id from the sequence below, with the pushed id kept in
-- `supplier_id`, and every later push of that id is routed to the new row
-- (applyCatalogRows.ts readRekeyedIds / reassignCollidingCoupons).

-- AlterTable: NULL on every existing row, so no rewrite and no backfill.
ALTER TABLE "public"."coupons" ADD COLUMN "supplier_id" TEXT;

-- CreateIndex: one re-keyed row per pushed id. Every existing value is NULL
-- (NULLs never collide), so the build cannot fail.
CREATE UNIQUE INDEX "coupons_supplier_id_key" ON "public"."coupons"("supplier_id");

-- CreateSequence (Prisma's schema language cannot express a sequence, so this is
-- hand-written.) The range sits far above every pipeline id (319,450 on
-- 2026-12-15), below 2^53 so the id survives a JSON number, and below
-- SHOPPER_COUPON_ID_FLOOR (900000000000000000). No row held an id in it when
-- the sequence was created (prod read 2026-12-15).
-- src/lib/catalog/reassignedCouponIds.ts keeps the SAME floor and ceiling:
-- change them in both places or not at all.
CREATE SEQUENCE IF NOT EXISTS "public"."catalog_reassigned_coupon_id_seq" START WITH 1000000000000000 MINVALUE 1000000000000000 MAXVALUE 1999999999999999 NO CYCLE;
