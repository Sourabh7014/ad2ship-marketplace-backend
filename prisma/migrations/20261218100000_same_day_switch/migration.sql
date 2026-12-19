-- The admin's switch for same-day (quick) delivery: PUT /admin/settings/same-day-delivery.
-- Everything stays on until an admin switches it off.
ALTER TABLE "delivery_settings" ADD COLUMN "is_enabled" BOOLEAN NOT NULL DEFAULT true;
