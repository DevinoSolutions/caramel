-- When a code was last really tried in the shop, and whether it worked or was
-- refused (T-28514).
--
-- Additive and nullable: NULL means no real try is known, which is every
-- existing row, so this is metadata-only (no rewrite, no backfill). One ALTER,
-- so the table is locked once. The pipeline fills the columns.
--
-- The ALTER needs the table for itself for an instant, and while it waits for a
-- long reader (a backup), every later query on coupons waits behind it. So it
-- waits 5 s at most, lets the others through and tries again. It is a loop and
-- not one plain lock_timeout because this runs at container start: a migration
-- that fails is recorded as failed, and every later start then stops on it
-- (P3009) until somebody runs `prisma migrate resolve`.
DO $$
BEGIN
    SET LOCAL lock_timeout = '5s';
    FOR attempt IN 1..12 LOOP
        BEGIN
            ALTER TABLE "public"."coupons"
                ADD COLUMN "last_real_try_at" TIMESTAMP(3),
                ADD COLUMN "last_real_try_result" TEXT;
            RETURN;
        EXCEPTION WHEN lock_not_available THEN
            IF attempt = 12 THEN
                RAISE;
            END IF;
            PERFORM pg_sleep(5);
        END;
    END LOOP;
END $$;
