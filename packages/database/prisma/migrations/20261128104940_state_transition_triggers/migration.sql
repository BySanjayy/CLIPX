-- P-7 (D-037): the database re-checks allowed (from, to) status pairs for the Phase 2 machines
-- with documented transition tables (MS §16 "Enforce valid transitions on the server", MS §29
-- "Valid state transitions"; STATE_MACHINES §0, §1, §2, §7a). The services already refuse an
-- invalid transition with 409 before writing (guarded UPDATE ... WHERE status = <from> AND
-- version = <n>, row locks); these triggers are the backstop for any write that skips that check.
--
-- * One function + one BEFORE UPDATE OF "status" trigger per table, FOR EACH ROW, firing only
--   WHEN OLD.status IS DISTINCT FROM NEW.status. Updates that leave status out of the SET list,
--   or write the same status (a LINK invitation use keeps PENDING), are never checked.
-- * INSERTs are not checked: a row may be created in any state.
-- * A refused pair raises SQLSTATE 23514 (check_violation) with the message
--   'invalid status transition on <table>: <from> -> <to>' (the API maps it to 409).
-- * There is no switch to disable the check.
-- * Additive only: no table or column changes, existing rows are not read or touched, nothing
--   is backfilled. Triggers are not modelled in schema.prisma, so the Prisma schema is unchanged.
--
-- Rollback (no data changes are needed; ship it as a new migration, migrations are forward-only):
--   DROP TRIGGER IF EXISTS "campaigns_status_transition" ON "campaigns";
--   DROP TRIGGER IF EXISTS "campaign_applications_status_transition" ON "campaign_applications";
--   DROP TRIGGER IF EXISTS "campaign_invitations_status_transition" ON "campaign_invitations";
--   DROP FUNCTION IF EXISTS "clipx_campaign_status_transition"();
--   DROP FUNCTION IF EXISTS "clipx_campaign_application_status_transition"();
--   DROP FUNCTION IF EXISTS "clipx_campaign_invitation_status_transition"();

-- Campaign (STATE_MACHINES §1, C1-C22). Must equal CAMPAIGN_TRANSITIONS in
-- packages/contracts/src/campaigns.ts; state-transitions.integration.test.ts compares them.
CREATE FUNCTION "clipx_campaign_status_transition"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  allowed text[];
BEGIN
  allowed := CASE OLD."status"::text
    WHEN 'DRAFT' THEN ARRAY['PENDING_REVIEW', 'CANCELLED']
    WHEN 'PENDING_REVIEW' THEN ARRAY['APPROVED', 'REJECTED', 'CANCELLED', 'SUSPENDED']
    WHEN 'APPROVED' THEN ARRAY['FUNDING_REQUIRED', 'SCHEDULED', 'CANCELLED', 'SUSPENDED', 'PENDING_REVIEW']
    WHEN 'FUNDING_REQUIRED' THEN ARRAY['SCHEDULED', 'CANCELLED', 'SUSPENDED', 'PENDING_REVIEW']
    WHEN 'SCHEDULED' THEN ARRAY['ACTIVE', 'CANCELLED', 'SUSPENDED', 'PENDING_REVIEW']
    WHEN 'ACTIVE' THEN ARRAY['PAUSED', 'SUBMISSIONS_CLOSED', 'CANCELLED', 'SUSPENDED']
    WHEN 'PAUSED' THEN ARRAY['ACTIVE', 'SUBMISSIONS_CLOSED', 'CANCELLED', 'SUSPENDED']
    WHEN 'SUBMISSIONS_CLOSED' THEN ARRAY['SETTLING', 'CANCELLED', 'SUSPENDED']
    WHEN 'SETTLING' THEN ARRAY['COMPLETED', 'SUSPENDED']
    WHEN 'COMPLETED' THEN ARRAY['ARCHIVED']
    WHEN 'REJECTED' THEN ARRAY['DRAFT', 'ARCHIVED']
    WHEN 'CANCELLED' THEN ARRAY['ARCHIVED']
    WHEN 'SUSPENDED' THEN ARRAY['CANCELLED']
    ELSE ARRAY[]::text[] -- ARCHIVED is terminal
  END;
  IF NEW."status"::text = ANY (allowed) THEN
    RETURN NEW;
  END IF;
  -- C18 reinstate: SUSPENDED returns to the state it was suspended from, and only that one.
  -- Suspend records it in the same UPDATE; reinstate clears it in the same UPDATE, so the
  -- recorded state is read from OLD.
  IF OLD."status" = 'SUSPENDED' AND NEW."status" = OLD."status_before_suspension" THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'invalid status transition on %: % -> %', TG_TABLE_NAME, OLD."status", NEW."status"
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER "campaigns_status_transition" BEFORE UPDATE OF "status" ON "campaigns"
  FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status")
  EXECUTE FUNCTION "clipx_campaign_status_transition"();

-- Campaign application (STATE_MACHINES §2, A2-A5): PENDING -> ACCEPTED | DECLINED | WITHDRAWN |
-- EXPIRED; every other state is terminal.
CREATE FUNCTION "clipx_campaign_application_status_transition"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'PENDING' AND NEW."status" IN ('ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'invalid status transition on %: % -> %', TG_TABLE_NAME, OLD."status", NEW."status"
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER "campaign_applications_status_transition" BEFORE UPDATE OF "status" ON "campaign_applications"
  FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status")
  EXECUTE FUNCTION "clipx_campaign_application_status_transition"();

-- Campaign invitation (STATE_MACHINES §7a): PENDING -> REVOKED | EXPIRED for both types, and
-- PENDING -> ACCEPTED | DECLINED for ASSIGNED invitations only (a LINK stays PENDING while it is
-- used or declined: only use_count changes). Every other state is terminal.
CREATE FUNCTION "clipx_campaign_invitation_status_transition"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."status" = 'PENDING' AND (
    NEW."status" IN ('REVOKED', 'EXPIRED')
    OR (OLD."type" = 'ASSIGNED' AND NEW."status" IN ('ACCEPTED', 'DECLINED'))
  ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'invalid status transition on %: % -> %', TG_TABLE_NAME, OLD."status", NEW."status"
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER "campaign_invitations_status_transition" BEFORE UPDATE OF "status" ON "campaign_invitations"
  FOR EACH ROW WHEN (OLD."status" IS DISTINCT FROM NEW."status")
  EXECUTE FUNCTION "clipx_campaign_invitation_status_transition"();
