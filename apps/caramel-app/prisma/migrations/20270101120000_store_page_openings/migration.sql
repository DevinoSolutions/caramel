-- When each store page last met the bar for Google by itself
-- (src/lib/seo/storePageOpenings.ts). A new, empty table: nothing waits for it.
-- CreateTable
CREATE TABLE "public"."store_page_openings" (
    "base" TEXT NOT NULL,
    "last_open_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_page_openings_pkey" PRIMARY KEY ("base")
);
