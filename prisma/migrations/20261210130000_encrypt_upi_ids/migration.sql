-- UPI IDs are now stored encrypted (AES-256-GCM, FieldEncryptionService) with an HMAC blind
-- index for the "already saved" check, like seller bank account numbers.
--
-- The key lives in the app, so SQL cannot encrypt rows saved before this migration. Those rows
-- were plain-text test data from the same day the table was added; they are removed here and
-- can be added again through POST /user/payments/upi.
DELETE FROM "user_upi_ids";

-- The lower-case check was on the plain column.
ALTER TABLE "user_upi_ids" DROP CONSTRAINT IF EXISTS "user_upi_ids_vpa_lower_check";

-- DropIndex
DROP INDEX "user_upi_ids_user_id_vpa_key";

-- AlterTable
ALTER TABLE "user_upi_ids" DROP COLUMN "vpa",
ADD COLUMN     "vpa_encrypted" TEXT NOT NULL,
ADD COLUMN     "vpa_hash" CHAR(64) NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "user_upi_ids_user_id_vpa_hash_key" ON "user_upi_ids"("user_id", "vpa_hash");
