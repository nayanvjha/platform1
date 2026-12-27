-- 0470 what a firm allows, its export and its deletion (26 Dec 2026). Additive
-- only; it needs the row rules of 0464 and the support access of 0465.
--
-- * `firm_permissions` keeps every answer a firm gave, newest last. It knows two purposes: sending
--   work to an AI provider, and letting Tatva support look in. There is no purpose for training, so
--   training can neither be asked for nor recorded.
-- * An AI request of a firm needs a permission that holds now, and remembers which one it was. The
--   database refuses the row without one, so no route can forget to ask.
-- * Support access needs the firm's permission too, and ends with it.
-- * `firm_exports` is one copy of a firm's data made for its owner. The file is in private storage.
-- * `firm_deletions` outlives the firm: it holds ids, dates and counts, never a name.
--
-- Rollback: a later migration drops the triggers, the tables and `ai_runs.permission_id`.

CREATE TABLE firm_permissions (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  seq                 bigint      GENERATED ALWAYS AS IDENTITY,
  firm_id             uuid        NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  purpose             text        NOT NULL,
  allowed             boolean     NOT NULL,
  wording_version     text        NOT NULL,
  decided_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT firm_permissions_purpose_ck CHECK (purpose IN ('ai', 'support')),
  CONSTRAINT firm_permissions_wording_ck CHECK (char_length(wording_version) BETWEEN 1 AND 40)
);
CREATE INDEX firm_permissions_now_idx ON firm_permissions (firm_id, purpose, seq DESC);
CREATE INDEX firm_permissions_person_idx ON firm_permissions (decided_by_user_id);

CREATE TABLE firm_exports (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id               uuid        NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  requested_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  status                text        NOT NULL DEFAULT 'queued',
  storage_key           text,
  byte_size             bigint,
  sha256                text,
  contents              jsonb,
  error_code            text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  finished_at           timestamptz,
  expires_at            timestamptz,
  CONSTRAINT firm_exports_status_ck CHECK (status IN ('queued', 'building', 'ready', 'failed', 'expired')),
  CONSTRAINT firm_exports_ready_ck  CHECK (status <> 'ready' OR (storage_key IS NOT NULL AND expires_at IS NOT NULL)),
  CONSTRAINT firm_exports_error_ck  CHECK (error_code IS NULL OR error_code IN ('too_large', 'build'))
);
CREATE UNIQUE INDEX firm_exports_one_open_uq ON firm_exports (firm_id) WHERE status IN ('queued', 'building');
CREATE INDEX firm_exports_firm_idx ON firm_exports (firm_id, created_at DESC);
CREATE INDEX firm_exports_person_idx ON firm_exports (requested_by_user_id);

CREATE TABLE firm_deletions (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- No foreign key: the report stays after the firm has gone.
  firm_id               uuid        NOT NULL,
  requested_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  cancelled_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  status                text        NOT NULL DEFAULT 'waiting',
  created_at            timestamptz NOT NULL DEFAULT now(),
  execute_after         timestamptz NOT NULL,
  cancelled_at          timestamptz,
  completed_at          timestamptz,
  report                jsonb,
  CONSTRAINT firm_deletions_status_ck CHECK (status IN ('waiting', 'cancelled', 'done')),
  CONSTRAINT firm_deletions_done_ck   CHECK ((status = 'done') = (completed_at IS NOT NULL AND report IS NOT NULL)),
  CONSTRAINT firm_deletions_wait_ck   CHECK (execute_after >= created_at)
);
CREATE UNIQUE INDEX firm_deletions_one_waiting_uq ON firm_deletions (firm_id) WHERE status = 'waiting';
CREATE INDEX firm_deletions_due_idx ON firm_deletions (execute_after) WHERE status = 'waiting';
CREATE INDEX firm_deletions_person_idx ON firm_deletions (requested_by_user_id);
CREATE INDEX firm_deletions_canceller_idx ON firm_deletions (cancelled_by_user_id);

-- An answer is never rewritten. The erasure of an account takes the person off it.
CREATE FUNCTION firm_permissions_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.firm_id, NEW.purpose, NEW.allowed, NEW.wording_version, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.firm_id, OLD.purpose, OLD.allowed, OLD.wording_version, OLD.created_at)
     OR NEW.decided_by_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'firm_permissions_frozen: a new answer is a new row' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER firm_permissions_frozen BEFORE UPDATE ON firm_permissions
  FOR EACH ROW EXECUTE FUNCTION firm_permissions_frozen();

-- The permission that holds now, or null. It names no firm's data, only an id.
CREATE FUNCTION tatva_firm_permission(firm uuid, what text) RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN p.allowed THEN p.id END FROM firm_permissions p
   WHERE p.firm_id = firm AND p.purpose = what ORDER BY p.seq DESC LIMIT 1
$$;

-- The names a firm's AI request must not carry: the firm, its clients and its people. Only for the
-- firm the work is for.
CREATE FUNCTION tatva_firm_names(firm uuid) RETURNS text[]
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT ARRAY(
    SELECT business_name FROM firms WHERE id = firm AND firm = tatva_scope_firm()
    UNION SELECT name FROM firm_clients WHERE firm_id = firm AND firm = tatva_scope_firm() AND name IS NOT NULL
    UNION SELECT u.name FROM firm_members m JOIN users u ON u.id = m.user_id
           WHERE m.firm_id = firm AND firm = tatva_scope_firm() AND u.name IS NOT NULL)
$$;

