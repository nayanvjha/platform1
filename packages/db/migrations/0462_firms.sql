-- 0462 firms, their staff, private clients and outside jobs (26 Dec 2026).
--
-- * `firms` holds a business; the business details printed on its quotes live here, never on a person.
--   `professional_id` links the rate library of the professional who started it. A solo professional
--   has a firm of one.
-- * `firm_members` is one person's role in one firm. Status words and phone rules as
--   `project_members` (0074). A firm that is open always has an active owner (deferred trigger).
-- * `firm_clients` are private to one firm: a name, at most one way to reach them and a short note.
--   No address, no identity number, no Tatva account.
-- * `projects.kind`: every row there is today is `marketplace` and keeps its rules. `external` is a
--   job for a client outside Tatva: it belongs to a firm and has no homeowner, professional or chat,
--   so every existing read that joins one of those skips it.
-- * `home_plans.firm_id`: a plan is one person's or one firm's, never both. A firm's plan belongs to
--   one of its jobs and survives the person who drew it.
-- * `firm_job_approvals` is what the firm says its client agreed to, with who wrote it down and what
--   proof they hold. It is never the client's own approval.
--
-- Rollback (forward-only migrator): a later migration deletes external projects and firm plans, drops
-- the columns and checks added here, restores NOT NULL on the four columns and
-- `projects_pair_guard` as in 0041, then DROPs the firm tables.

