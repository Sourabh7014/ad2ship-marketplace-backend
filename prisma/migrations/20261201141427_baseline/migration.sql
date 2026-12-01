-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "account_type" AS ENUM ('PLATFORM', 'SELLER');

-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "role_scope" AS ENUM ('PLATFORM', 'SELLER');

-- CreateEnum
CREATE TYPE "otp_channel" AS ENUM ('SMS', 'EMAIL', 'WHATSAPP');

-- CreateEnum
CREATE TYPE "otp_purpose" AS ENUM ('SIGNUP', 'LOGIN', 'PHONE_VERIFY', 'EMAIL_VERIFY', 'PASSWORD_RESET');

-- CreateEnum
CREATE TYPE "business_type" AS ENUM ('INDIVIDUAL', 'PROPRIETORSHIP', 'PARTNERSHIP', 'LLP', 'PRIVATE_LIMITED', 'PUBLIC_LIMITED', 'HUF', 'TRUST_SOCIETY');

-- CreateEnum
CREATE TYPE "seller_account_status" AS ENUM ('ACTIVE', 'SUSPENDED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "seller_onboarding_status" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'NEEDS_CORRECTION', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "risk_level" AS ENUM ('NORMAL', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "verification_status" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "approval_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "gst_registration_type" AS ENUM ('REGULAR', 'COMPOSITION', 'UNREGISTERED_ENROLLED');

-- CreateEnum
CREATE TYPE "document_type" AS ENUM ('PAN_CARD', 'GST_CERTIFICATE', 'GST_ENROLMENT_PROOF', 'CANCELLED_CHEQUE', 'BANK_STATEMENT', 'ADDRESS_PROOF', 'OWNER_ID_PROOF', 'CERTIFICATE_OF_INCORPORATION', 'PARTNERSHIP_DEED', 'LLP_AGREEMENT', 'TRUST_DEED', 'BOARD_RESOLUTION', 'TRADEMARK_CERTIFICATE', 'BRAND_AUTHORIZATION', 'SIGNATURE', 'OTHER');

-- CreateEnum
CREATE TYPE "bank_account_type" AS ENUM ('SAVINGS', 'CURRENT');

-- CreateEnum
CREATE TYPE "seller_address_type" AS ENUM ('REGISTERED', 'BILLING');

-- CreateEnum
CREATE TYPE "kyc_check_type" AS ENUM ('PAN', 'GSTIN', 'BANK_PENNY_DROP', 'DOCUMENT_REVIEW');

-- CreateEnum
CREATE TYPE "kyc_check_status" AS ENUM ('PENDING', 'SUCCESS', 'FAILED', 'ERROR');

-- CreateEnum
CREATE TYPE "onboarding_event_type" AS ENUM ('REGISTERED', 'PROFILE_UPDATED', 'GST_REGISTRATION_ADDED', 'GST_REGISTRATION_REMOVED', 'DOCUMENT_UPLOADED', 'BANK_ACCOUNT_ADDED', 'WAREHOUSE_SAVED', 'CATEGORIES_REQUESTED', 'AGREEMENT_ACCEPTED', 'SUBMITTED', 'REVIEW_STARTED', 'DOCUMENT_VERIFIED', 'DOCUMENT_REJECTED', 'BANK_ACCOUNT_VERIFIED', 'BANK_ACCOUNT_REJECTED', 'GST_REGISTRATION_VERIFIED', 'GST_REGISTRATION_REJECTED', 'CATEGORY_DECIDED', 'CORRECTION_REQUESTED', 'APPROVED', 'REJECTED', 'SAME_DAY_REQUESTED', 'SAME_DAY_DECIDED', 'SENSITIVE_DATA_VIEWED');

-- CreateEnum
CREATE TYPE "category_level" AS ENUM ('MASTER', 'SUB', 'ARTICLE_TYPE');

-- CreateEnum
CREATE TYPE "attribute_input_type" AS ENUM ('TEXT', 'NUMBER', 'SELECT', 'MULTI_SELECT', 'BOOLEAN');

-- CreateEnum
CREATE TYPE "gender" AS ENUM ('MEN', 'WOMEN', 'BOYS', 'GIRLS', 'UNISEX');

-- CreateEnum
CREATE TYPE "catalog_status" AS ENUM ('DRAFT', 'QC_PENDING', 'QC_REJECTED', 'ACTIVE', 'PAUSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "media_type" AS ENUM ('IMAGE', 'VIDEO');

-- CreateEnum
CREATE TYPE "measurement_unit" AS ENUM ('CM', 'INCH');

-- CreateEnum
CREATE TYPE "listing_status" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'BLOCKED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "node_type" AS ENUM ('SELLER_WAREHOUSE', 'SELLER_STORE', 'PLATFORM_DARKSTORE', 'PLATFORM_FC');

-- CreateEnum
CREATE TYPE "node_status" AS ENUM ('PENDING_VERIFICATION', 'ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "same_day_status" AS ENUM ('NOT_REQUESTED', 'REQUESTED', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "delivery_type" AS ENUM ('STANDARD', 'SAME_DAY');

-- CreateEnum
CREATE TYPE "inventory_movement_type" AS ENUM ('INITIAL', 'ADJUSTMENT', 'ORDER_RESERVED', 'ORDER_RELEASED', 'ORDER_SHIPPED', 'RETURN_RESTOCK', 'MARKED_DAMAGED', 'TRANSFER_IN', 'TRANSFER_OUT');

-- CreateEnum
CREATE TYPE "customer_status" AS ENUM ('ACTIVE', 'BLOCKED');

-- CreateEnum
CREATE TYPE "address_label" AS ENUM ('HOME', 'WORK', 'OTHER');

-- CreateEnum
CREATE TYPE "order_status" AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "payment_method" AS ENUM ('PREPAID', 'COD');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('PENDING', 'PAID', 'FAILED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'COD_PENDING', 'COD_COLLECTED');

-- CreateEnum
CREATE TYPE "fulfillment_status" AS ENUM ('CREATED', 'ACCEPTED', 'PACKED', 'HANDED_OVER', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RTO_IN_TRANSIT', 'RTO_DELIVERED');

-- CreateEnum
CREATE TYPE "actor_type" AS ENUM ('CUSTOMER', 'SELLER', 'PLATFORM', 'SYSTEM');

-- CreateEnum
CREATE TYPE "order_item_status" AS ENUM ('CONFIRMED', 'CANCELLED', 'DELIVERED', 'RETURN_REQUESTED', 'RETURNED', 'EXCHANGED');

-- CreateEnum
CREATE TYPE "shipment_direction" AS ENUM ('FORWARD', 'RETURN');

-- CreateEnum
CREATE TYPE "shipment_status" AS ENUM ('CREATED', 'PICKUP_SCHEDULED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RTO_INITIATED', 'RTO_DELIVERED', 'CANCELLED', 'LOST');

-- CreateEnum
CREATE TYPE "payment_gateway" AS ENUM ('RAZORPAY', 'CASHFREE');

-- CreateEnum
CREATE TYPE "payment_attempt_status" AS ENUM ('CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED');

-- CreateEnum
CREATE TYPE "refund_mode" AS ENUM ('SOURCE', 'STORE_CREDIT', 'BANK_TRANSFER');

-- CreateEnum
CREATE TYPE "refund_status" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED');

-- CreateEnum
CREATE TYPE "return_type" AS ENUM ('RETURN', 'EXCHANGE');

-- CreateEnum
CREATE TYPE "return_status" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'PICKUP_SCHEDULED', 'PICKED_UP', 'QC_PASSED', 'QC_FAILED', 'RECEIVED_BY_SELLER', 'REFUND_INITIATED', 'EXCHANGE_DISPATCHED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "commission_scope" AS ENUM ('DEFAULT', 'CATEGORY', 'BRAND', 'SELLER');

-- CreateEnum
CREATE TYPE "statutory_rate_code" AS ENUM ('GST_TCS', 'TDS_194O');

-- CreateEnum
CREATE TYPE "ledger_entry_type" AS ENUM ('SALE', 'COMMISSION', 'FIXED_FEE', 'SHIPPING_FEE', 'COLLECTION_FEE', 'GST_ON_FEES', 'GST_TCS', 'TDS_194O', 'RETURN_REVERSAL', 'CANCELLATION_PENALTY', 'SLA_PENALTY', 'ADJUSTMENT', 'PAYOUT');

-- CreateEnum
CREATE TYPE "ledger_direction" AS ENUM ('CREDIT', 'DEBIT');

-- CreateEnum
CREATE TYPE "payout_status" AS ENUM ('PENDING', 'PROCESSING', 'PAID', 'FAILED', 'ON_HOLD');

-- CreateTable
CREATE TABLE "users" (
    "id" BIGSERIAL NOT NULL,
    "account_type" "account_type" NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(160) NOT NULL,
    "phone" VARCHAR(15),
    "password_hash" TEXT NOT NULL,
    "status" "user_status" NOT NULL DEFAULT 'ACTIVE',
    "email_verified_at" TIMESTAMP(3),
    "phone_verified_at" TIMESTAMP(3),
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" BIGSERIAL NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "scope" "role_scope" NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" BIGSERIAL NOT NULL,
    "code" VARCHAR(80) NOT NULL,
    "scope" "role_scope" NOT NULL,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" BIGINT NOT NULL,
    "permission_id" BIGINT NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "user_id" BIGINT NOT NULL,
    "role_id" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("user_id","role_id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" BIGSERIAL NOT NULL,
    "user_id" BIGINT,
    "customer_id" BIGINT,
    "token_hash" TEXT NOT NULL,
    "user_agent" TEXT,
    "ip_address" VARCHAR(45),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_codes" (
    "id" BIGSERIAL NOT NULL,
    "channel" "otp_channel" NOT NULL,
    "destination" VARCHAR(160) NOT NULL,
    "purpose" "otp_purpose" NOT NULL,
    "code_hash" TEXT NOT NULL,
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "consumed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sellers" (
    "id" BIGSERIAL NOT NULL,
    "legal_name" VARCHAR(200) NOT NULL,
    "display_name" VARCHAR(120) NOT NULL,
    "slug" VARCHAR(140) NOT NULL,
    "email" VARCHAR(160) NOT NULL,
    "phone" VARCHAR(15) NOT NULL,
    "business_type" "business_type",
    "pan" VARCHAR(10),
    "account_status" "seller_account_status" NOT NULL DEFAULT 'ACTIVE',
    "onboarding_status" "seller_onboarding_status" NOT NULL DEFAULT 'DRAFT',
    "risk_level" "risk_level" NOT NULL DEFAULT 'NORMAL',
    "onboarding_fee" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "submitted_at" TIMESTAMP(3),
    "approved_at" TIMESTAMP(3),
    "decided_at" TIMESTAMP(3),
    "decided_by_id" BIGINT,
    "decision_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "sellers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_users" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "user_id" BIGINT NOT NULL,
    "role_id" BIGINT NOT NULL,
    "is_owner" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_gst_registrations" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "type" "gst_registration_type" NOT NULL,
    "gstin" VARCHAR(15),
    "enrolment_id" VARCHAR(20),
    "state_code" CHAR(2) NOT NULL,
    "legal_name_as_per_gst" VARCHAR(200),
    "trade_name" VARCHAR(200),
    "verification_status" "verification_status" NOT NULL DEFAULT 'PENDING',
    "rejection_reason" TEXT,
    "verified_at" TIMESTAMP(3),
    "verified_by_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_gst_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_documents" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "document_type" "document_type" NOT NULL,
    "document_number" VARCHAR(40),
    "file_key" TEXT NOT NULL,
    "file_mime" VARCHAR(80),
    "file_size_bytes" INTEGER,
    "gst_registration_id" BIGINT,
    "brand_id" BIGINT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "verification_status" "verification_status" NOT NULL DEFAULT 'PENDING',
    "rejection_reason" TEXT,
    "expiry_date" DATE,
    "uploaded_by_id" BIGINT,
    "reviewed_by_id" BIGINT,
    "reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_bank_accounts" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "beneficiary_name" VARCHAR(200) NOT NULL,
    "bank_name" VARCHAR(120) NOT NULL,
    "ifsc_code" CHAR(11) NOT NULL,
    "account_type" "bank_account_type" NOT NULL DEFAULT 'CURRENT',
    "account_number_encrypted" TEXT NOT NULL,
    "account_number_last4" VARCHAR(4) NOT NULL,
    "account_number_hash" CHAR(64) NOT NULL,
    "name_at_bank" VARCHAR(200),
    "name_match_score" SMALLINT,
    "verification_status" "verification_status" NOT NULL DEFAULT 'PENDING',
    "rejection_reason" TEXT,
    "verified_at" TIMESTAMP(3),
    "verified_by_id" BIGINT,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "payouts_enabled_from" TIMESTAMP(3),
    "superseded_at" TIMESTAMP(3),
    "created_by_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_bank_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_addresses" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "address_type" "seller_address_type" NOT NULL,
    "address_line1" VARCHAR(200) NOT NULL,
    "address_line2" VARCHAR(200),
    "city" VARCHAR(80) NOT NULL,
    "state" VARCHAR(80) NOT NULL,
    "pincode" CHAR(6) NOT NULL,
    "country" CHAR(2) NOT NULL DEFAULT 'IN',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_agreements" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "agreement_version" VARCHAR(20) NOT NULL,
    "accepted_by_id" BIGINT NOT NULL,
    "accepted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip_address" VARCHAR(45),
    "user_agent" TEXT,

    CONSTRAINT "seller_agreements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kyc_verifications" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "check_type" "kyc_check_type" NOT NULL,
    "subject_id" BIGINT,
    "provider" VARCHAR(40) NOT NULL,
    "status" "kyc_check_status" NOT NULL,
    "request_ref" VARCHAR(120),
    "response" JSONB,
    "created_by_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kyc_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "kyc_document_requirements" (
    "id" BIGSERIAL NOT NULL,
    "business_type" "business_type" NOT NULL,
    "gst_type" "gst_registration_type" NOT NULL,
    "document_type" "document_type" NOT NULL,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT true,
    "per_gst_registration" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,

    CONSTRAINT "kyc_document_requirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_onboarding_events" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "event_type" "onboarding_event_type" NOT NULL,
    "from_status" "seller_onboarding_status",
    "to_status" "seller_onboarding_status",
    "actor_id" BIGINT,
    "reason" TEXT,
    "metadata" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_onboarding_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" BIGSERIAL NOT NULL,
    "parent_id" BIGINT,
    "level" "category_level" NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "slug" VARCHAR(140) NOT NULL,
    "path" VARCHAR(400) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "image_key" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "default_hsn_code" VARCHAR(8),
    "is_returnable" BOOLEAN NOT NULL DEFAULT true,
    "is_exchangeable" BOOLEAN NOT NULL DEFAULT true,
    "return_window_days" SMALLINT NOT NULL DEFAULT 14,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_attributes" (
    "id" BIGSERIAL NOT NULL,
    "category_id" BIGINT NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "input_type" "attribute_input_type" NOT NULL,
    "allowed_values" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "is_mandatory" BOOLEAN NOT NULL DEFAULT false,
    "is_filterable" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "category_attributes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brands" (
    "id" BIGSERIAL NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "slug" VARCHAR(170) NOT NULL,
    "logo_key" TEXT,
    "description" TEXT,
    "owner_seller_id" BIGINT,
    "verification_status" "verification_status" NOT NULL DEFAULT 'VERIFIED',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_brands" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "brand_id" BIGINT NOT NULL,
    "approval_status" "approval_status" NOT NULL DEFAULT 'PENDING',
    "valid_until" DATE,
    "decided_by_id" BIGINT,
    "decided_at" TIMESTAMP(3),
    "decision_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_brands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_categories" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "category_id" BIGINT NOT NULL,
    "approval_status" "approval_status" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" BIGINT,
    "decided_at" TIMESTAMP(3),
    "decision_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "brand_requests" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "proposed_brand_name" VARCHAR(150) NOT NULL,
    "evidence_key" TEXT,
    "request_status" "approval_status" NOT NULL DEFAULT 'PENDING',
    "created_brand_id" BIGINT,
    "decided_by_id" BIGINT,
    "decided_at" TIMESTAMP(3),
    "decision_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "brand_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_requests" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "parent_category_id" BIGINT,
    "proposed_name" VARCHAR(120) NOT NULL,
    "rationale" TEXT,
    "request_status" "approval_status" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" BIGINT,
    "decided_at" TIMESTAMP(3),
    "decision_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "category_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalog_products" (
    "id" BIGSERIAL NOT NULL,
    "brand_id" BIGINT NOT NULL,
    "category_id" BIGINT NOT NULL,
    "created_by_seller_id" BIGINT,
    "style_group_code" VARCHAR(60),
    "brand_style_code" VARCHAR(100),
    "title" VARCHAR(250) NOT NULL,
    "description" TEXT,
    "gender" "gender" NOT NULL,
    "base_colour" VARCHAR(40) NOT NULL,
    "hsn_code" VARCHAR(8) NOT NULL,
    "country_of_origin" CHAR(2) NOT NULL DEFAULT 'IN',
    "manufacturer_details" TEXT NOT NULL,
    "packer_details" TEXT,
    "importer_details" TEXT,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "size_chart_id" BIGINT,
    "is_returnable" BOOLEAN,
    "is_exchangeable" BOOLEAN,
    "return_window_days" SMALLINT,
    "package_weight_grams" INTEGER,
    "package_length_cm" DECIMAL(6,1),
    "package_breadth_cm" DECIMAL(6,1),
    "package_height_cm" DECIMAL(6,1),
    "catalog_status" "catalog_status" NOT NULL DEFAULT 'DRAFT',
    "qc_rejection_reason" TEXT,
    "qc_reviewed_by_id" BIGINT,
    "qc_reviewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "catalog_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_media" (
    "id" BIGSERIAL NOT NULL,
    "catalog_product_id" BIGINT NOT NULL,
    "media_type" "media_type" NOT NULL DEFAULT 'IMAGE',
    "file_key" TEXT NOT NULL,
    "alt_text" VARCHAR(200),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_media_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "size_charts" (
    "id" BIGSERIAL NOT NULL,
    "category_id" BIGINT NOT NULL,
    "brand_id" BIGINT,
    "created_by_seller_id" BIGINT,
    "name" VARCHAR(120) NOT NULL,
    "unit" "measurement_unit" NOT NULL DEFAULT 'INCH',
    "measurements" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "size_charts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_variants" (
    "id" BIGSERIAL NOT NULL,
    "catalog_product_id" BIGINT NOT NULL,
    "variant_code" VARCHAR(60) NOT NULL,
    "size" VARCHAR(20) NOT NULL,
    "size_sort_order" SMALLINT NOT NULL DEFAULT 0,
    "barcode" VARCHAR(40),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_listings" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "product_variant_id" BIGINT NOT NULL,
    "seller_sku" VARCHAR(120) NOT NULL,
    "mrp" DECIMAL(12,2) NOT NULL,
    "selling_price" DECIMAL(12,2) NOT NULL,
    "listing_status" "listing_status" NOT NULL DEFAULT 'DRAFT',
    "blocked_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "seller_listings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_rules" (
    "id" BIGSERIAL NOT NULL,
    "hsn_prefix" VARCHAR(8) NOT NULL,
    "min_unit_price" DECIMAL(12,2),
    "max_unit_price" DECIMAL(12,2),
    "gst_rate_percent" DECIMAL(5,2) NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouses" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT,
    "gst_registration_id" BIGINT,
    "type" "node_type" NOT NULL DEFAULT 'SELLER_WAREHOUSE',
    "status" "node_status" NOT NULL DEFAULT 'PENDING_VERIFICATION',
    "name" VARCHAR(120) NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "contact_name" VARCHAR(120) NOT NULL,
    "contact_phone" VARCHAR(15) NOT NULL,
    "address_line1" VARCHAR(200) NOT NULL,
    "address_line2" VARCHAR(200),
    "landmark" VARCHAR(120),
    "city" VARCHAR(80) NOT NULL,
    "state" VARCHAR(80) NOT NULL,
    "state_code" CHAR(2),
    "pincode" CHAR(6) NOT NULL,
    "country" CHAR(2) NOT NULL DEFAULT 'IN',
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_pickup_enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_return_enabled" BOOLEAN NOT NULL DEFAULT true,
    "open_time" VARCHAR(5) NOT NULL DEFAULT '10:00',
    "close_time" VARCHAR(5) NOT NULL DEFAULT '20:00',
    "weekly_off_days" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "handling_days" SMALLINT NOT NULL DEFAULT 1,
    "same_day_status" "same_day_status" NOT NULL DEFAULT 'NOT_REQUESTED',
    "same_day_cutoff" VARCHAR(5),
    "same_day_handling_minutes" SMALLINT NOT NULL DEFAULT 60,
    "same_day_daily_capacity" INTEGER,
    "same_day_decided_by_id" BIGINT,
    "same_day_decided_at" TIMESTAMP(3),
    "same_day_decision_reason" TEXT,
    "verified_by_id" BIGINT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "node_service_areas" (
    "id" BIGSERIAL NOT NULL,
    "warehouse_id" BIGINT NOT NULL,
    "pincode" CHAR(6) NOT NULL,
    "delivery_type" "delivery_type" NOT NULL,
    "tat_hours" SMALLINT NOT NULL,
    "partner_code" VARCHAR(40),
    "cod_allowed" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "node_service_areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "node_capacity" (
    "id" BIGSERIAL NOT NULL,
    "warehouse_id" BIGINT NOT NULL,
    "date" DATE NOT NULL,
    "delivery_type" "delivery_type" NOT NULL,
    "max_orders" INTEGER NOT NULL,
    "booked_orders" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "node_capacity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_balances" (
    "id" BIGSERIAL NOT NULL,
    "seller_listing_id" BIGINT NOT NULL,
    "warehouse_id" BIGINT NOT NULL,
    "on_hand" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "damaged" INTEGER NOT NULL DEFAULT 0,
    "safety_stock" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_movements" (
    "id" BIGSERIAL NOT NULL,
    "inventory_balance_id" BIGINT NOT NULL,
    "movement_type" "inventory_movement_type" NOT NULL,
    "on_hand_delta" INTEGER NOT NULL DEFAULT 0,
    "reserved_delta" INTEGER NOT NULL DEFAULT 0,
    "damaged_delta" INTEGER NOT NULL DEFAULT 0,
    "order_item_id" BIGINT,
    "return_request_id" BIGINT,
    "actor_id" BIGINT,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" BIGSERIAL NOT NULL,
    "phone" VARCHAR(15) NOT NULL,
    "email" VARCHAR(160),
    "name" VARCHAR(120),
    "gender" "gender",
    "date_of_birth" DATE,
    "status" "customer_status" NOT NULL DEFAULT 'ACTIVE',
    "phone_verified_at" TIMESTAMP(3),
    "email_verified_at" TIMESTAMP(3),
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_addresses" (
    "id" BIGSERIAL NOT NULL,
    "customer_id" BIGINT NOT NULL,
    "label" "address_label" NOT NULL DEFAULT 'HOME',
    "name" VARCHAR(120) NOT NULL,
    "phone" VARCHAR(15) NOT NULL,
    "address_line1" VARCHAR(200) NOT NULL,
    "address_line2" VARCHAR(200),
    "landmark" VARCHAR(120),
    "city" VARCHAR(80) NOT NULL,
    "state" VARCHAR(80) NOT NULL,
    "state_code" CHAR(2),
    "pincode" CHAR(6) NOT NULL,
    "country" CHAR(2) NOT NULL DEFAULT 'IN',
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "customer_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "carts" (
    "id" BIGSERIAL NOT NULL,
    "customer_id" BIGINT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "carts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cart_items" (
    "id" BIGSERIAL NOT NULL,
    "cart_id" BIGINT NOT NULL,
    "seller_listing_id" BIGINT NOT NULL,
    "quantity" SMALLINT NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cart_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wishlist_items" (
    "id" BIGSERIAL NOT NULL,
    "customer_id" BIGINT NOT NULL,
    "catalog_product_id" BIGINT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wishlist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "orders" (
    "id" BIGSERIAL NOT NULL,
    "order_number" VARCHAR(30) NOT NULL,
    "customer_id" BIGINT NOT NULL,
    "status" "order_status" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "payment_method" "payment_method" NOT NULL,
    "payment_status" "payment_status" NOT NULL DEFAULT 'PENDING',
    "shipping_address" JSONB NOT NULL,
    "ship_pincode" CHAR(6) NOT NULL,
    "ship_state_code" CHAR(2),
    "items_total" DECIMAL(12,2) NOT NULL,
    "discount_total" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "shipping_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "cod_fee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "grand_total" DECIMAL(12,2) NOT NULL,
    "placed_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fulfillment_orders" (
    "id" BIGSERIAL NOT NULL,
    "fulfillment_number" VARCHAR(34) NOT NULL,
    "order_id" BIGINT NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "warehouse_id" BIGINT NOT NULL,
    "delivery_type" "delivery_type" NOT NULL,
    "status" "fulfillment_status" NOT NULL DEFAULT 'CREATED',
    "promised_by" TIMESTAMP(3) NOT NULL,
    "accept_by" TIMESTAMP(3) NOT NULL,
    "pack_by" TIMESTAMP(3) NOT NULL,
    "accepted_at" TIMESTAMP(3),
    "packed_at" TIMESTAMP(3),
    "handed_over_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),
    "cancelled_by" "actor_type",
    "cancel_reason" TEXT,
    "sla_breached" BOOLEAN NOT NULL DEFAULT false,
    "invoice_number" VARCHAR(40),
    "invoice_date" DATE,
    "invoice_file_key" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fulfillment_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" BIGSERIAL NOT NULL,
    "order_id" BIGINT NOT NULL,
    "fulfillment_order_id" BIGINT NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "seller_listing_id" BIGINT NOT NULL,
    "product_variant_id" BIGINT NOT NULL,
    "product_title" VARCHAR(250) NOT NULL,
    "brand_name" VARCHAR(150) NOT NULL,
    "size" VARCHAR(20) NOT NULL,
    "colour" VARCHAR(40) NOT NULL,
    "seller_sku" VARCHAR(120) NOT NULL,
    "image_key" TEXT,
    "hsn_code" VARCHAR(8) NOT NULL,
    "quantity" SMALLINT NOT NULL,
    "mrp" DECIMAL(12,2) NOT NULL,
    "unit_selling_price" DECIMAL(12,2) NOT NULL,
    "discount_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "taxable_value" DECIMAL(12,2) NOT NULL,
    "gst_rate_percent" DECIMAL(5,2) NOT NULL,
    "cgst_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "sgst_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "igst_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(12,2) NOT NULL,
    "status" "order_item_status" NOT NULL DEFAULT 'CONFIRMED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipments" (
    "id" BIGSERIAL NOT NULL,
    "fulfillment_order_id" BIGINT,
    "return_request_id" BIGINT,
    "direction" "shipment_direction" NOT NULL DEFAULT 'FORWARD',
    "partner_code" VARCHAR(40) NOT NULL,
    "ad2ship_reference" VARCHAR(60),
    "awb_number" VARCHAR(40),
    "tracking_url" TEXT,
    "label_file_key" TEXT,
    "status" "shipment_status" NOT NULL DEFAULT 'CREATED',
    "weight_grams" INTEGER,
    "cod_amount" DECIMAL(12,2),
    "shipping_cost" DECIMAL(12,2),
    "picked_up_at" TIMESTAMP(3),
    "delivered_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipment_events" (
    "id" BIGSERIAL NOT NULL,
    "shipment_id" BIGINT NOT NULL,
    "status" "shipment_status" NOT NULL,
    "raw_status" VARCHAR(120),
    "location" VARCHAR(120),
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "payload" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipment_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_events" (
    "id" BIGSERIAL NOT NULL,
    "order_id" BIGINT NOT NULL,
    "fulfillment_order_id" BIGINT,
    "event_type" VARCHAR(40) NOT NULL,
    "from_status" VARCHAR(30),
    "to_status" VARCHAR(30),
    "actor_type" "actor_type" NOT NULL,
    "actor_id" BIGINT,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" BIGSERIAL NOT NULL,
    "order_id" BIGINT NOT NULL,
    "gateway" "payment_gateway" NOT NULL,
    "gateway_order_id" VARCHAR(80) NOT NULL,
    "gateway_payment_id" VARCHAR(80),
    "method" VARCHAR(30),
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "payment_attempt_status" NOT NULL DEFAULT 'CREATED',
    "failure_reason" TEXT,
    "captured_at" TIMESTAMP(3),
    "raw_response" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" BIGSERIAL NOT NULL,
    "order_id" BIGINT NOT NULL,
    "payment_id" BIGINT,
    "order_item_id" BIGINT,
    "return_request_id" BIGINT,
    "amount" DECIMAL(12,2) NOT NULL,
    "mode" "refund_mode" NOT NULL DEFAULT 'SOURCE',
    "status" "refund_status" NOT NULL DEFAULT 'PENDING',
    "gateway_refund_id" VARCHAR(80),
    "reason" TEXT,
    "processed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "return_requests" (
    "id" BIGSERIAL NOT NULL,
    "return_number" VARCHAR(34) NOT NULL,
    "order_item_id" BIGINT NOT NULL,
    "customer_id" BIGINT NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "type" "return_type" NOT NULL,
    "quantity" SMALLINT NOT NULL DEFAULT 1,
    "reason_code" VARCHAR(40) NOT NULL,
    "reason_text" TEXT,
    "image_keys" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "exchange_variant_id" BIGINT,
    "status" "return_status" NOT NULL DEFAULT 'REQUESTED',
    "qc_notes" TEXT,
    "decided_at" TIMESTAMP(3),
    "completed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "return_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_rules" (
    "id" BIGSERIAL NOT NULL,
    "scope" "commission_scope" NOT NULL,
    "category_id" BIGINT,
    "brand_id" BIGINT,
    "seller_id" BIGINT,
    "min_selling_price" DECIMAL(12,2),
    "max_selling_price" DECIMAL(12,2),
    "commission_percent" DECIMAL(5,2) NOT NULL,
    "fixed_fee" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "created_by_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "statutory_rates" (
    "id" BIGSERIAL NOT NULL,
    "code" "statutory_rate_code" NOT NULL,
    "rate_percent" DECIMAL(6,3) NOT NULL,
    "effective_from" DATE NOT NULL,
    "effective_to" DATE,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "statutory_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_ledger_entries" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "entry_type" "ledger_entry_type" NOT NULL,
    "direction" "ledger_direction" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "order_item_id" BIGINT,
    "return_request_id" BIGINT,
    "payout_id" BIGINT,
    "eligible_at" TIMESTAMP(3),
    "note" TEXT,
    "created_by_id" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payouts" (
    "id" BIGSERIAL NOT NULL,
    "seller_id" BIGINT NOT NULL,
    "bank_account_id" BIGINT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "payout_status" NOT NULL DEFAULT 'PENDING',
    "period_from" TIMESTAMP(3) NOT NULL,
    "period_to" TIMESTAMP(3) NOT NULL,
    "utr_number" VARCHAR(40),
    "failure_reason" TEXT,
    "initiated_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_code_key" ON "permissions"("code");

-- CreateIndex
CREATE INDEX "role_permissions_permission_id_idx" ON "role_permissions"("permission_id");

-- CreateIndex
CREATE INDEX "user_roles_role_id_idx" ON "user_roles"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "refresh_tokens_customer_id_idx" ON "refresh_tokens"("customer_id");

-- CreateIndex
CREATE INDEX "otp_codes_destination_purpose_created_at_idx" ON "otp_codes"("destination", "purpose", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "sellers_slug_key" ON "sellers"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "sellers_email_key" ON "sellers"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sellers_pan_key" ON "sellers"("pan");

-- CreateIndex
CREATE INDEX "sellers_onboarding_status_submitted_at_idx" ON "sellers"("onboarding_status", "submitted_at");

-- CreateIndex
CREATE UNIQUE INDEX "seller_users_user_id_key" ON "seller_users"("user_id");

-- CreateIndex
CREATE INDEX "seller_users_seller_id_idx" ON "seller_users"("seller_id");

-- CreateIndex
CREATE INDEX "seller_users_role_id_idx" ON "seller_users"("role_id");

-- CreateIndex
CREATE UNIQUE INDEX "seller_gst_registrations_gstin_key" ON "seller_gst_registrations"("gstin");

-- CreateIndex
CREATE UNIQUE INDEX "seller_gst_registrations_enrolment_id_key" ON "seller_gst_registrations"("enrolment_id");

-- CreateIndex
CREATE UNIQUE INDEX "seller_gst_registrations_seller_id_state_code_key" ON "seller_gst_registrations"("seller_id", "state_code");

-- CreateIndex
CREATE INDEX "seller_documents_seller_id_document_type_idx" ON "seller_documents"("seller_id", "document_type");

-- CreateIndex
CREATE INDEX "seller_documents_gst_registration_id_idx" ON "seller_documents"("gst_registration_id");

-- CreateIndex
CREATE INDEX "seller_documents_brand_id_idx" ON "seller_documents"("brand_id");

-- CreateIndex
CREATE INDEX "seller_bank_accounts_seller_id_idx" ON "seller_bank_accounts"("seller_id");

-- CreateIndex
CREATE INDEX "seller_bank_accounts_account_number_hash_idx" ON "seller_bank_accounts"("account_number_hash");

-- CreateIndex
CREATE UNIQUE INDEX "seller_addresses_seller_id_address_type_key" ON "seller_addresses"("seller_id", "address_type");

-- CreateIndex
CREATE UNIQUE INDEX "seller_agreements_seller_id_agreement_version_key" ON "seller_agreements"("seller_id", "agreement_version");

-- CreateIndex
CREATE INDEX "kyc_verifications_seller_id_check_type_idx" ON "kyc_verifications"("seller_id", "check_type");

-- CreateIndex
CREATE UNIQUE INDEX "kyc_document_requirements_business_type_gst_type_document_t_key" ON "kyc_document_requirements"("business_type", "gst_type", "document_type");

-- CreateIndex
CREATE INDEX "seller_onboarding_events_seller_id_created_at_idx" ON "seller_onboarding_events"("seller_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "categories_slug_key" ON "categories"("slug");

-- CreateIndex
CREATE INDEX "categories_parent_id_idx" ON "categories"("parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "category_attributes_category_id_code_key" ON "category_attributes"("category_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "brands_slug_key" ON "brands"("slug");

-- CreateIndex
CREATE INDEX "brands_owner_seller_id_idx" ON "brands"("owner_seller_id");

-- CreateIndex
CREATE INDEX "seller_brands_brand_id_idx" ON "seller_brands"("brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "seller_brands_seller_id_brand_id_key" ON "seller_brands"("seller_id", "brand_id");

-- CreateIndex
CREATE INDEX "seller_categories_category_id_idx" ON "seller_categories"("category_id");

-- CreateIndex
CREATE UNIQUE INDEX "seller_categories_seller_id_category_id_key" ON "seller_categories"("seller_id", "category_id");

-- CreateIndex
CREATE INDEX "brand_requests_seller_id_idx" ON "brand_requests"("seller_id");

-- CreateIndex
CREATE INDEX "category_requests_seller_id_idx" ON "category_requests"("seller_id");

-- CreateIndex
CREATE INDEX "catalog_products_brand_id_idx" ON "catalog_products"("brand_id");

-- CreateIndex
CREATE INDEX "catalog_products_category_id_gender_catalog_status_idx" ON "catalog_products"("category_id", "gender", "catalog_status");

-- CreateIndex
CREATE INDEX "catalog_products_created_by_seller_id_idx" ON "catalog_products"("created_by_seller_id");

-- CreateIndex
CREATE INDEX "catalog_products_style_group_code_idx" ON "catalog_products"("style_group_code");

-- CreateIndex
CREATE INDEX "catalog_products_attributes_idx" ON "catalog_products" USING GIN ("attributes" jsonb_path_ops);

-- CreateIndex
CREATE INDEX "product_media_catalog_product_id_sort_order_idx" ON "product_media"("catalog_product_id", "sort_order");

-- CreateIndex
CREATE INDEX "size_charts_category_id_brand_id_idx" ON "size_charts"("category_id", "brand_id");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_variant_code_key" ON "product_variants"("variant_code");

-- CreateIndex
CREATE INDEX "product_variants_barcode_idx" ON "product_variants"("barcode");

-- CreateIndex
CREATE UNIQUE INDEX "product_variants_catalog_product_id_size_key" ON "product_variants"("catalog_product_id", "size");

-- CreateIndex
CREATE INDEX "seller_listings_product_variant_id_listing_status_idx" ON "seller_listings"("product_variant_id", "listing_status");

-- CreateIndex
CREATE UNIQUE INDEX "seller_listings_seller_id_seller_sku_key" ON "seller_listings"("seller_id", "seller_sku");

-- CreateIndex
CREATE UNIQUE INDEX "seller_listings_seller_id_product_variant_id_key" ON "seller_listings"("seller_id", "product_variant_id");

-- CreateIndex
CREATE INDEX "tax_rules_hsn_prefix_effective_from_idx" ON "tax_rules"("hsn_prefix", "effective_from");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_code_key" ON "warehouses"("code");

-- CreateIndex
CREATE INDEX "warehouses_seller_id_idx" ON "warehouses"("seller_id");

-- CreateIndex
CREATE INDEX "warehouses_gst_registration_id_idx" ON "warehouses"("gst_registration_id");

-- CreateIndex
CREATE INDEX "warehouses_pincode_idx" ON "warehouses"("pincode");

-- CreateIndex
CREATE INDEX "warehouses_same_day_status_idx" ON "warehouses"("same_day_status");

-- CreateIndex
CREATE INDEX "node_service_areas_pincode_delivery_type_is_active_idx" ON "node_service_areas"("pincode", "delivery_type", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "node_service_areas_warehouse_id_pincode_delivery_type_key" ON "node_service_areas"("warehouse_id", "pincode", "delivery_type");

-- CreateIndex
CREATE UNIQUE INDEX "node_capacity_warehouse_id_date_delivery_type_key" ON "node_capacity"("warehouse_id", "date", "delivery_type");

-- CreateIndex
CREATE INDEX "inventory_balances_warehouse_id_idx" ON "inventory_balances"("warehouse_id");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_balances_seller_listing_id_warehouse_id_key" ON "inventory_balances"("seller_listing_id", "warehouse_id");

-- CreateIndex
CREATE INDEX "inventory_movements_inventory_balance_id_created_at_idx" ON "inventory_movements"("inventory_balance_id", "created_at");

-- CreateIndex
CREATE INDEX "inventory_movements_order_item_id_idx" ON "inventory_movements"("order_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "customers_phone_key" ON "customers"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "customers_email_key" ON "customers"("email");

-- CreateIndex
CREATE INDEX "customer_addresses_customer_id_idx" ON "customer_addresses"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "carts_customer_id_key" ON "carts"("customer_id");

-- CreateIndex
CREATE INDEX "cart_items_seller_listing_id_idx" ON "cart_items"("seller_listing_id");

-- CreateIndex
CREATE UNIQUE INDEX "cart_items_cart_id_seller_listing_id_key" ON "cart_items"("cart_id", "seller_listing_id");

-- CreateIndex
CREATE INDEX "wishlist_items_catalog_product_id_idx" ON "wishlist_items"("catalog_product_id");

-- CreateIndex
CREATE UNIQUE INDEX "wishlist_items_customer_id_catalog_product_id_key" ON "wishlist_items"("customer_id", "catalog_product_id");

-- CreateIndex
CREATE UNIQUE INDEX "orders_order_number_key" ON "orders"("order_number");

-- CreateIndex
CREATE INDEX "orders_customer_id_created_at_idx" ON "orders"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "orders_status_created_at_idx" ON "orders"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "fulfillment_orders_fulfillment_number_key" ON "fulfillment_orders"("fulfillment_number");

-- CreateIndex
CREATE UNIQUE INDEX "fulfillment_orders_invoice_number_key" ON "fulfillment_orders"("invoice_number");

-- CreateIndex
CREATE INDEX "fulfillment_orders_order_id_idx" ON "fulfillment_orders"("order_id");

-- CreateIndex
CREATE INDEX "fulfillment_orders_seller_id_status_created_at_idx" ON "fulfillment_orders"("seller_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "fulfillment_orders_warehouse_id_status_idx" ON "fulfillment_orders"("warehouse_id", "status");

-- CreateIndex
CREATE INDEX "fulfillment_orders_status_accept_by_idx" ON "fulfillment_orders"("status", "accept_by");

-- CreateIndex
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");

-- CreateIndex
CREATE INDEX "order_items_fulfillment_order_id_idx" ON "order_items"("fulfillment_order_id");

-- CreateIndex
CREATE INDEX "order_items_seller_id_created_at_idx" ON "order_items"("seller_id", "created_at");

-- CreateIndex
CREATE INDEX "order_items_seller_listing_id_idx" ON "order_items"("seller_listing_id");

-- CreateIndex
CREATE INDEX "order_items_product_variant_id_idx" ON "order_items"("product_variant_id");

-- CreateIndex
CREATE INDEX "shipments_fulfillment_order_id_idx" ON "shipments"("fulfillment_order_id");

-- CreateIndex
CREATE INDEX "shipments_return_request_id_idx" ON "shipments"("return_request_id");

-- CreateIndex
CREATE INDEX "shipments_awb_number_idx" ON "shipments"("awb_number");

-- CreateIndex
CREATE INDEX "shipment_events_shipment_id_occurred_at_idx" ON "shipment_events"("shipment_id", "occurred_at");

-- CreateIndex
CREATE INDEX "order_events_order_id_created_at_idx" ON "order_events"("order_id", "created_at");

-- CreateIndex
CREATE INDEX "order_events_fulfillment_order_id_idx" ON "order_events"("fulfillment_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_gateway_payment_id_key" ON "payments"("gateway_payment_id");

-- CreateIndex
CREATE INDEX "payments_order_id_idx" ON "payments"("order_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_gateway_gateway_order_id_key" ON "payments"("gateway", "gateway_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_gateway_refund_id_key" ON "refunds"("gateway_refund_id");

-- CreateIndex
CREATE INDEX "refunds_order_id_idx" ON "refunds"("order_id");

-- CreateIndex
CREATE INDEX "refunds_payment_id_idx" ON "refunds"("payment_id");

-- CreateIndex
CREATE INDEX "refunds_order_item_id_idx" ON "refunds"("order_item_id");

-- CreateIndex
CREATE INDEX "refunds_return_request_id_idx" ON "refunds"("return_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "return_requests_return_number_key" ON "return_requests"("return_number");

-- CreateIndex
CREATE INDEX "return_requests_order_item_id_idx" ON "return_requests"("order_item_id");

-- CreateIndex
CREATE INDEX "return_requests_seller_id_status_idx" ON "return_requests"("seller_id", "status");

-- CreateIndex
CREATE INDEX "return_requests_customer_id_created_at_idx" ON "return_requests"("customer_id", "created_at");

-- CreateIndex
CREATE INDEX "return_requests_exchange_variant_id_idx" ON "return_requests"("exchange_variant_id");

-- CreateIndex
CREATE INDEX "commission_rules_scope_effective_from_idx" ON "commission_rules"("scope", "effective_from");

-- CreateIndex
CREATE INDEX "commission_rules_category_id_idx" ON "commission_rules"("category_id");

-- CreateIndex
CREATE INDEX "commission_rules_brand_id_idx" ON "commission_rules"("brand_id");

-- CreateIndex
CREATE INDEX "commission_rules_seller_id_idx" ON "commission_rules"("seller_id");

-- CreateIndex
CREATE UNIQUE INDEX "statutory_rates_code_effective_from_key" ON "statutory_rates"("code", "effective_from");

-- CreateIndex
CREATE INDEX "seller_ledger_entries_seller_id_created_at_idx" ON "seller_ledger_entries"("seller_id", "created_at");

-- CreateIndex
CREATE INDEX "seller_ledger_entries_order_item_id_idx" ON "seller_ledger_entries"("order_item_id");

-- CreateIndex
CREATE INDEX "seller_ledger_entries_return_request_id_idx" ON "seller_ledger_entries"("return_request_id");

-- CreateIndex
CREATE INDEX "seller_ledger_entries_payout_id_idx" ON "seller_ledger_entries"("payout_id");

-- CreateIndex
CREATE INDEX "payouts_seller_id_created_at_idx" ON "payouts"("seller_id", "created_at");

-- CreateIndex
CREATE INDEX "payouts_bank_account_id_idx" ON "payouts"("bank_account_id");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_users" ADD CONSTRAINT "seller_users_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_users" ADD CONSTRAINT "seller_users_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_users" ADD CONSTRAINT "seller_users_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_gst_registrations" ADD CONSTRAINT "seller_gst_registrations_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_documents" ADD CONSTRAINT "seller_documents_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_documents" ADD CONSTRAINT "seller_documents_gst_registration_id_fkey" FOREIGN KEY ("gst_registration_id") REFERENCES "seller_gst_registrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_documents" ADD CONSTRAINT "seller_documents_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_bank_accounts" ADD CONSTRAINT "seller_bank_accounts_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_addresses" ADD CONSTRAINT "seller_addresses_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_agreements" ADD CONSTRAINT "seller_agreements_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kyc_verifications" ADD CONSTRAINT "kyc_verifications_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_onboarding_events" ADD CONSTRAINT "seller_onboarding_events_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_attributes" ADD CONSTRAINT "category_attributes_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brands" ADD CONSTRAINT "brands_owner_seller_id_fkey" FOREIGN KEY ("owner_seller_id") REFERENCES "sellers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_brands" ADD CONSTRAINT "seller_brands_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_brands" ADD CONSTRAINT "seller_brands_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_categories" ADD CONSTRAINT "seller_categories_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_categories" ADD CONSTRAINT "seller_categories_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "brand_requests" ADD CONSTRAINT "brand_requests_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_requests" ADD CONSTRAINT "category_requests_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "category_requests" ADD CONSTRAINT "category_requests_parent_category_id_fkey" FOREIGN KEY ("parent_category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog_products" ADD CONSTRAINT "catalog_products_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog_products" ADD CONSTRAINT "catalog_products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog_products" ADD CONSTRAINT "catalog_products_created_by_seller_id_fkey" FOREIGN KEY ("created_by_seller_id") REFERENCES "sellers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalog_products" ADD CONSTRAINT "catalog_products_size_chart_id_fkey" FOREIGN KEY ("size_chart_id") REFERENCES "size_charts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_media" ADD CONSTRAINT "product_media_catalog_product_id_fkey" FOREIGN KEY ("catalog_product_id") REFERENCES "catalog_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "size_charts" ADD CONSTRAINT "size_charts_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "size_charts" ADD CONSTRAINT "size_charts_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "size_charts" ADD CONSTRAINT "size_charts_created_by_seller_id_fkey" FOREIGN KEY ("created_by_seller_id") REFERENCES "sellers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_catalog_product_id_fkey" FOREIGN KEY ("catalog_product_id") REFERENCES "catalog_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_listings" ADD CONSTRAINT "seller_listings_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_listings" ADD CONSTRAINT "seller_listings_product_variant_id_fkey" FOREIGN KEY ("product_variant_id") REFERENCES "product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_gst_registration_id_fkey" FOREIGN KEY ("gst_registration_id") REFERENCES "seller_gst_registrations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "node_service_areas" ADD CONSTRAINT "node_service_areas_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "node_capacity" ADD CONSTRAINT "node_capacity_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_seller_listing_id_fkey" FOREIGN KEY ("seller_listing_id") REFERENCES "seller_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_inventory_balance_id_fkey" FOREIGN KEY ("inventory_balance_id") REFERENCES "inventory_balances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "carts" ADD CONSTRAINT "carts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_fkey" FOREIGN KEY ("cart_id") REFERENCES "carts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_seller_listing_id_fkey" FOREIGN KEY ("seller_listing_id") REFERENCES "seller_listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_catalog_product_id_fkey" FOREIGN KEY ("catalog_product_id") REFERENCES "catalog_products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fulfillment_orders" ADD CONSTRAINT "fulfillment_orders_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fulfillment_orders" ADD CONSTRAINT "fulfillment_orders_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fulfillment_orders" ADD CONSTRAINT "fulfillment_orders_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_fulfillment_order_id_fkey" FOREIGN KEY ("fulfillment_order_id") REFERENCES "fulfillment_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_seller_listing_id_fkey" FOREIGN KEY ("seller_listing_id") REFERENCES "seller_listings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_variant_id_fkey" FOREIGN KEY ("product_variant_id") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_fulfillment_order_id_fkey" FOREIGN KEY ("fulfillment_order_id") REFERENCES "fulfillment_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipments" ADD CONSTRAINT "shipments_return_request_id_fkey" FOREIGN KEY ("return_request_id") REFERENCES "return_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipment_events" ADD CONSTRAINT "shipment_events_shipment_id_fkey" FOREIGN KEY ("shipment_id") REFERENCES "shipments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_fulfillment_order_id_fkey" FOREIGN KEY ("fulfillment_order_id") REFERENCES "fulfillment_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_return_request_id_fkey" FOREIGN KEY ("return_request_id") REFERENCES "return_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_exchange_variant_id_fkey" FOREIGN KEY ("exchange_variant_id") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_ledger_entries" ADD CONSTRAINT "seller_ledger_entries_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_ledger_entries" ADD CONSTRAINT "seller_ledger_entries_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_ledger_entries" ADD CONSTRAINT "seller_ledger_entries_return_request_id_fkey" FOREIGN KEY ("return_request_id") REFERENCES "return_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "seller_ledger_entries" ADD CONSTRAINT "seller_ledger_entries_payout_id_fkey" FOREIGN KEY ("payout_id") REFERENCES "payouts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_seller_id_fkey" FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_bank_account_id_fkey" FOREIGN KEY ("bank_account_id") REFERENCES "seller_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- =====================================================================
-- Manual constraints — Prisma schema cannot express these.
-- If you ever regenerate this baseline, keep this block.
-- =====================================================================

-- refresh_tokens: belongs to exactly one principal (staff user OR customer)
ALTER TABLE "refresh_tokens"
  ADD CONSTRAINT "refresh_tokens_one_principal_chk" CHECK (num_nonnulls("user_id", "customer_id") = 1);

-- sellers: PAN format
ALTER TABLE "sellers"
  ADD CONSTRAINT "sellers_pan_format_chk" CHECK ("pan" IS NULL OR "pan" ~ '^[A-Z]{5}[0-9]{4}[A-Z]$');

-- seller_gst_registrations: GSTIN for REGULAR/COMPOSITION, enrolment ID for non-GST sellers
ALTER TABLE "seller_gst_registrations"
  ADD CONSTRAINT "seller_gst_registrations_identifier_chk" CHECK (
    ("type" = 'UNREGISTERED_ENROLLED' AND "enrolment_id" IS NOT NULL AND "gstin" IS NULL)
    OR ("type" <> 'UNREGISTERED_ENROLLED' AND "gstin" IS NOT NULL AND "enrolment_id" IS NULL)
  ),
  ADD CONSTRAINT "seller_gst_registrations_gstin_format_chk" CHECK (
    "gstin" IS NULL OR "gstin" ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  ),
  ADD CONSTRAINT "seller_gst_registrations_state_code_chk" CHECK ("state_code" ~ '^[0-9]{2}$');

-- seller_documents: one CURRENT document per (seller, type, gst registration, brand)
CREATE UNIQUE INDEX "seller_documents_one_current_uq"
  ON "seller_documents" ("seller_id", "document_type", COALESCE("gst_registration_id", 0), COALESCE("brand_id", 0))
  WHERE "is_current";

-- seller_bank_accounts: one primary account per seller; IFSC format
CREATE UNIQUE INDEX "seller_bank_accounts_one_primary_uq"
  ON "seller_bank_accounts" ("seller_id")
  WHERE "is_primary";
ALTER TABLE "seller_bank_accounts"
  ADD CONSTRAINT "seller_bank_accounts_ifsc_format_chk" CHECK ("ifsc_code" ~ '^[A-Z]{4}0[A-Z0-9]{6}$');

-- warehouses: one default node per seller; same-day needs geo + cutoff; formats
CREATE UNIQUE INDEX "warehouses_one_default_per_seller_uq"
  ON "warehouses" ("seller_id")
  WHERE "is_default" AND "deleted_at" IS NULL AND "seller_id" IS NOT NULL;
ALTER TABLE "warehouses"
  ADD CONSTRAINT "warehouses_same_day_ready_chk" CHECK (
    "same_day_status" <> 'APPROVED'
    OR ("latitude" IS NOT NULL AND "longitude" IS NOT NULL AND "same_day_cutoff" IS NOT NULL)
  ),
  ADD CONSTRAINT "warehouses_time_format_chk" CHECK (
    "open_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND "close_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND ("same_day_cutoff" IS NULL OR "same_day_cutoff" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  ),
  ADD CONSTRAINT "warehouses_pincode_format_chk" CHECK ("pincode" ~ '^[1-9][0-9]{5}$'),
  ADD CONSTRAINT "warehouses_geo_range_chk" CHECK (
    ("latitude" IS NULL OR "latitude" BETWEEN -90 AND 90)
    AND ("longitude" IS NULL OR "longitude" BETWEEN -180 AND 180)
  );

-- customer_addresses: one default address per customer
CREATE UNIQUE INDEX "customer_addresses_one_default_uq"
  ON "customer_addresses" ("customer_id")
  WHERE "is_default" AND "deleted_at" IS NULL;

-- seller_listings: cannot sell above MRP
ALTER TABLE "seller_listings"
  ADD CONSTRAINT "seller_listings_price_chk" CHECK ("selling_price" > 0 AND "selling_price" <= "mrp");

-- inventory_balances: never negative, reserved never above on hand
ALTER TABLE "inventory_balances"
  ADD CONSTRAINT "inventory_balances_non_negative_chk" CHECK (
    "on_hand" >= 0 AND "reserved" >= 0 AND "damaged" >= 0 AND "safety_stock" >= 0 AND "reserved" <= "on_hand"
  );

-- node_capacity
ALTER TABLE "node_capacity"
  ADD CONSTRAINT "node_capacity_non_negative_chk" CHECK ("max_orders" >= 0 AND "booked_orders" >= 0);

-- quantities
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_quantity_chk" CHECK ("quantity" > 0);
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_quantity_chk" CHECK ("quantity" > 0);
ALTER TABLE "return_requests" ADD CONSTRAINT "return_requests_quantity_chk" CHECK ("quantity" > 0);

-- seller ledger: direction carries the sign, amount is always positive
ALTER TABLE "seller_ledger_entries"
  ADD CONSTRAINT "seller_ledger_entries_amount_chk" CHECK ("amount" > 0);

-- commission_rules: scope must match the id that is set
ALTER TABLE "commission_rules"
  ADD CONSTRAINT "commission_rules_scope_chk" CHECK (
    ("scope" = 'DEFAULT' AND "category_id" IS NULL AND "brand_id" IS NULL AND "seller_id" IS NULL)
    OR ("scope" = 'CATEGORY' AND "category_id" IS NOT NULL AND "brand_id" IS NULL AND "seller_id" IS NULL)
    OR ("scope" = 'BRAND' AND "brand_id" IS NOT NULL AND "seller_id" IS NULL)
    OR ("scope" = 'SELLER' AND "seller_id" IS NOT NULL)
  ),
  ADD CONSTRAINT "commission_rules_percent_chk" CHECK ("commission_percent" >= 0 AND "commission_percent" <= 100);
