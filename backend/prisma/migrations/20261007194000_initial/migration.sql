-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "trevio";
-- Keep the application schema first, but retain public in the search path so
-- Prisma can update its migration ledger there after applying this migration.
SET search_path = trevio, public, pg_catalog;

-- CreateEnum
CREATE TYPE "ResourceStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "MembershipRole" AS ENUM ('ADMIN', 'EMPLOYEE');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "EmployeeStatus" AS ENUM ('INVITED', 'ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "TreasuryStatus" AS ENUM ('PROVISIONING', 'ACTIVE', 'INACTIVE', 'PROVISIONING_FAILED');

-- CreateEnum
CREATE TYPE "PeriodType" AS ENUM ('MONTHLY', 'WEEKLY', 'ONE_TIME');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('REQUESTED', 'APPROVED', 'SUBMITTING', 'SUBMITTED', 'CONFIRMED', 'DECLINED', 'CANCELLED', 'FAILED');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'CONSUMED', 'RELEASED');

-- CreateEnum
CREATE TYPE "BlockchainKind" AS ENUM ('EXPENSE_PAYMENT', 'TREASURY_DEPOSIT', 'SANDBOX_TOPUP');

-- CreateEnum
CREATE TYPE "BlockchainStatus" AS ENUM ('PREPARED', 'SUBMITTED', 'FINALIZED', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('READY', 'RUNNING', 'WAITING', 'DONE', 'INTERVENTION');

-- CreateEnum
CREATE TYPE "TopUpStatus" AS ENUM ('AWAITING_PAYMENT', 'PAYMENT_CONFIRMED', 'DELIVERING', 'COMPLETED', 'EXPIRED', 'CANCELLED', 'DELIVERY_FAILED');

-- CreateEnum
CREATE TYPE "OutboxKind" AS ENUM ('INVITATION_DELIVERY', 'TREASURY_PROVISIONING', 'TREASURY_SYNC');

-- CreateEnum
CREATE TYPE "ObservationStatus" AS ENUM ('RECONCILED', 'UNRECONCILED');

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('PROCESSED', 'REQUIRES_RECONCILIATION');

-- CreateTable
CREATE TABLE "companies" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "legal_name" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memberships" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "auth_user_id" UUID NOT NULL,
    "role" "MembershipRole" NOT NULL,
    "status" "ResourceStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "auth_user_id" UUID,
    "name" TEXT NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "department" TEXT,
    "job_title" TEXT,
    "status" "EmployeeStatus" NOT NULL DEFAULT 'INVITED',
    "active_policy_id" UUID,
    "authorization_epoch" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "accepted_by_user_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "treasuries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" "TreasuryStatus" NOT NULL DEFAULT 'PROVISIONING',
    "network" TEXT NOT NULL DEFAULT 'devnet',
    "wallet_address" TEXT NOT NULL,
    "token_mint" TEXT NOT NULL,
    "signer_reference" TEXT NOT NULL,
    "attempt_version" INTEGER NOT NULL DEFAULT 0,
    "deposit_checkpoint" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "treasuries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "treasury_signers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "treasury_id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "encrypted_envelope" JSONB NOT NULL,
    "key_version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "treasury_signers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "treasury_balance_observations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "treasury_id" UUID NOT NULL,
    "amount_atomic" BIGINT NOT NULL,
    "slot" BIGINT NOT NULL,
    "observed_at" TIMESTAMPTZ(6) NOT NULL,
    "commitment" TEXT NOT NULL DEFAULT 'finalized',
    "status" "ObservationStatus" NOT NULL,
    "attempt_version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "treasury_balance_observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalized_name" TEXT NOT NULL,
    "description" TEXT,
    "status" "ResourceStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "category_budgets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "treasury_id" UUID NOT NULL,
    "monthly_limit_atomic" BIGINT,
    "status" "ResourceStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "category_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spending_policies" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" "ResourceStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "period_type" "PeriodType" NOT NULL,
    "period_limit_atomic" BIGINT NOT NULL,
    "overage_allowance_atomic" BIGINT NOT NULL DEFAULT 0,
    "single_transaction_limit_atomic" BIGINT,
    "daily_limit_atomic" BIGINT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spending_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "policy_categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "policy_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spending_accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "treasury_id" UUID NOT NULL,
    "active_assignment_id" UUID,
    "name" TEXT NOT NULL,
    "status" "ResourceStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spending_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spending_account_assignments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "spending_account_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "treasury_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spending_account_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_period_transitions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "from_period_type" "PeriodType" NOT NULL,
    "to_period_type" "PeriodType" NOT NULL,
    "source_period_start" TIMESTAMPTZ(6) NOT NULL,
    "source_period_end" TIMESTAMPTZ(6),
    "target_period_start" TIMESTAMPTZ(6) NOT NULL,
    "target_period_end" TIMESTAMPTZ(6),
    "guard_until" TIMESTAMPTZ(6),
    "effective_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_period_transitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "spending_account_id" UUID NOT NULL,
    "spending_account_assignment_id" UUID NOT NULL,
    "treasury_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "category_budget_id" UUID NOT NULL,
    "amount_atomic" BIGINT NOT NULL,
    "recipient_wallet_address" TEXT NOT NULL,
    "merchant_name" TEXT,
    "description" TEXT,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'REQUESTED',
    "policy_id" UUID,
    "policy_version" INTEGER,
    "policy_snapshot" JSONB,
    "policy_evaluation" JSONB,
    "current_evaluation_id" UUID,
    "idempotency_key" VARCHAR(200) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "decline_code" TEXT,
    "decline_reason" TEXT,
    "reserved_at" TIMESTAMPTZ(6),
    "policy_period_start" TIMESTAMPTZ(6),
    "policy_period_end" TIMESTAMPTZ(6),
    "daily_period_start" TIMESTAMPTZ(6),
    "daily_period_end" TIMESTAMPTZ(6),
    "budget_period_start" TIMESTAMPTZ(6),
    "budget_period_end" TIMESTAMPTZ(6),
    "settled_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_evaluations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "expense_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "policy_id" UUID,
    "policy_version" INTEGER,
    "policy_snapshot" JSONB NOT NULL,
    "evaluation" JSONB NOT NULL,
    "approved" BOOLEAN NOT NULL,
    "evaluated_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_evaluations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_reservations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "expense_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "treasury_id" UUID NOT NULL,
    "category_budget_id" UUID NOT NULL,
    "amount_atomic" BIGINT NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "policy_period_start" TIMESTAMPTZ(6) NOT NULL,
    "policy_period_end" TIMESTAMPTZ(6),
    "daily_period_start" TIMESTAMPTZ(6) NOT NULL,
    "daily_period_end" TIMESTAMPTZ(6) NOT NULL,
    "budget_period_start" TIMESTAMPTZ(6) NOT NULL,
    "budget_period_end" TIMESTAMPTZ(6) NOT NULL,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "blockchain_transactions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "treasury_id" UUID NOT NULL,
    "expense_id" UUID,
    "top_up_order_id" UUID,
    "kind" "BlockchainKind" NOT NULL,
    "network" TEXT NOT NULL DEFAULT 'devnet',
    "token_mint" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "signed_transaction" TEXT,
    "recent_blockhash" TEXT,
    "last_valid_block_height" BIGINT,
    "source_wallet_address" TEXT NOT NULL,
    "destination_wallet_address" TEXT NOT NULL,
    "source_token_account_address" TEXT,
    "destination_token_account_address" TEXT,
    "amount_atomic" BIGINT NOT NULL,
    "status" "BlockchainStatus" NOT NULL DEFAULT 'PREPARED',
    "slot" BIGINT,
    "instruction_index" INTEGER,
    "submitted_at" TIMESTAMPTZ(6),
    "finalized_at" TIMESTAMPTZ(6),
    "failure_code" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "blockchain_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "topup_quotes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "treasury_id" UUID NOT NULL,
    "fiat_amount_cents" BIGINT NOT NULL,
    "network_fee_cents" BIGINT NOT NULL,
    "service_fee_cents" BIGINT NOT NULL,
    "exchange_rate" DECIMAL(20,8) NOT NULL,
    "usdc_amount_atomic" BIGINT NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'SANDBOX',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "topup_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "topup_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "treasury_id" UUID NOT NULL,
    "quote_id" UUID NOT NULL,
    "provider_reference" TEXT NOT NULL,
    "status" "TopUpStatus" NOT NULL DEFAULT 'AWAITING_PAYMENT',
    "pix_payload" TEXT NOT NULL,
    "payment_expires_at" TIMESTAMPTZ(6) NOT NULL,
    "paid_at" TIMESTAMPTZ(6),
    "settled_at" TIMESTAMPTZ(6),
    "idempotency_key" VARCHAR(200) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "topup_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_jobs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "expense_id" UUID,
    "top_up_order_id" UUID,
    "status" "JobStatus" NOT NULL DEFAULT 'READY',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_run_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_token" UUID,
    "lease_until" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sandbox_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "top_up_order_id" UUID NOT NULL,
    "event_id" TEXT NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "EventStatus" NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sandbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "operation" TEXT NOT NULL,
    "key" VARCHAR(200) NOT NULL,
    "request_hash" CHAR(64) NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "employee_id" UUID,
    "resource_id" UUID,
    "response_status" INTEGER NOT NULL,
    "response" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbox_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "kind" "OutboxKind" NOT NULL,
    "deduplication_key" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'READY',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_run_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lease_token" UUID,
    "lease_until" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "outbox_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "company_id" UUID NOT NULL,
    "actor_user_id" UUID,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" UUID NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "memberships_company_id_id_key" ON "memberships"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "memberships_company_id_auth_user_id_key" ON "memberships"("company_id", "auth_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_id_key" ON "employees"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_email_key" ON "employees"("company_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "employees_company_id_auth_user_id_key" ON "employees"("company_id", "auth_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_token_hash_key" ON "invitations"("token_hash");

-- CreateIndex
CREATE INDEX "invitations_company_id_employee_id_status_idx" ON "invitations"("company_id", "employee_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_company_id_id_key" ON "invitations"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "treasuries_signer_reference_key" ON "treasuries"("signer_reference");

-- CreateIndex
CREATE UNIQUE INDEX "treasuries_company_id_id_key" ON "treasuries"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "treasuries_network_wallet_address_key" ON "treasuries"("network", "wallet_address");

-- CreateIndex
CREATE UNIQUE INDEX "treasury_signers_reference_key" ON "treasury_signers"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "treasury_signers_company_id_id_key" ON "treasury_signers"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "treasury_signers_company_id_treasury_id_key" ON "treasury_signers"("company_id", "treasury_id");

-- CreateIndex
CREATE INDEX "treasury_balance_observations_company_id_treasury_id_observ_idx" ON "treasury_balance_observations"("company_id", "treasury_id", "observed_at");

-- CreateIndex
CREATE UNIQUE INDEX "treasury_balance_observations_company_id_id_key" ON "treasury_balance_observations"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "treasury_balance_observations_company_id_treasury_id_slot_key" ON "treasury_balance_observations"("company_id", "treasury_id", "slot");

-- CreateIndex
CREATE UNIQUE INDEX "categories_company_id_id_key" ON "categories"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_company_id_normalized_name_key" ON "categories"("company_id", "normalized_name");

-- CreateIndex
CREATE UNIQUE INDEX "category_budgets_company_id_id_key" ON "category_budgets"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "category_budgets_company_id_treasury_id_category_id_key" ON "category_budgets"("company_id", "treasury_id", "category_id");

-- CreateIndex
CREATE UNIQUE INDEX "category_budgets_company_id_id_treasury_id_category_id_key" ON "category_budgets"("company_id", "id", "treasury_id", "category_id");

-- CreateIndex
CREATE UNIQUE INDEX "spending_policies_company_id_id_key" ON "spending_policies"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "policy_categories_company_id_id_key" ON "policy_categories"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "policy_categories_policy_id_category_id_key" ON "policy_categories"("policy_id", "category_id");

-- CreateIndex
CREATE UNIQUE INDEX "spending_accounts_company_id_id_key" ON "spending_accounts"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "spending_accounts_company_id_employee_id_key" ON "spending_accounts"("company_id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "spending_accounts_company_id_id_employee_id_key" ON "spending_accounts"("company_id", "id", "employee_id");

-- CreateIndex
CREATE UNIQUE INDEX "spending_account_assignments_company_id_id_key" ON "spending_account_assignments"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "spending_account_assignments_company_id_spending_account_id_key" ON "spending_account_assignments"("company_id", "spending_account_id", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "spending_account_assignments_company_id_id_employee_id_spen_key" ON "spending_account_assignments"("company_id", "id", "employee_id", "spending_account_id", "treasury_id");

-- CreateIndex
CREATE INDEX "employee_period_transitions_company_id_employee_id_effectiv_idx" ON "employee_period_transitions"("company_id", "employee_id", "effective_at");

-- CreateIndex
CREATE UNIQUE INDEX "employee_period_transitions_company_id_id_key" ON "employee_period_transitions"("company_id", "id");

-- CreateIndex
CREATE INDEX "expenses_company_id_created_at_id_idx" ON "expenses"("company_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "expenses_company_id_employee_id_policy_period_start_idx" ON "expenses"("company_id", "employee_id", "policy_period_start");

-- CreateIndex
CREATE INDEX "expenses_company_id_treasury_id_status_idx" ON "expenses"("company_id", "treasury_id", "status");

-- CreateIndex
CREATE INDEX "expenses_company_id_category_budget_id_budget_period_start_idx" ON "expenses"("company_id", "category_budget_id", "budget_period_start");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_company_id_id_key" ON "expenses"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_company_id_idempotency_key_key" ON "expenses"("company_id", "idempotency_key");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_company_id_id_employee_id_treasury_id_category_bud_key" ON "expenses"("company_id", "id", "employee_id", "treasury_id", "category_budget_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_evaluations_company_id_id_key" ON "expense_evaluations"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_evaluations_company_id_expense_id_version_key" ON "expense_evaluations"("company_id", "expense_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "expense_evaluations_company_id_id_expense_id_key" ON "expense_evaluations"("company_id", "id", "expense_id");

-- CreateIndex
CREATE INDEX "expense_reservations_company_id_treasury_id_status_idx" ON "expense_reservations"("company_id", "treasury_id", "status");

-- CreateIndex
CREATE INDEX "expense_reservations_company_id_employee_id_policy_period_s_idx" ON "expense_reservations"("company_id", "employee_id", "policy_period_start");

-- CreateIndex
CREATE INDEX "expense_reservations_company_id_category_budget_id_budget_p_idx" ON "expense_reservations"("company_id", "category_budget_id", "budget_period_start");

-- CreateIndex
CREATE UNIQUE INDEX "expense_reservations_company_id_id_key" ON "expense_reservations"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_reservations_company_id_expense_id_key" ON "expense_reservations"("company_id", "expense_id");

-- CreateIndex
CREATE INDEX "blockchain_transactions_company_id_treasury_id_created_at_i_idx" ON "blockchain_transactions"("company_id", "treasury_id", "created_at", "id");

-- CreateIndex
CREATE INDEX "blockchain_transactions_company_id_expense_id_status_idx" ON "blockchain_transactions"("company_id", "expense_id", "status");

-- CreateIndex
CREATE INDEX "blockchain_transactions_company_id_top_up_order_id_status_idx" ON "blockchain_transactions"("company_id", "top_up_order_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "blockchain_transactions_company_id_id_key" ON "blockchain_transactions"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "blockchain_transactions_network_signature_key" ON "blockchain_transactions"("network", "signature");

-- CreateIndex
CREATE UNIQUE INDEX "topup_quotes_company_id_id_key" ON "topup_quotes"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "topup_quotes_company_id_id_treasury_id_key" ON "topup_quotes"("company_id", "id", "treasury_id");

-- CreateIndex
CREATE UNIQUE INDEX "topup_orders_quote_id_key" ON "topup_orders"("quote_id");

-- CreateIndex
CREATE UNIQUE INDEX "topup_orders_provider_reference_key" ON "topup_orders"("provider_reference");

-- CreateIndex
CREATE INDEX "topup_orders_company_id_treasury_id_created_at_id_idx" ON "topup_orders"("company_id", "treasury_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "topup_orders_company_id_id_key" ON "topup_orders"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "topup_orders_company_id_idempotency_key_key" ON "topup_orders"("company_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "payment_jobs_status_next_run_at_lease_until_idx" ON "payment_jobs"("status", "next_run_at", "lease_until");

-- CreateIndex
CREATE UNIQUE INDEX "payment_jobs_company_id_id_key" ON "payment_jobs"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_jobs_company_id_expense_id_key" ON "payment_jobs"("company_id", "expense_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_jobs_company_id_top_up_order_id_key" ON "payment_jobs"("company_id", "top_up_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "sandbox_events_event_id_key" ON "sandbox_events"("event_id");

-- CreateIndex
CREATE INDEX "sandbox_events_company_id_top_up_order_id_idx" ON "sandbox_events"("company_id", "top_up_order_id");

-- CreateIndex
CREATE UNIQUE INDEX "sandbox_events_company_id_id_key" ON "sandbox_events"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_records_company_id_id_key" ON "idempotency_records"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "idempotency_records_company_id_operation_key_key" ON "idempotency_records"("company_id", "operation", "key");

-- CreateIndex
CREATE INDEX "outbox_messages_status_next_run_at_lease_until_idx" ON "outbox_messages"("status", "next_run_at", "lease_until");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_messages_company_id_id_key" ON "outbox_messages"("company_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "outbox_messages_company_id_kind_deduplication_key_key" ON "outbox_messages"("company_id", "kind", "deduplication_key");

-- CreateIndex
CREATE INDEX "audit_events_company_id_created_at_id_idx" ON "audit_events"("company_id", "created_at", "id");

-- CreateIndex
CREATE UNIQUE INDEX "audit_events_company_id_id_key" ON "audit_events"("company_id", "id");

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_company_id_active_policy_id_fkey" FOREIGN KEY ("company_id", "active_policy_id") REFERENCES "spending_policies"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_company_id_employee_id_fkey" FOREIGN KEY ("company_id", "employee_id") REFERENCES "employees"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "treasuries" ADD CONSTRAINT "treasuries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "treasury_signers" ADD CONSTRAINT "treasury_signers_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "treasury_signers" ADD CONSTRAINT "treasury_signers_company_id_treasury_id_fkey" FOREIGN KEY ("company_id", "treasury_id") REFERENCES "treasuries"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "treasury_balance_observations" ADD CONSTRAINT "treasury_balance_observations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "treasury_balance_observations" ADD CONSTRAINT "treasury_balance_observations_company_id_treasury_id_fkey" FOREIGN KEY ("company_id", "treasury_id") REFERENCES "treasuries"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "category_budgets" ADD CONSTRAINT "category_budgets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "category_budgets" ADD CONSTRAINT "category_budgets_company_id_treasury_id_fkey" FOREIGN KEY ("company_id", "treasury_id") REFERENCES "treasuries"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "category_budgets" ADD CONSTRAINT "category_budgets_company_id_category_id_fkey" FOREIGN KEY ("company_id", "category_id") REFERENCES "categories"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "spending_policies" ADD CONSTRAINT "spending_policies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "policy_categories" ADD CONSTRAINT "policy_categories_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "policy_categories" ADD CONSTRAINT "policy_categories_company_id_policy_id_fkey" FOREIGN KEY ("company_id", "policy_id") REFERENCES "spending_policies"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "policy_categories" ADD CONSTRAINT "policy_categories_company_id_category_id_fkey" FOREIGN KEY ("company_id", "category_id") REFERENCES "categories"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "spending_accounts" ADD CONSTRAINT "spending_accounts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "spending_accounts" ADD CONSTRAINT "spending_accounts_company_id_treasury_id_fkey" FOREIGN KEY ("company_id", "treasury_id") REFERENCES "treasuries"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "spending_accounts" ADD CONSTRAINT "spending_accounts_company_id_employee_id_fkey" FOREIGN KEY ("company_id", "employee_id") REFERENCES "employees"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "spending_account_assignments" ADD CONSTRAINT "spending_account_assignments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "spending_account_assignments" ADD CONSTRAINT "spending_account_assignments_company_id_treasury_id_fkey" FOREIGN KEY ("company_id", "treasury_id") REFERENCES "treasuries"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "spending_account_assignments" ADD CONSTRAINT "spending_account_assignments_company_id_spending_account_i_fkey" FOREIGN KEY ("company_id", "spending_account_id", "employee_id") REFERENCES "spending_accounts"("company_id", "id", "employee_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_period_transitions" ADD CONSTRAINT "employee_period_transitions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "employee_period_transitions" ADD CONSTRAINT "employee_period_transitions_company_id_employee_id_fkey" FOREIGN KEY ("company_id", "employee_id") REFERENCES "employees"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_id_treasury_id_fkey" FOREIGN KEY ("company_id", "treasury_id") REFERENCES "treasuries"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_id_employee_id_fkey" FOREIGN KEY ("company_id", "employee_id") REFERENCES "employees"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_id_spending_account_assignment_id_employe_fkey" FOREIGN KEY ("company_id", "spending_account_assignment_id", "employee_id", "spending_account_id", "treasury_id") REFERENCES "spending_account_assignments"("company_id", "id", "employee_id", "spending_account_id", "treasury_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_id_category_budget_id_treasury_id_categor_fkey" FOREIGN KEY ("company_id", "category_budget_id", "treasury_id", "category_id") REFERENCES "category_budgets"("company_id", "id", "treasury_id", "category_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_company_id_policy_id_fkey" FOREIGN KEY ("company_id", "policy_id") REFERENCES "spending_policies"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expense_evaluations" ADD CONSTRAINT "expense_evaluations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expense_evaluations" ADD CONSTRAINT "expense_evaluations_company_id_expense_id_fkey" FOREIGN KEY ("company_id", "expense_id") REFERENCES "expenses"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expense_evaluations" ADD CONSTRAINT "expense_evaluations_company_id_policy_id_fkey" FOREIGN KEY ("company_id", "policy_id") REFERENCES "spending_policies"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expense_reservations" ADD CONSTRAINT "expense_reservations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expense_reservations" ADD CONSTRAINT "expense_reservations_company_id_treasury_id_fkey" FOREIGN KEY ("company_id", "treasury_id") REFERENCES "treasuries"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "expense_reservations" ADD CONSTRAINT "expense_reservations_company_id_expense_id_employee_id_tre_fkey" FOREIGN KEY ("company_id", "expense_id", "employee_id", "treasury_id", "category_budget_id") REFERENCES "expenses"("company_id", "id", "employee_id", "treasury_id", "category_budget_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "blockchain_transactions" ADD CONSTRAINT "blockchain_transactions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "blockchain_transactions" ADD CONSTRAINT "blockchain_transactions_company_id_treasury_id_fkey" FOREIGN KEY ("company_id", "treasury_id") REFERENCES "treasuries"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "blockchain_transactions" ADD CONSTRAINT "blockchain_transactions_company_id_expense_id_fkey" FOREIGN KEY ("company_id", "expense_id") REFERENCES "expenses"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "blockchain_transactions" ADD CONSTRAINT "blockchain_transactions_company_id_top_up_order_id_fkey" FOREIGN KEY ("company_id", "top_up_order_id") REFERENCES "topup_orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "topup_quotes" ADD CONSTRAINT "topup_quotes_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "topup_quotes" ADD CONSTRAINT "topup_quotes_company_id_treasury_id_fkey" FOREIGN KEY ("company_id", "treasury_id") REFERENCES "treasuries"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "topup_orders" ADD CONSTRAINT "topup_orders_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "topup_orders" ADD CONSTRAINT "topup_orders_company_id_treasury_id_fkey" FOREIGN KEY ("company_id", "treasury_id") REFERENCES "treasuries"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "topup_orders" ADD CONSTRAINT "topup_orders_company_id_quote_id_treasury_id_fkey" FOREIGN KEY ("company_id", "quote_id", "treasury_id") REFERENCES "topup_quotes"("company_id", "id", "treasury_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_jobs" ADD CONSTRAINT "payment_jobs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_jobs" ADD CONSTRAINT "payment_jobs_company_id_expense_id_fkey" FOREIGN KEY ("company_id", "expense_id") REFERENCES "expenses"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_jobs" ADD CONSTRAINT "payment_jobs_company_id_top_up_order_id_fkey" FOREIGN KEY ("company_id", "top_up_order_id") REFERENCES "topup_orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sandbox_events" ADD CONSTRAINT "sandbox_events_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sandbox_events" ADD CONSTRAINT "sandbox_events_company_id_top_up_order_id_fkey" FOREIGN KEY ("company_id", "top_up_order_id") REFERENCES "topup_orders"("company_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "idempotency_records" ADD CONSTRAINT "idempotency_records_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "outbox_messages" ADD CONSTRAINT "outbox_messages_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- Application invariants not expressible in the Prisma schema.
ALTER TABLE trevio.employees ADD CONSTRAINT employees_normalized_email_check CHECK (email = lower(btrim(email)));
ALTER TABLE trevio.invitations ADD CONSTRAINT invitations_normalized_email_check CHECK (email = lower(btrim(email)));
ALTER TABLE trevio.categories ADD CONSTRAINT categories_normalized_name_check CHECK (normalized_name = lower(btrim(name)));
ALTER TABLE trevio.treasuries ADD CONSTRAINT treasuries_devnet_asset_check CHECK (network = 'devnet' AND token_mint = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU');
ALTER TABLE trevio.treasury_balance_observations ADD CONSTRAINT treasury_balance_observations_valid_balance_check CHECK (amount_atomic >= 0 AND slot >= 0 AND commitment = 'finalized' AND attempt_version >= 0);
ALTER TABLE trevio.category_budgets ADD CONSTRAINT category_budgets_nonnegative_limit_check CHECK (monthly_limit_atomic IS NULL OR monthly_limit_atomic >= 0);
ALTER TABLE trevio.spending_policies ADD CONSTRAINT spending_policies_valid_limits_check CHECK (version > 0 AND period_limit_atomic >= 0 AND overage_allowance_atomic >= 0 AND period_limit_atomic::numeric + overage_allowance_atomic::numeric <= 9223372036854775807 AND (daily_limit_atomic IS NULL OR daily_limit_atomic >= 0) AND (single_transaction_limit_atomic IS NULL OR single_transaction_limit_atomic >= 0));
ALTER TABLE trevio.spending_account_assignments ADD CONSTRAINT spending_account_assignments_positive_revision_check CHECK (revision > 0);
ALTER TABLE trevio.expense_evaluations ADD CONSTRAINT expense_evaluations_positive_version_check CHECK (version > 0 AND (policy_version IS NULL OR policy_version > 0));
ALTER TABLE trevio.expenses ADD CONSTRAINT expenses_positive_amount_check CHECK (amount_atomic > 0);
ALTER TABLE trevio.expenses ADD CONSTRAINT expenses_settlement_state_check CHECK ((status = 'CONFIRMED') = (settled_at IS NOT NULL));
ALTER TABLE trevio.expense_reservations ADD CONSTRAINT expense_reservations_valid_amount_state_check CHECK (amount_atomic > 0 AND ((status = 'ACTIVE') = (resolved_at IS NULL)));
ALTER TABLE trevio.expense_reservations ADD CONSTRAINT expense_reservations_valid_periods_check CHECK ((policy_period_end IS NULL OR policy_period_end > policy_period_start) AND daily_period_end > daily_period_start AND budget_period_end > budget_period_start);
ALTER TABLE trevio.topup_quotes ADD CONSTRAINT topup_quotes_valid_quote_check CHECK (fiat_amount_cents > 0 AND network_fee_cents >= 0 AND service_fee_cents >= 0 AND fiat_amount_cents::numeric > network_fee_cents::numeric + service_fee_cents::numeric AND exchange_rate > 0 AND usdc_amount_atomic > 0 AND mode = 'SANDBOX');
ALTER TABLE trevio.topup_orders ADD CONSTRAINT topup_orders_completion_state_check CHECK ((status = 'COMPLETED') = (settled_at IS NOT NULL) AND (status NOT IN ('PAYMENT_CONFIRMED', 'DELIVERING', 'COMPLETED', 'DELIVERY_FAILED') OR paid_at IS NOT NULL));
ALTER TABLE trevio.payment_jobs ADD CONSTRAINT payment_jobs_single_owner_check CHECK (num_nonnulls(expense_id, top_up_order_id) = 1);
ALTER TABLE trevio.payment_jobs ADD CONSTRAINT payment_jobs_lease_pair_check CHECK (attempts >= 0 AND ((lease_token IS NULL) = (lease_until IS NULL)));
ALTER TABLE trevio.outbox_messages ADD CONSTRAINT outbox_messages_lease_pair_check CHECK (attempts >= 0 AND ((lease_token IS NULL) = (lease_until IS NULL)));
ALTER TABLE trevio.blockchain_transactions ADD CONSTRAINT blockchain_transactions_valid_attempt_check CHECK (amount_atomic > 0 AND (slot IS NULL OR slot >= 0) AND ((kind = 'EXPENSE_PAYMENT' AND expense_id IS NOT NULL AND top_up_order_id IS NULL) OR (kind = 'SANDBOX_TOPUP' AND top_up_order_id IS NOT NULL AND expense_id IS NULL) OR (kind = 'TREASURY_DEPOSIT' AND expense_id IS NULL AND top_up_order_id IS NULL)) AND (kind = 'TREASURY_DEPOSIT' OR (signed_transaction IS NOT NULL AND recent_blockhash IS NOT NULL AND last_valid_block_height IS NOT NULL)));
ALTER TABLE trevio.blockchain_transactions ADD CONSTRAINT blockchain_transactions_finality_state_check CHECK ((status = 'FINALIZED') = (finalized_at IS NOT NULL) AND (status <> 'FINALIZED' OR slot IS NOT NULL));

CREATE UNIQUE INDEX blockchain_expense_active_unique ON trevio.blockchain_transactions(company_id, expense_id)
  WHERE expense_id IS NOT NULL AND status IN ('PREPARED', 'SUBMITTED');
CREATE UNIQUE INDEX blockchain_topup_active_unique ON trevio.blockchain_transactions(company_id, top_up_order_id)
  WHERE top_up_order_id IS NOT NULL AND status IN ('PREPARED', 'SUBMITTED');
CREATE INDEX payment_jobs_due_index ON trevio.payment_jobs(next_run_at, lease_until)
  WHERE status IN ('READY', 'RUNNING', 'WAITING');
CREATE UNIQUE INDEX treasury_signers_reference_scope_unique ON trevio.treasury_signers(company_id, reference, treasury_id);
ALTER TABLE trevio.treasuries ADD CONSTRAINT treasuries_signer_owner_fkey
  FOREIGN KEY (company_id, signer_reference, id)
  REFERENCES trevio.treasury_signers(company_id, reference, treasury_id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE trevio.spending_accounts ADD CONSTRAINT spending_accounts_active_assignment_fkey
  FOREIGN KEY (company_id, active_assignment_id, employee_id, id, treasury_id)
  REFERENCES trevio.spending_account_assignments(company_id, id, employee_id, spending_account_id, treasury_id);
ALTER TABLE trevio.expenses ADD CONSTRAINT expenses_current_evaluation_fkey
  FOREIGN KEY (company_id, current_evaluation_id, id)
  REFERENCES trevio.expense_evaluations(company_id, id, expense_id);
ALTER TABLE trevio.idempotency_records ADD CONSTRAINT idempotency_records_employee_scope_fkey
  FOREIGN KEY (company_id, employee_id) REFERENCES trevio.employees(company_id, id);
CREATE UNIQUE INDEX expenses_treasury_owner_unique ON trevio.expenses(company_id, id, treasury_id);
CREATE UNIQUE INDEX topup_orders_treasury_owner_unique ON trevio.topup_orders(company_id, id, treasury_id);
ALTER TABLE trevio.blockchain_transactions ADD CONSTRAINT blockchain_transactions_expense_treasury_fkey
  FOREIGN KEY (company_id, expense_id, treasury_id) REFERENCES trevio.expenses(company_id, id, treasury_id);
ALTER TABLE trevio.blockchain_transactions ADD CONSTRAINT blockchain_transactions_topup_treasury_fkey
  FOREIGN KEY (company_id, top_up_order_id, treasury_id) REFERENCES trevio.topup_orders(company_id, id, treasury_id);
CREATE FUNCTION trevio.reject_history_mutation() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, trevio AS $$
BEGIN
  RAISE EXCEPTION 'Historical records are immutable' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER audit_events_immutable BEFORE UPDATE OR DELETE ON trevio.audit_events FOR EACH ROW EXECUTE FUNCTION trevio.reject_history_mutation();
CREATE TRIGGER expense_evaluations_immutable BEFORE UPDATE OR DELETE ON trevio.expense_evaluations FOR EACH ROW EXECUTE FUNCTION trevio.reject_history_mutation();
CREATE TRIGGER spending_account_assignments_immutable BEFORE UPDATE OR DELETE ON trevio.spending_account_assignments FOR EACH ROW EXECUTE FUNCTION trevio.reject_history_mutation();

CREATE FUNCTION trevio.guard_expense_payment() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, trevio AS $$
BEGIN
  IF OLD.status <> 'REQUESTED' AND
     (NEW.company_id, NEW.employee_id, NEW.spending_account_id, NEW.spending_account_assignment_id,
      NEW.treasury_id, NEW.category_id, NEW.category_budget_id, NEW.amount_atomic, NEW.recipient_wallet_address)
     IS DISTINCT FROM
     (OLD.company_id, OLD.employee_id, OLD.spending_account_id, OLD.spending_account_assignment_id,
      OLD.treasury_id, OLD.category_id, OLD.category_budget_id, OLD.amount_atomic, OLD.recipient_wallet_address)
  THEN RAISE EXCEPTION 'Authorized payment fields are immutable' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER expenses_payment_immutable BEFORE UPDATE ON trevio.expenses
  FOR EACH ROW EXECUTE FUNCTION trevio.guard_expense_payment();
CREATE FUNCTION trevio.guard_reservation_amount() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, trevio AS $$
BEGIN
  IF NEW.amount_atomic <> (SELECT amount_atomic FROM trevio.expenses WHERE company_id = NEW.company_id AND id = NEW.expense_id)
  THEN RAISE EXCEPTION 'Reservation amount differs from expense' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER expense_reservations_amount_guard BEFORE INSERT OR UPDATE ON trevio.expense_reservations
  FOR EACH ROW EXECUTE FUNCTION trevio.guard_reservation_amount();

-- Keep public on the connection search path so Prisma can update its migration
-- ledger after this script completes.
