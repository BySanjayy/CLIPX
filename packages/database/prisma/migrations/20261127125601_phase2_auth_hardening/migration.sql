-- AlterTable
ALTER TABLE "auth_sessions" ADD COLUMN     "reauthenticated_at" TIMESTAMPTZ(6);

-- CreateTable
CREATE TABLE "login_throttles" (
    "key" CHAR(64) NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "window_started_at" TIMESTAMPTZ(6) NOT NULL,
    "blocked_until" TIMESTAMPTZ(6),
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "login_throttles_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "legal_acceptances" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "document_key" VARCHAR(60) NOT NULL,
    "document_version" VARCHAR(40) NOT NULL,
    "context" VARCHAR(40) NOT NULL,
    "organization_id" UUID,
    "campaign_id" UUID,
    "ip_address" VARCHAR(64),
    "user_agent" VARCHAR(400),
    "accepted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_acceptances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "login_throttles_updated_at_idx" ON "login_throttles"("updated_at");

-- CreateIndex
CREATE INDEX "legal_acceptances_user_id_document_key_idx" ON "legal_acceptances"("user_id", "document_key");

-- CreateIndex
CREATE INDEX "legal_acceptances_campaign_id_idx" ON "legal_acceptances"("campaign_id");

-- AddForeignKey
ALTER TABLE "legal_acceptances" ADD CONSTRAINT "legal_acceptances_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written (reviewed): legal acceptances are evidence, never edited or deleted.
ALTER TABLE "login_throttles" ADD CONSTRAINT "login_throttles_failures_chk" CHECK ("failures" >= 0);
CREATE TRIGGER "legal_acceptances_append_only" BEFORE UPDATE OR DELETE ON "legal_acceptances"
  FOR EACH ROW EXECUTE FUNCTION "clipx_forbid_mutation"();
