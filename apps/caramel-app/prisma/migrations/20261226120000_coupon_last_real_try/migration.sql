-- When a code was last really tried in the shop, and whether it worked or was
-- refused (T-28514).
--
-- Additive and nullable: NULL means no real try is known, which is every
-- existing row, so this is metadata-only (no rewrite, no backfill). One ALTER,
-- so the table is locked once. The pipeline fills the columns.
ALTER TABLE "public"."coupons"
    ADD COLUMN "last_real_try_at" TIMESTAMP(3),
    ADD COLUMN "last_real_try_result" TEXT;
