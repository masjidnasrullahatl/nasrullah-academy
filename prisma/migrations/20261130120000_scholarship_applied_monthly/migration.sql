-- Scholarships are applied as a payment on each month they cover
ALTER TABLE "public"."scholarships" ADD COLUMN "apply_monthly" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "public"."monthly_invoices" ADD COLUMN "scholarship_paid" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- Rizwana Babar's two $1,650 scholarships were recorded in full in October 2026
UPDATE "public"."scholarships"
SET "apply_monthly" = false
WHERE "donor_name" = 'Rizwana Babar' AND "start_month" = '2026-10-01';

-- Bintu Koromah, November 2026: the $240 already marked paid is the scholarship money
UPDATE "public"."monthly_invoices"
SET "scholarship_paid" = 240
WHERE "family_id" = 'a6621e07-151b-4965-a38d-538913b5f1c6' AND "year" = 2026 AND "month" = 11;
