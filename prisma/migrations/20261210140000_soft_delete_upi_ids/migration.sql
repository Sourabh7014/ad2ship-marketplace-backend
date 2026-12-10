-- UPI IDs are now soft-deleted, like addresses: DELETE /user/payments/upi/:id and closing the
-- account set deleted_at (and clear is_default) instead of removing the row.

-- AlterTable
ALTER TABLE "user_upi_ids" ADD COLUMN "deleted_at" TIMESTAMP(3);

-- A removed UPI ID keeps its row, so the full unique index on (user_id, vpa_hash) would stop the
-- customer from adding the same UPI ID again. Only rows that are not deleted must be unique.
-- DropIndex
DROP INDEX "user_upi_ids_user_id_vpa_hash_key";

-- CreateIndex
CREATE INDEX "user_upi_ids_user_id_idx" ON "user_upi_ids"("user_id");

-- =====================================================================
-- Manual constraints (Prisma cannot express these)
-- =====================================================================

-- One saved (not deleted) row per UPI ID per user.
CREATE UNIQUE INDEX "user_upi_ids_one_active_vpa_per_user" ON "user_upi_ids"("user_id", "vpa_hash") WHERE "deleted_at" IS NULL;