-- What happened to a firm and its jobs, newest first, for its owner: the staff member by first name,
-- Tatva support only as that, with the reason they gave. Only for the firm the request is for.
CREATE FUNCTION tatva_firm_history(firm uuid, most integer)
  RETURNS TABLE (created_at timestamptz, action text, by_support boolean, person text, reason text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT a.created_at, a.action, a.actor_type = 'staff', split_part(btrim(u.name), ' ', 1),
         CASE WHEN a.actor_type = 'staff' THEN a.reason END
    FROM audit_log a LEFT JOIN users u ON a.actor_type = 'user' AND u.id = a.actor_id
   WHERE firm = tatva_scope_firm() AND firm = ANY (tatva_open_firms(session_user))
     AND ((a.entity_type = 'firm' AND a.entity_id = firm)
       OR (a.action LIKE 'firm\_job.%' AND a.entity_id IN (SELECT id FROM projects WHERE firm_id = firm)))
   ORDER BY a.created_at DESC, a.id DESC LIMIT least(most, 500)
$$;

ALTER TABLE ai_runs ADD COLUMN permission_id uuid REFERENCES firm_permissions(id) ON DELETE SET NULL;
CREATE INDEX ai_runs_permission_idx ON ai_runs (permission_id) WHERE permission_id IS NOT NULL;

CREATE FUNCTION ai_runs_firm_permission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.firm_id IS NULL THEN
    NEW.permission_id := NULL;
    RETURN NEW;
  END IF;
  NEW.permission_id := tatva_firm_permission(NEW.firm_id, 'ai');
  IF NEW.permission_id IS NULL THEN
    RAISE EXCEPTION 'firm_ai_not_allowed: this firm has not allowed AI' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ai_runs_firm_permission BEFORE INSERT ON ai_runs
  FOR EACH ROW EXECUTE FUNCTION ai_runs_firm_permission();

CREATE FUNCTION firm_support_access_permission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- A firm that does not exist is left to the foreign key, so both read as "no such firm".
  IF tatva_firm_permission(NEW.firm_id, 'support') IS NULL THEN
    RAISE EXCEPTION 'firm_support_not_allowed: no such firm, or it has not allowed support'
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER firm_support_access_permission BEFORE INSERT ON firm_support_access
  FOR EACH ROW EXECUTE FUNCTION firm_support_access_permission();

-- As 0465, and only while the firm still allows it.
CREATE FUNCTION tatva_support_firm_allowed(access uuid, person uuid) RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.firm_id FROM firm_support_access s
   WHERE s.id = access AND s.staff_id = person AND s.ended_at IS NULL AND s.expires_at > now()
     AND tatva_firm_permission(s.firm_id, 'support') IS NOT NULL
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['firm_permissions', 'firm_exports', 'firm_deletions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY firm_open ON %I USING (firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]))', t);
    EXECUTE format('CREATE POLICY owner_task ON %I TO %I USING (current_setting(''app.owner_task'', true) = ''on'')', t, current_user);
  END LOOP;
END $$;
-- The person who asked for it can read the report when the firm, and with it their role, is gone.
CREATE POLICY report_own ON firm_deletions FOR SELECT
  USING (requested_by_user_id = (SELECT tatva_person()) AND status = 'done');

GRANT SELECT, INSERT ON firm_permissions TO tatva_app;
GRANT USAGE ON SEQUENCE firm_permissions_seq_seq TO tatva_app;
GRANT SELECT, INSERT ON firm_exports, firm_deletions TO tatva_app;
GRANT UPDATE (status, cancelled_at, cancelled_by_user_id) ON firm_deletions TO tatva_app;
GRANT SELECT, UPDATE, DELETE ON firm_permissions, firm_exports, firm_deletions TO tatva_worker;
GRANT INSERT ON firm_deletions TO tatva_worker;
GRANT SELECT ON firm_permissions TO tatva_ai;

GRANT CREATE ON SCHEMA public TO tatva_rules;
GRANT SELECT ON firm_permissions TO tatva_rules;
CREATE POLICY rules_read ON firm_permissions FOR SELECT TO tatva_rules USING (true);
GRANT SELECT ON firm_clients TO tatva_rules;
GRANT SELECT (id, name) ON users TO tatva_rules;
CREATE POLICY rules_read ON firm_clients FOR SELECT TO tatva_rules USING (true);
GRANT SELECT (id, actor_type, actor_id, action, entity_type, entity_id, reason, created_at) ON audit_log
  TO tatva_rules;
REVOKE ALL ON FUNCTION tatva_firm_names(uuid), tatva_firm_history(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tatva_firm_history(uuid, integer) TO tatva_app;
ALTER FUNCTION tatva_firm_history(uuid, integer) OWNER TO tatva_rules;
GRANT EXECUTE ON FUNCTION tatva_firm_names(uuid) TO tatva_app, tatva_worker, tatva_ai;
ALTER FUNCTION tatva_firm_names(uuid) OWNER TO tatva_rules;
ALTER FUNCTION tatva_firm_permission(uuid, text) OWNER TO tatva_rules;
ALTER FUNCTION tatva_support_firm_allowed(uuid, uuid) OWNER TO tatva_rules;
SET LOCAL ROLE tatva_rules;
CREATE OR REPLACE FUNCTION tatva_support_firm() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT tatva_support_firm_allowed(nullif(current_setting('app.support_id', true), '')::uuid,
                                    nullif(current_setting('app.staff_id', true), '')::uuid)
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA public FROM tatva_rules;