CREATE TABLE firms (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id       uuid        UNIQUE REFERENCES professionals(id) ON DELETE SET NULL,
  business_name         text        NOT NULL,
  address               text        NOT NULL DEFAULT '',
  state_code            text,
  gstin                 text,
  phone                 text,
  email                 text,
  number_prefix         text        NOT NULL DEFAULT 'QT',
  default_terms         text        NOT NULL DEFAULT '',
  payment_instructions  text        NOT NULL DEFAULT '',
  created_by_user_id    uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT firms_name_ck    CHECK (char_length(btrim(business_name)) BETWEEN 1 AND 120),
  CONSTRAINT firms_address_ck CHECK (char_length(address) <= 400),
  CONSTRAINT firms_state_ck   CHECK (state_code IS NULL OR state_code ~ '^[0-9]{2}$'),
  CONSTRAINT firms_gstin_ck   CHECK (gstin IS NULL OR
                                     gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  CONSTRAINT firms_phone_ck   CHECK (phone IS NULL OR char_length(phone) BETWEEN 6 AND 20),
  CONSTRAINT firms_email_ck   CHECK (email IS NULL OR (char_length(email) <= 200 AND email ~ '^[^@\s]+@[^@\s]+$')),
  CONSTRAINT firms_prefix_ck  CHECK (number_prefix ~ '^[A-Z0-9][A-Z0-9-]{0,9}$'),
  CONSTRAINT firms_words_ck   CHECK (char_length(default_terms) <= 4000
                                     AND char_length(payment_instructions) <= 1000)
);
CREATE TRIGGER firms_set_updated_at BEFORE UPDATE ON firms
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE firm_members (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id              uuid        NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  user_id              uuid        REFERENCES users(id) ON DELETE CASCADE,
  invited_phone_hash   text,
  invited_phone_last4  text,
  role                 text        NOT NULL,
  status               text        NOT NULL DEFAULT 'invited',
  invited_by_user_id   uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  responded_at         timestamptz,
  ended_at             timestamptz,
  CONSTRAINT firm_members_role_ck   CHECK (role IN ('owner', 'manager', 'estimator', 'designer', 'viewer')),
  CONSTRAINT firm_members_status_ck CHECK (status IN ('invited', 'active', 'declined', 'removed', 'left')),
  CONSTRAINT firm_members_who_ck    CHECK (user_id IS NOT NULL OR (invited_phone_hash IS NOT NULL AND status <> 'active')),
  CONSTRAINT firm_members_hash_ck   CHECK (invited_phone_hash IS NULL OR invited_phone_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT firm_members_last4_ck  CHECK (invited_phone_last4 IS NULL OR invited_phone_last4 ~ '^[0-9]{4}$')
);
CREATE UNIQUE INDEX firm_members_user_uq ON firm_members (firm_id, user_id)
  WHERE user_id IS NOT NULL AND status IN ('invited', 'active');
CREATE UNIQUE INDEX firm_members_phone_uq ON firm_members (firm_id, invited_phone_hash)
  WHERE invited_phone_hash IS NOT NULL AND status = 'invited';
CREATE INDEX firm_members_member_idx ON firm_members (user_id);
CREATE INDEX firm_members_inviter_idx ON firm_members (invited_by_user_id);
CREATE INDEX firm_members_pending_idx ON firm_members (invited_phone_hash)
  WHERE user_id IS NULL AND status = 'invited';

-- Checked at commit, so one owner can hand over to another in one transaction.
CREATE FUNCTION firms_keep_an_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE fid uuid;
BEGIN
  IF TG_TABLE_NAME = 'firms' THEN fid := NEW.id; ELSE fid := OLD.firm_id; END IF;
  IF EXISTS (SELECT 1 FROM firms WHERE id = fid)
     AND NOT EXISTS (SELECT 1 FROM firm_members
                      WHERE firm_id = fid AND role = 'owner' AND status = 'active') THEN
    RAISE EXCEPTION 'firms_owner_ck: a firm always has an active owner'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER firms_keep_an_owner AFTER INSERT ON firms
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION firms_keep_an_owner();
CREATE CONSTRAINT TRIGGER firm_members_keep_an_owner AFTER UPDATE OR DELETE ON firm_members
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION firms_keep_an_owner();

CREATE TABLE firm_clients (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id        uuid        NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  name           text        NOT NULL,
  contact_kind   text,
  contact_value  text,
  note           text        NOT NULL DEFAULT '',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  -- Set when the details were erased and only a place holder for its jobs is left.
  erased_at      timestamptz,
  CONSTRAINT firm_clients_id_firm_uq UNIQUE (id, firm_id),
  CONSTRAINT firm_clients_name_ck    CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT firm_clients_contact_ck CHECK ((contact_kind IS NULL) = (contact_value IS NULL)
    AND (contact_kind IS NULL OR contact_kind IN ('phone', 'email'))
    AND (contact_value IS NULL OR char_length(contact_value) BETWEEN 3 AND 254)),
  CONSTRAINT firm_clients_note_ck    CHECK (char_length(note) <= 500),
  CONSTRAINT firm_clients_erased_ck  CHECK (erased_at IS NULL OR (contact_value IS NULL AND note = ''))
);
CREATE INDEX firm_clients_firm_idx ON firm_clients (firm_id, updated_at DESC);
CREATE TRIGGER firm_clients_set_updated_at BEFORE UPDATE ON firm_clients
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE firm_quote_counters (
  firm_id         uuid    NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  financial_year  text    NOT NULL,
  last_seq        integer NOT NULL,
  PRIMARY KEY (firm_id, financial_year),
  CONSTRAINT firm_quote_counters_seq_ck CHECK (last_seq BETWEEN 1 AND 999999)
);

-- Jobs. The four columns below lose NOT NULL; `projects_kind_ck` keeps it for marketplace jobs.
ALTER TABLE projects
  ADD COLUMN kind           text NOT NULL DEFAULT 'marketplace',
  ADD COLUMN firm_id        uuid REFERENCES firms(id) ON DELETE CASCADE,
  ADD COLUMN firm_client_id uuid,
  ALTER COLUMN conversation_id   DROP NOT NULL,
  ALTER COLUMN homeowner_user_id DROP NOT NULL,
  ALTER COLUMN professional_id   DROP NOT NULL,
  ADD CONSTRAINT projects_id_firm_uq UNIQUE (id, firm_id),
  ADD CONSTRAINT projects_firm_client_fk FOREIGN KEY (firm_client_id, firm_id)
    REFERENCES firm_clients (id, firm_id),
  ADD CONSTRAINT projects_kind_ck CHECK (
       (kind = 'marketplace' AND num_nulls(conversation_id, homeowner_user_id, professional_id) = 0
        AND num_nonnulls(firm_id, firm_client_id) = 0)
    OR (kind = 'external' AND num_nulls(firm_id, firm_client_id) = 0
        AND num_nonnulls(conversation_id, homeowner_user_id, professional_id, home_project_id,
                         board_id, design_project_id) = 0));
CREATE INDEX projects_firm_idx ON projects (firm_id, updated_at DESC) WHERE firm_id IS NOT NULL;
CREATE INDEX projects_firm_client_idx ON projects (firm_client_id) WHERE firm_client_id IS NOT NULL;

CREATE OR REPLACE FUNCTION projects_pair_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- An outside job has no pair: `projects_kind_ck` holds these three empty.
  IF NEW.kind = 'external' THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM conversations c
                  WHERE c.id = NEW.conversation_id
                    AND c.homeowner_user_id = NEW.homeowner_user_id
                    AND c.professional_id = NEW.professional_id) THEN
    RAISE EXCEPTION 'projects_pair_ck: the project people must be the conversation pair'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- A job never changes sides or firms.
CREATE FUNCTION projects_kind_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind IS DISTINCT FROM OLD.kind OR NEW.firm_id IS DISTINCT FROM OLD.firm_id THEN
    RAISE EXCEPTION 'projects_kind_fixed: a job keeps its kind and its firm'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER projects_kind_fixed BEFORE UPDATE OF kind, firm_id ON projects
  FOR EACH ROW EXECUTE FUNCTION projects_kind_fixed();

-- Plans.
ALTER TABLE home_plans
  ADD COLUMN firm_id     uuid,
  ADD COLUMN firm_job_id uuid,
  ALTER COLUMN owner_user_id DROP NOT NULL,
  ADD CONSTRAINT home_plans_firm_job_fk FOREIGN KEY (firm_job_id, firm_id)
    REFERENCES projects (id, firm_id) ON DELETE CASCADE,
  ADD CONSTRAINT home_plans_owner_ck CHECK (
       (owner_user_id IS NOT NULL AND num_nonnulls(firm_id, firm_job_id) = 0)
    OR (owner_user_id IS NULL AND project_id IS NULL AND num_nulls(firm_id, firm_job_id) = 0));
CREATE INDEX home_plans_firm_job_idx ON home_plans (firm_job_id, updated_at DESC) WHERE firm_job_id IS NOT NULL;
CREATE FUNCTION home_plans_owner_kind_fixed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.firm_id IS DISTINCT FROM OLD.firm_id OR NEW.firm_job_id IS DISTINCT FROM OLD.firm_job_id THEN
    RAISE EXCEPTION 'home_plans_owner_kind_fixed: a plan stays with its person or its firm job'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER home_plans_owner_kind_fixed BEFORE UPDATE OF firm_id, firm_job_id ON home_plans
  FOR EACH ROW EXECUTE FUNCTION home_plans_owner_kind_fixed();

CREATE TABLE firm_job_approvals (
  project_id           uuid        NOT NULL,
  version              integer     NOT NULL,
  firm_id              uuid        NOT NULL,
  recorded_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  recorded_at          timestamptz NOT NULL DEFAULT now(),
  approved_on          date        NOT NULL,
  proof_kind           text        NOT NULL,
  proof_note           text        NOT NULL DEFAULT '',
  total_paise          bigint      NOT NULL,
  PRIMARY KEY (project_id, version),
  CONSTRAINT firm_job_approvals_job_fk FOREIGN KEY (project_id, firm_id)
    REFERENCES projects (id, firm_id) ON DELETE CASCADE,
  CONSTRAINT firm_job_approvals_estimate_fk FOREIGN KEY (project_id, version)
    REFERENCES project_estimates (project_id, version) ON DELETE CASCADE,
  CONSTRAINT firm_job_approvals_proof_ck CHECK (proof_kind IN ('signed_copy', 'email', 'message', 'phone', 'in_person')),
  CONSTRAINT firm_job_approvals_note_ck  CHECK (char_length(proof_note) <= 280),
  CONSTRAINT firm_job_approvals_total_ck CHECK (total_paise >= 0)
);
CREATE INDEX firm_job_approvals_recorder_idx ON firm_job_approvals (recorded_by_user_id);

-- Written once. Account erasure may only take the recorder's name off it.
CREATE FUNCTION firm_job_approvals_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.project_id, NEW.version, NEW.firm_id, NEW.recorded_at, NEW.approved_on, NEW.proof_kind,
      NEW.proof_note, NEW.total_paise)
     IS DISTINCT FROM (OLD.project_id, OLD.version, OLD.firm_id, OLD.recorded_at, OLD.approved_on,
      OLD.proof_kind, OLD.proof_note, OLD.total_paise)
     OR NEW.recorded_by_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'firm_job_approvals_frozen: a recorded approval is never changed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER firm_job_approvals_frozen BEFORE UPDATE ON firm_job_approvals
  FOR EACH ROW EXECUTE FUNCTION firm_job_approvals_frozen();

