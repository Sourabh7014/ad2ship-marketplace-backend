-- Customer app: saved cards and UPI IDs (Payments screen).
-- Cards keep only the payment gateway's token and display details — never the card number or CVV.

-- CreateEnum
CREATE TYPE "card_network" AS ENUM ('VISA', 'MASTERCARD', 'RUPAY', 'AMEX', 'DINERS', 'MAESTRO', 'OTHER');

-- CreateEnum
CREATE TYPE "card_type" AS ENUM ('CREDIT', 'DEBIT', 'PREPAID');

-- CreateTable
CREATE TABLE "user_saved_cards" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "gateway" "payment_gateway" NOT NULL,
    "gateway_token" VARCHAR(120) NOT NULL,
    "network" "card_network" NOT NULL,
    "card_type" "card_type",
    "issuer" VARCHAR(80),
    "last4" CHAR(4) NOT NULL,
    "expiry_month" SMALLINT NOT NULL,
    "expiry_year" SMALLINT NOT NULL,
    "cardholder_name" VARCHAR(120),
    "nickname" VARCHAR(40),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_saved_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_upi_ids" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "vpa" VARCHAR(100) NOT NULL,
    "nickname" VARCHAR(40),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_upi_ids_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_saved_cards_user_id_gateway_gateway_token_key" ON "user_saved_cards"("user_id", "gateway", "gateway_token");

-- CreateIndex
CREATE UNIQUE INDEX "user_upi_ids_user_id_vpa_key" ON "user_upi_ids"("user_id", "vpa");

-- AddForeignKey
ALTER TABLE "user_saved_cards" ADD CONSTRAINT "user_saved_cards_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_upi_ids" ADD CONSTRAINT "user_upi_ids_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- =====================================================================
-- Manual constraints (Prisma cannot express these)
-- =====================================================================

-- One default card and one default UPI ID per user.
CREATE UNIQUE INDEX "user_saved_cards_one_default_per_user" ON "user_saved_cards"("user_id") WHERE "is_default";
CREATE UNIQUE INDEX "user_upi_ids_one_default_per_user" ON "user_upi_ids"("user_id") WHERE "is_default";

-- Only display details of a card: 4 digits and a real month.
ALTER TABLE "user_saved_cards" ADD CONSTRAINT "user_saved_cards_last4_check" CHECK ("last4" ~ '^[0-9]{4}$');
ALTER TABLE "user_saved_cards" ADD CONSTRAINT "user_saved_cards_expiry_month_check" CHECK ("expiry_month" BETWEEN 1 AND 12);
ALTER TABLE "user_saved_cards" ADD CONSTRAINT "user_saved_cards_expiry_year_check" CHECK ("expiry_year" BETWEEN 2000 AND 2099);

-- UPI IDs are stored lower-case, so the unique index also catches "Asha@OkHdfc" vs "asha@okhdfc".
ALTER TABLE "user_upi_ids" ADD CONSTRAINT "user_upi_ids_vpa_lower_check" CHECK ("vpa" = lower("vpa"));
