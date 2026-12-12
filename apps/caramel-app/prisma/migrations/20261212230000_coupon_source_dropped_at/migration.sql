-- When every coupon site stopped listing a code (nullable: NULL = listed or unknown).
ALTER TABLE "public"."coupons" ADD COLUMN "source_dropped_at" TIMESTAMP(3);
