-- CreateEnum
CREATE TYPE "platform" AS ENUM ('YOUTUBE', 'INSTAGRAM', 'TIKTOK', 'FACEBOOK', 'X');

-- CreateEnum
CREATE TYPE "content_type" AS ENUM ('CLIPPING', 'UGC', 'LOGO_PLACEMENT', 'SOUND_PROMOTION', 'SLIDESHOW', 'SPONSORED_ORIGINAL', 'CUSTOM');

-- CreateEnum
CREATE TYPE "reward_model" AS ENUM ('CPM', 'FIXED_PER_POST', 'RETAINER', 'REWARD_POOL');

-- CreateEnum
CREATE TYPE "campaign_visibility" AS ENUM ('PUBLIC', 'APPLICATION_ONLY', 'PRIVATE');

-- CreateEnum
CREATE TYPE "campaign_status" AS ENUM ('DRAFT', 'PENDING_REVIEW', 'APPROVED', 'FUNDING_REQUIRED', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'SUBMISSIONS_CLOSED', 'SETTLING', 'COMPLETED', 'ARCHIVED', 'REJECTED', 'CANCELLED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "membership_status" AS ENUM ('ACTIVE', 'LEFT', 'REMOVED');

-- CreateEnum
CREATE TYPE "joined_via" AS ENUM ('OPEN_JOIN', 'APPLICATION', 'INVITATION');

-- CreateEnum
CREATE TYPE "application_status" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED');

-- CreateEnum
CREATE TYPE "campaign_invitation_type" AS ENUM ('LINK', 'ASSIGNED');

-- CreateEnum
CREATE TYPE "campaign_invitation_status" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "asset_kind" AS ENUM ('THUMBNAIL', 'COVER', 'SOURCE_MATERIAL', 'EXAMPLE_VIDEO', 'BRAND_KIT');

-- CreateEnum
CREATE TYPE "asset_access" AS ENUM ('PUBLIC', 'MEMBERS_ONLY');

-- CreateEnum
CREATE TYPE "scan_status" AS ENUM ('pending', 'clean', 'rejected');

-- CreateEnum
CREATE TYPE "ticket_status" AS ENUM ('OPEN', 'PENDING_USER', 'ESCALATED', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "ticket_category" AS ENUM ('ACCOUNT', 'CAMPAIGN', 'PAYMENTS', 'TECHNICAL', 'COPYRIGHT', 'REPORT_CAMPAIGN', 'OTHER');

-- AlterTable
ALTER TABLE "agency_clients" ADD COLUMN     "accepted_at" TIMESTAMPTZ(6),
ADD COLUMN     "accepted_by_id" UUID,
ADD COLUMN     "invited_by_id" UUID,
ALTER COLUMN "status" SET DEFAULT 'invited';

-- AlterTable
ALTER TABLE "creator_profiles" ADD COLUMN     "avatar_file_id" UUID,
ADD COLUMN     "bio" VARCHAR(500),
ADD COLUMN     "display_name" VARCHAR(80),
ADD COLUMN     "experience_level" VARCHAR(20),
ADD COLUMN     "languages" TEXT[],
ADD COLUMN     "leaderboard_opt_in" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "niches" TEXT[],
ADD COLUMN     "onboarding_completed_at" TIMESTAMPTZ(6),
ADD COLUMN     "onboarding_step" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "profile_public" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "organization_brands" ADD COLUMN     "archived_at" TIMESTAMPTZ(6),
ADD COLUMN     "description" VARCHAR(1000),
ADD COLUMN     "logo_file_id" UUID,
ADD COLUMN     "website_url" VARCHAR(300);

-- CreateTable
CREATE TABLE "files" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "organization_id" UUID,
    "purpose" VARCHAR(40) NOT NULL,
    "storage_key" VARCHAR(200) NOT NULL,
    "original_name" VARCHAR(200) NOT NULL,
    "content_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "scan_status" "scan_status" NOT NULL DEFAULT 'pending',
    "scan_detail" VARCHAR(200),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_categories" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(60) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaigns" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "brand_id" UUID,
    "category_id" UUID,
    "title" VARCHAR(120) NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "short_description" VARCHAR(280),
    "description" TEXT,
    "objective" VARCHAR(500),
    "thumbnail_file_id" UUID,
    "cover_file_id" UUID,
    "content_type" "content_type",
    "custom_format_note" VARCHAR(300),
    "reward_model" "reward_model",
    "reward_rules" JSONB NOT NULL DEFAULT '{}',
    "requested_reward_budget_minor" BIGINT,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "visibility" "campaign_visibility" NOT NULL DEFAULT 'PUBLIC',
    "status" "campaign_status" NOT NULL DEFAULT 'DRAFT',
    "status_before_suspension" "campaign_status",
    "active_rule_version_id" UUID,
    "starts_at" TIMESTAMPTZ(6),
    "ends_at" TIMESTAMPTZ(6),
    "submission_deadline_at" TIMESTAMPTZ(6),
    "review_deadline_at" TIMESTAMPTZ(6),
    "tracking_period_days" INTEGER,
    "settlement_interval_days" INTEGER,
    "hold_duration_days" INTEGER,
    "max_creators" INTEGER,
    "application_questions" TEXT[],
    "submitted_for_review_at" TIMESTAMPTZ(6),
    "reviewed_by_id" UUID,
    "reviewed_at" TIMESTAMPTZ(6),
    "review_note" VARCHAR(1000),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_requirements" (
    "campaign_id" UUID NOT NULL,
    "min_duration_seconds" INTEGER,
    "max_duration_seconds" INTEGER,
    "content_format" VARCHAR(200),
    "required_hashtags" TEXT[],
    "required_mentions" TEXT[],
    "disclosure_requirements" VARCHAR(1000),
    "languages" TEXT[],
    "target_audience" VARCHAR(500),
    "geo_countries" TEXT[],
    "account_eligibility" VARCHAR(500),
    "min_followers" INTEGER,
    "submission_frequency" VARCHAR(200),
    "max_submissions_per_creator" INTEGER,
    "content_rights" VARCHAR(1000),
    "prohibited_content" VARCHAR(1000),
    "source_material_note" VARCHAR(1000),
    "example_video_urls" TEXT[],
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "campaign_requirements_pkey" PRIMARY KEY ("campaign_id")
);

-- CreateTable
CREATE TABLE "campaign_platforms" (
    "campaign_id" UUID NOT NULL,
    "platform" "platform" NOT NULL,

    CONSTRAINT "campaign_platforms_pkey" PRIMARY KEY ("campaign_id","platform")
);

-- CreateTable
CREATE TABLE "campaign_rule_versions" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "reward_model" "reward_model" NOT NULL,
    "content_type" "content_type" NOT NULL,
    "visibility" "campaign_visibility" NOT NULL,
    "snapshot" JSONB NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_rule_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_assets" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "kind" "asset_kind" NOT NULL,
    "access" "asset_access" NOT NULL DEFAULT 'MEMBERS_ONLY',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "campaign_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sandbox_funding_records" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "simulated_reward_budget_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "is_simulated" BOOLEAN NOT NULL DEFAULT true,
    "app_env" VARCHAR(20) NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sandbox_funding_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_members" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "creator_id" UUID NOT NULL,
    "joined_via" "joined_via" NOT NULL,
    "application_id" UUID,
    "invitation_id" UUID,
    "accepted_rule_version_id" UUID,
    "status" "membership_status" NOT NULL DEFAULT 'ACTIVE',
    "join_check" JSONB NOT NULL DEFAULT '{}',
    "joined_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "left_at" TIMESTAMPTZ(6),
    "removed_reason" VARCHAR(500),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "campaign_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_applications" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "creator_id" UUID NOT NULL,
    "message" VARCHAR(2000) NOT NULL,
    "portfolio_urls" TEXT[],
    "relevant_platform" "platform",
    "experience" VARCHAR(1000),
    "answers" JSONB NOT NULL DEFAULT '[]',
    "status" "application_status" NOT NULL DEFAULT 'PENDING',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decline_reason" VARCHAR(500),
    "expires_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "campaign_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_invitations" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "type" "campaign_invitation_type" NOT NULL,
    "creator_id" UUID,
    "token_hash" CHAR(64) NOT NULL,
    "max_uses" INTEGER,
    "use_count" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "campaign_invitation_status" NOT NULL DEFAULT 'PENDING',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_bookmarks" (
    "creator_id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_bookmarks_pkey" PRIMARY KEY ("creator_id","campaign_id")
);