GRANT SELECT, INSERT, UPDATE ON firms, firm_members, firm_quote_counters TO tatva_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON firm_clients TO tatva_app;
GRANT SELECT, INSERT ON firm_job_approvals TO tatva_app;
GRANT SELECT, UPDATE, DELETE ON firms, firm_members, firm_clients, firm_quote_counters, firm_job_approvals
  TO tatva_worker;
-- Account deletion hands a firm's quote links to the member who carries the firm on.
GRANT UPDATE (created_by_user_id) ON project_estimate_shares TO tatva_worker;

-- What a firm's quote covers and leaves out, kept beside its estimate. A final version's scope is
-- frozen with it; only the notes can be blanked, when a person's data is erased.

CREATE TABLE lab_estimate_scopes (
  project_id uuid        NOT NULL,
  version    integer     NOT NULL,
  scope      jsonb       NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, version),
  CONSTRAINT lab_estimate_scopes_estimate_fk FOREIGN KEY (project_id, version)
    REFERENCES project_estimates (project_id, version) ON DELETE CASCADE,
  CONSTRAINT lab_estimate_scopes_scope_ck CHECK (jsonb_typeof(scope) = 'object'
                                                 AND pg_column_size(scope) <= 16384)
);

CREATE FUNCTION lab_scope_without_notes(s jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_set(s, '{rows}', (
    SELECT coalesce(jsonb_agg(r.v || '{"note": null}'::jsonb ORDER BY r.n), '[]'::jsonb)
      FROM jsonb_array_elements(s -> 'rows') WITH ORDINALITY AS r(v, n)))
$$;

CREATE FUNCTION lab_estimate_scopes_draft_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.project_id = OLD.project_id AND NEW.version = OLD.version
     AND NEW.scope = lab_scope_without_notes(OLD.scope) THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM project_estimates
                  WHERE project_id = NEW.project_id AND version = NEW.version AND status = 'draft') THEN
    RAISE EXCEPTION 'lab_estimate_scopes: only a draft can change its scope'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER lab_estimate_scopes_draft_only BEFORE INSERT OR UPDATE ON lab_estimate_scopes
  FOR EACH ROW EXECUTE FUNCTION lab_estimate_scopes_draft_only();

GRANT SELECT, INSERT, UPDATE, DELETE ON lab_estimate_scopes TO tatva_app;
GRANT SELECT, UPDATE, DELETE ON lab_estimate_scopes TO tatva_worker;
