-- 0465 a Tatva staff member may look into a firm only with a reason and for a short time (
-- 26 Dec 2026). Off by default behind `features.lab_firm_support`; the firm's own
-- people can read every row about their firm. It opens the firm for reading alone: `firm_support`
-- policies are FOR SELECT, and the API runs a support read in a READ ONLY transaction.
--
-- Rollback: a later migration drops the policies, the function and the table.

CREATE TABLE firm_support_access (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id     uuid        NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  staff_id    uuid        NOT NULL REFERENCES staff(id),
  reason      text        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  ended_at    timestamptz,
  CONSTRAINT firm_support_access_reason_ck CHECK (char_length(btrim(reason)) BETWEEN 10 AND 300),
  CONSTRAINT firm_support_access_time_ck   CHECK (expires_at > created_at AND expires_at <= created_at + interval '1 hour')
);
CREATE INDEX firm_support_access_firm_idx ON firm_support_access (firm_id, created_at DESC);
CREATE INDEX firm_support_access_staff_idx ON firm_support_access (staff_id);

-- What was asked for never changes; it can only be ended, once.
CREATE FUNCTION firm_support_access_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.firm_id, NEW.staff_id, NEW.reason, NEW.created_at, NEW.expires_at)
     IS DISTINCT FROM (OLD.id, OLD.firm_id, OLD.staff_id, OLD.reason, OLD.created_at, OLD.expires_at)
     OR OLD.ended_at IS NOT NULL THEN
    RAISE EXCEPTION 'firm_support_access_frozen: a support access is only ever ended'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER firm_support_access_frozen BEFORE UPDATE ON firm_support_access
  FOR EACH ROW EXECUTE FUNCTION firm_support_access_frozen();

CREATE FUNCTION tatva_support_firm() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.firm_id FROM firm_support_access s
   WHERE s.id = nullif(current_setting('app.support_id', true), '')::uuid
     AND s.staff_id = nullif(current_setting('app.staff_id', true), '')::uuid
     AND s.ended_at IS NULL AND s.expires_at > now()
$$;

ALTER TABLE firm_support_access ENABLE ROW LEVEL SECURITY;
CREATE POLICY firm_open ON firm_support_access FOR SELECT
  USING (firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]));
CREATE POLICY support_own ON firm_support_access
  USING (staff_id = (SELECT nullif(current_setting('app.staff_id', true), '')::uuid));

-- What support may read: the firm, its people's roles, its jobs, plans and quotes. Never its clients,
-- its agreements' notes, its rate book or its Tatva Intelligence projects.
CREATE POLICY firm_support ON firms FOR SELECT USING (id = (SELECT tatva_support_firm()));
CREATE POLICY firm_support ON firm_members FOR SELECT USING (firm_id = (SELECT tatva_support_firm()));
CREATE POLICY firm_support ON projects FOR SELECT USING (firm_id = (SELECT tatva_support_firm()));
CREATE POLICY firm_support ON home_plans FOR SELECT USING (firm_id = (SELECT tatva_support_firm()));

GRANT SELECT ON firm_support_access TO tatva_app, tatva_worker;
GRANT SELECT, INSERT, UPDATE (ended_at) ON firm_support_access TO tatva_admin;
GRANT SELECT ON firms, firm_members TO tatva_admin;

GRANT CREATE ON SCHEMA public TO tatva_rules;
GRANT SELECT ON firm_support_access TO tatva_rules;
CREATE POLICY rules_read ON firm_support_access FOR SELECT TO tatva_rules USING (true);
ALTER FUNCTION tatva_support_firm() OWNER TO tatva_rules;
REVOKE CREATE ON SCHEMA public FROM tatva_rules;
ALTER TABLE firm_support_access FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
  EXECUTE format('CREATE POLICY owner_task ON firm_support_access TO %I USING (current_setting(''app.owner_task'', true) = ''on'')', current_user);
END $$;
