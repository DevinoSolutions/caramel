-- The minimum spend a code was PROVEN with (T-28514).
--
-- Additive and nullable: NULL means no producer has proved a minimum, which is
-- every existing row, so both ALTERs are metadata-only (no rewrite, no backfill).
ALTER TABLE "public"."coupons" ADD COLUMN "minimum_order" DOUBLE PRECISION;
ALTER TABLE "public"."coupons" ADD COLUMN "minimum_order_currency" TEXT;