-- CreateTable
CREATE TABLE "featured_placements" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "starts_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ends_at" TIMESTAMPTZ(6),
    "is_paid" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removed_at" TIMESTAMPTZ(6),

    CONSTRAINT "featured_placements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "creator_preferences" (
    "user_id" UUID NOT NULL,
    "content_types" "content_type"[],
    "platforms" "platform"[],
    "categories" TEXT[],
    "languages" TEXT[],
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "creator_preferences_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "sandbox_platform_connections" (
    "id" UUID NOT NULL,
    "creator_id" UUID NOT NULL,
    "platform" "platform" NOT NULL,
    "status" VARCHAR(30) NOT NULL DEFAULT 'simulated_connected',
    "is_simulated" BOOLEAN NOT NULL DEFAULT true,
    "app_env" VARCHAR(20) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sandbox_platform_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" VARCHAR(60) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(1000) NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "dedupe_key" VARCHAR(200) NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "user_id" UUID NOT NULL,
    "type" VARCHAR(60) NOT NULL,
    "in_app" BOOLEAN NOT NULL DEFAULT true,
    "email" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("user_id","type")
);

-- CreateTable
CREATE TABLE "support_tickets" (
    "id" UUID NOT NULL,
    "requester_id" UUID NOT NULL,
    "organization_id" UUID,
    "campaign_id" UUID,
    "category" "ticket_category" NOT NULL,
    "subject" VARCHAR(160) NOT NULL,
    "status" "ticket_status" NOT NULL DEFAULT 'OPEN',
    "assignee_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "resolved_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "support_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_messages" (
    "id" UUID NOT NULL,
    "ticket_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" VARCHAR(5000) NOT NULL,
    "is_internal" BOOLEAN NOT NULL DEFAULT false,
    "attachment_file_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referral_codes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referral_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "referral_attributions" (
    "id" UUID NOT NULL,
    "referral_code_id" UUID NOT NULL,
    "referred_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "referral_attributions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_creator_lists" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_creator_lists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "saved_creator_list_items" (
    "list_id" UUID NOT NULL,
    "creator_id" UUID NOT NULL,
    "added_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_creator_list_items_pkey" PRIMARY KEY ("list_id","creator_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "files_storage_key_key" ON "files"("storage_key");

-- CreateIndex
CREATE INDEX "files_owner_user_id_idx" ON "files"("owner_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_categories_slug_key" ON "campaign_categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "campaigns_slug_key" ON "campaigns"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "campaigns_active_rule_version_id_key" ON "campaigns"("active_rule_version_id");

-- CreateIndex
CREATE INDEX "campaigns_organization_id_status_idx" ON "campaigns"("organization_id", "status");

-- CreateIndex
CREATE INDEX "campaigns_status_starts_at_idx" ON "campaigns"("status", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_rule_versions_campaign_id_version_number_key" ON "campaign_rule_versions"("campaign_id", "version_number");

-- CreateIndex
CREATE INDEX "campaign_assets_campaign_id_idx" ON "campaign_assets"("campaign_id");

-- CreateIndex
CREATE INDEX "sandbox_funding_records_campaign_id_idx" ON "sandbox_funding_records"("campaign_id");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_members_application_id_key" ON "campaign_members"("application_id");

-- CreateIndex
CREATE INDEX "campaign_members_creator_id_status_idx" ON "campaign_members"("creator_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_members_campaign_id_creator_id_key" ON "campaign_members"("campaign_id", "creator_id");

-- CreateIndex
CREATE INDEX "campaign_applications_campaign_id_status_idx" ON "campaign_applications"("campaign_id", "status");

-- CreateIndex
CREATE INDEX "campaign_applications_creator_id_status_idx" ON "campaign_applications"("creator_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_invitations_token_hash_key" ON "campaign_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "campaign_invitations_campaign_id_idx" ON "campaign_invitations"("campaign_id");

-- CreateIndex
CREATE INDEX "featured_placements_campaign_id_idx" ON "featured_placements"("campaign_id");

-- CreateIndex
CREATE UNIQUE INDEX "sandbox_platform_connections_creator_id_platform_key" ON "sandbox_platform_connections"("creator_id", "platform");

-- CreateIndex
CREATE INDEX "notifications_user_id_created_at_idx" ON "notifications"("user_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_user_id_dedupe_key_key" ON "notifications"("user_id", "dedupe_key");

-- CreateIndex
CREATE INDEX "support_tickets_requester_id_created_at_idx" ON "support_tickets"("requester_id", "created_at");

-- CreateIndex
CREATE INDEX "support_tickets_status_created_at_idx" ON "support_tickets"("status", "created_at");

-- CreateIndex
CREATE INDEX "support_messages_ticket_id_created_at_idx" ON "support_messages"("ticket_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "referral_codes_user_id_key" ON "referral_codes"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "referral_codes_code_key" ON "referral_codes"("code");

-- CreateIndex
CREATE UNIQUE INDEX "referral_attributions_referred_user_id_key" ON "referral_attributions"("referred_user_id");

-- CreateIndex
CREATE INDEX "saved_creator_lists_organization_id_idx" ON "saved_creator_lists"("organization_id");

-- AddForeignKey
ALTER TABLE "files" ADD CONSTRAINT "files_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "organization_brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "campaign_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_active_rule_version_id_fkey" FOREIGN KEY ("active_rule_version_id") REFERENCES "campaign_rule_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_requirements" ADD CONSTRAINT "campaign_requirements_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_platforms" ADD CONSTRAINT "campaign_platforms_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_rule_versions" ADD CONSTRAINT "campaign_rule_versions_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_assets" ADD CONSTRAINT "campaign_assets_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_assets" ADD CONSTRAINT "campaign_assets_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sandbox_funding_records" ADD CONSTRAINT "sandbox_funding_records_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_members" ADD CONSTRAINT "campaign_members_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_members" ADD CONSTRAINT "campaign_members_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_members" ADD CONSTRAINT "campaign_members_accepted_rule_version_id_fkey" FOREIGN KEY ("accepted_rule_version_id") REFERENCES "campaign_rule_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_members" ADD CONSTRAINT "campaign_members_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "campaign_applications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_applications" ADD CONSTRAINT "campaign_applications_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_applications" ADD CONSTRAINT "campaign_applications_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_invitations" ADD CONSTRAINT "campaign_invitations_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_bookmarks" ADD CONSTRAINT "campaign_bookmarks_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_bookmarks" ADD CONSTRAINT "campaign_bookmarks_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "featured_placements" ADD CONSTRAINT "featured_placements_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "creator_preferences" ADD CONSTRAINT "creator_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sandbox_platform_connections" ADD CONSTRAINT "sandbox_platform_connections_creator_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_tickets" ADD CONSTRAINT "support_tickets_requester_id_fkey" FOREIGN KEY ("requester_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral_codes" ADD CONSTRAINT "referral_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "referral_attributions" ADD CONSTRAINT "referral_attributions_referral_code_id_fkey" FOREIGN KEY ("referral_code_id") REFERENCES "referral_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_creator_lists" ADD CONSTRAINT "saved_creator_lists_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "saved_creator_list_items" ADD CONSTRAINT "saved_creator_list_items_list_id_fkey" FOREIGN KEY ("list_id") REFERENCES "saved_creator_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Hand-written constraints (reviewed). D-022..D-030, MS §15-§17, §29.
-- ---------------------------------------------------------------------------

-- Agency relationships: explicit lifecycle.
UPDATE "agency_clients" SET "status" = 'invited' WHERE "status" = 'pending';
ALTER TABLE "agency_clients" DROP CONSTRAINT "agency_clients_status_chk";
ALTER TABLE "agency_clients" ADD CONSTRAINT "agency_clients_status_chk" CHECK ("status" IN ('invited', 'active', 'declined', 'ended'));

ALTER TABLE "creator_profiles" ADD CONSTRAINT "creator_profiles_handle_chk" CHECK ("handle" IS NULL OR "handle" ~ '^[a-z0-9_]{3,40}$');
ALTER TABLE "creator_profiles" ADD CONSTRAINT "creator_profiles_experience_chk" CHECK ("experience_level" IS NULL OR "experience_level" IN ('new', 'intermediate', 'experienced', 'professional'));

-- Campaigns
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_slug_chk" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_version_chk" CHECK ("version" >= 1);
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_budget_chk" CHECK ("requested_reward_budget_minor" IS NULL OR "requested_reward_budget_minor" > 0);
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_currency_chk" CHECK ("currency" = 'INR');
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_dates_chk" CHECK ("ends_at" IS NULL OR "starts_at" IS NULL OR "ends_at" > "starts_at");
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_deadline_chk" CHECK ("submission_deadline_at" IS NULL OR "starts_at" IS NULL OR "submission_deadline_at" > "starts_at");
-- MS §35: delete only eligible drafts; funded records are preserved.
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_soft_delete_chk" CHECK ("deleted_at" IS NULL OR "status" = 'DRAFT');
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_positive_ints_chk" CHECK (
  coalesce("tracking_period_days", 1) > 0 AND coalesce("settlement_interval_days", 1) > 0
  AND coalesce("hold_duration_days", 0) >= 0 AND coalesce("max_creators", 1) > 0);
-- Public discovery (MS §35: stable cursor with unique tie-breaker).
CREATE INDEX "campaigns_discovery_idx" ON "campaigns" ("created_at" DESC, "id" DESC)
  WHERE "status" = 'ACTIVE' AND "visibility" = 'PUBLIC' AND "deleted_at" IS NULL;

ALTER TABLE "campaign_requirements" ADD CONSTRAINT "campaign_requirements_duration_chk" CHECK (
  ("min_duration_seconds" IS NULL OR "min_duration_seconds" > 0)
  AND ("max_duration_seconds" IS NULL OR "max_duration_seconds" > 0)
  AND ("min_duration_seconds" IS NULL OR "max_duration_seconds" IS NULL OR "max_duration_seconds" >= "min_duration_seconds"));

-- Rule versions are frozen (MS §15 step 8).
ALTER TABLE "campaign_rule_versions" ADD CONSTRAINT "campaign_rule_versions_number_chk" CHECK ("version_number" >= 1);
CREATE TRIGGER "campaign_rule_versions_append_only" BEFORE UPDATE OR DELETE ON "campaign_rule_versions"
  FOR EACH ROW EXECUTE FUNCTION "clipx_forbid_mutation"();

-- D-022: simulated funding is always flagged simulated, never production, never edited.
ALTER TABLE "sandbox_funding_records" ADD CONSTRAINT "sandbox_funding_simulated_chk" CHECK ("is_simulated" = true);
ALTER TABLE "sandbox_funding_records" ADD CONSTRAINT "sandbox_funding_env_chk" CHECK ("app_env" <> 'production');
ALTER TABLE "sandbox_funding_records" ADD CONSTRAINT "sandbox_funding_amount_chk" CHECK ("simulated_reward_budget_minor" > 0);
CREATE TRIGGER "sandbox_funding_records_append_only" BEFORE UPDATE OR DELETE ON "sandbox_funding_records"
  FOR EACH ROW EXECUTE FUNCTION "clipx_forbid_mutation"();

-- D-023: simulated connections carry no account data and never exist in production.
ALTER TABLE "sandbox_platform_connections" ADD CONSTRAINT "sandbox_connections_simulated_chk" CHECK ("is_simulated" = true AND "status" = 'simulated_connected');
ALTER TABLE "sandbox_platform_connections" ADD CONSTRAINT "sandbox_connections_env_chk" CHECK ("app_env" <> 'production');

-- Applications: one PENDING application per creator per campaign (BR-304).
CREATE UNIQUE INDEX "campaign_applications_pending_uniq" ON "campaign_applications" ("campaign_id", "creator_id") WHERE "status" = 'PENDING';
ALTER TABLE "campaign_applications" ADD CONSTRAINT "campaign_applications_version_chk" CHECK ("version" >= 1);
ALTER TABLE "campaign_members" ADD CONSTRAINT "campaign_members_version_chk" CHECK ("version" >= 1);

-- Private campaign invitations.
ALTER TABLE "campaign_invitations" ADD CONSTRAINT "campaign_invitations_uses_chk" CHECK ("use_count" >= 0 AND ("max_uses" IS NULL OR ("max_uses" > 0 AND "use_count" <= "max_uses")));
ALTER TABLE "campaign_invitations" ADD CONSTRAINT "campaign_invitations_assigned_chk" CHECK (("type" = 'ASSIGNED') = ("creator_id" IS NOT NULL));
CREATE UNIQUE INDEX "campaign_invitations_assigned_pending_uniq" ON "campaign_invitations" ("campaign_id", "creator_id")
  WHERE "type" = 'ASSIGNED' AND "status" = 'PENDING';

-- Featured placement: unpaid only in Phase 2 (placements.paid is gated), one live row per campaign.
ALTER TABLE "featured_placements" ADD CONSTRAINT "featured_placements_unpaid_chk" CHECK ("is_paid" = false);
CREATE UNIQUE INDEX "featured_placements_live_uniq" ON "featured_placements" ("campaign_id") WHERE "removed_at" IS NULL;

ALTER TABLE "files" ADD CONSTRAINT "files_size_chk" CHECK ("size_bytes" > 0);
ALTER TABLE "referral_codes" ADD CONSTRAINT "referral_codes_code_chk" CHECK ("code" ~ '^[A-Z0-9]{6,20}$');

-- Support messages are an audit trail.
CREATE TRIGGER "support_messages_append_only" BEFORE UPDATE OR DELETE ON "support_messages"
  FOR EACH ROW EXECUTE FUNCTION "clipx_forbid_mutation"();
