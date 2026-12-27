-- 0464 one firm never sees another firm's rows (26 Dec 2026).
--
-- The API and the worker check a person's place in a firm first. These row rules are a second lock
-- in the database, so a check left out by mistake still answers with no rows.
--
-- * Who is asking is told by settings that last one transaction (`set_config(…, true)`), so a pooled
--   connection never carries them on: `app.user_id` (a signed-in person), `app.firm_id` (one or more
--   firm ids, comma separated: narrows a person, or names the firm of a background job),
--   `app.link_hash` (a client's quote link), `app.invite_hash` (a person reading their invitations),
--   `app.file_id` (a signed file address) and `app.support_id` with `app.staff_id` (0465).
-- * A person sees a firm only while they are its active member, whatever firm the setting names.
--   With no setting at all, a firm's rows do not exist.
-- * Rows of people and marketplace jobs (`firm_id` is null) are not changed by any of this.
-- * FORCE is set, so the owner of the tables is held by the rules too. The owner login runs migrations
--   only: the migrator says `app.owner_task = 'on'` for its own connection, and nothing else does.
--   (A login that is a superuser or has BYPASSRLS skips every rule; the API refuses to run firms on
--   one, and `pg_dump` needs one.)
-- * The questions that must look past the rules are functions of `tatva_rules`, a role nobody can
--   sign in as, which may only read the few tables it needs.
--
-- Rollback: never by dropping a policy while firm data exists. Turn `features.lab_firms` off, go back
-- to the last API that sets the context, and fix forward.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tatva_rules') THEN CREATE ROLE tatva_rules NOLOGIN; END IF;
  -- The owner may hand functions to the role, but does not take on what it may see.
  IF NOT pg_has_role(current_user, 'tatva_rules', 'SET') THEN
    EXECUTE format('GRANT tatva_rules TO %I WITH INHERIT FALSE, SET TRUE', current_user);
  END IF;
END $$;

-- -- files and AI records name their firm -----------------------------------------------------------

-- The one firm the transaction works for, or null. New files and AI runs take it by default, so no
-- writer can forget it.
CREATE FUNCTION tatva_scope_firm() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN current_setting('app.firm_id', true) ~ '^[0-9a-f-]{36}$'
              THEN current_setting('app.firm_id', true)::uuid END
$$;

-- Without a default first: a volatile-looking default would rewrite the whole table.
ALTER TABLE files ADD COLUMN firm_id uuid REFERENCES firms(id) ON DELETE SET NULL;
ALTER TABLE files ALTER COLUMN firm_id SET DEFAULT tatva_scope_firm();
CREATE INDEX files_firm_idx ON files (firm_id) WHERE firm_id IS NOT NULL;

ALTER TABLE ai_runs
  ADD COLUMN firm_id uuid REFERENCES firms(id) ON DELETE CASCADE,
  -- A firm's requests and answers are never used for training or shared evaluation. There is no
  -- setting for it: the database refuses the row.
  ADD COLUMN training_use boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT ai_runs_firm_training_ck CHECK (firm_id IS NULL OR NOT training_use);
ALTER TABLE ai_runs ALTER COLUMN firm_id SET DEFAULT tatva_scope_firm();
CREATE INDEX ai_runs_firm_idx ON ai_runs (firm_id) WHERE firm_id IS NOT NULL;

UPDATE files f SET firm_id = p.firm_id
  FROM project_estimate_exports x JOIN projects p ON p.id = x.project_id
 WHERE x.file_id = f.id AND p.firm_id IS NOT NULL;
UPDATE files f SET firm_id = p.firm_id
  FROM plan_exports x JOIN home_plans p ON p.id = x.plan_id
 WHERE x.file_id = f.id AND p.firm_id IS NOT NULL;

-- -- who is asking ----------------------------------------------------------------------------------

CREATE FUNCTION tatva_setting_ids(name text) RETURNS uuid[]
  LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE WHEN coalesce(current_setting(name, true), '') = '' THEN NULL
              ELSE string_to_array(current_setting(name, true), ',')::uuid[] END
$$;
CREATE FUNCTION tatva_person() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, pg_temp AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

-- The firms whose rows may be seen now. `reader` is the role running the query: only the worker's
-- roles may name a firm without a person.
CREATE FUNCTION tatva_open_firms(reader name) RETURNS uuid[]
  LANGUAGE sql STABLE PARALLEL SAFE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE
    WHEN tatva_person() IS NOT NULL THEN ARRAY(
      SELECT m.firm_id FROM firm_members m
       WHERE m.user_id = tatva_person() AND m.status = 'active'
         AND (tatva_setting_ids('app.firm_id') IS NULL OR m.firm_id = ANY (tatva_setting_ids('app.firm_id'))))
    WHEN pg_has_role(reader, 'tatva_worker', 'member') OR pg_has_role(reader, 'tatva_ai', 'member')
      THEN coalesce(tatva_setting_ids('app.firm_id'), '{}')
    ELSE '{}' END
$$;

-- The job behind a live quote link, and its firm. A link that is unknown, revoked or expired is none.
CREATE FUNCTION tatva_link_job() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.project_id FROM project_estimate_shares s
   WHERE coalesce(current_setting('app.link_hash', true), '') <> ''
     AND s.token_hash = current_setting('app.link_hash', true)
     AND s.revoked_at IS NULL AND s.expires_at > now()
$$;
CREATE FUNCTION tatva_link_firm() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT p.firm_id FROM projects p WHERE p.id = tatva_link_job()
$$;
CREATE FUNCTION tatva_invite_hash() RETURNS text
  LANGUAGE sql STABLE PARALLEL SAFE SET search_path = pg_catalog, pg_temp AS $$
  SELECT nullif(current_setting('app.invite_hash', true), '')
$$;
CREATE FUNCTION tatva_invited_firms() RETURNS uuid[]
  LANGUAGE sql STABLE PARALLEL SAFE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT ARRAY(SELECT firm_id FROM firm_members
                WHERE invited_phone_hash = tatva_invite_hash() AND status = 'invited')
$$;

-- -- questions the services may ask without seeing a row ----------------------------------------------

-- Which firm a record belongs to, so that a request that named only a plan, a file or an AI run can
-- say who it works for. It gives no permission: the row still opens only to that firm's own staff.
CREATE FUNCTION tatva_firm_of(kind text, record uuid) RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE kind
    WHEN 'plan' THEN (SELECT firm_id FROM home_plans WHERE id = record)
    WHEN 'file' THEN (SELECT firm_id FROM files WHERE id = record)
    WHEN 'ai_run' THEN (SELECT firm_id FROM ai_runs WHERE id = record)
  END
$$;
CREATE FUNCTION tatva_firms_started(person uuid) RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT count(*)::int FROM firms WHERE created_by_user_id = person
$$;
CREATE FUNCTION tatva_professional_has_firm(professional uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM firms WHERE professional_id = professional)
$$;
CREATE FUNCTION tatva_firm_is_new(firm uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM firms WHERE id = firm AND created_by_user_id = tatva_person())
     AND NOT EXISTS (SELECT 1 FROM firm_members WHERE firm_id = firm)
$$;

-- Money is counted over every run, a firm's too: numbers only, never a request or an answer.
CREATE FUNCTION tatva_ai_spend(since timestamptz, OUT cost_paise bigint, OUT reserved_paise bigint)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT (SELECT coalesce(sum(r.cost_paise), 0) FROM ai_runs r WHERE r.created_at >= since),
         (SELECT coalesce(sum(r.reserved_paise), 0) FROM ai_runs r
           WHERE r.status IN ('queued', 'running', 'partial'))
$$;
CREATE FUNCTION tatva_ai_waiting(person uuid, OUT runs integer, OUT credits integer)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT count(*)::int, coalesce(sum(credit_price), 0)::int FROM ai_runs
   WHERE user_id = person AND status IN ('queued', 'running', 'partial')
$$;
CREATE FUNCTION tatva_ai_numbers(since timestamptz) RETURNS TABLE (
    capability ai_capability, status ai_run_status, cost_paise integer, credits_charged integer,
    data_left_india boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT capability, status, cost_paise, credits_charged, data_left_india FROM ai_runs
   WHERE created_at >= since
$$;

-- For the worker only: the firms an erased person had a hand in, and every firm (for the sweeps that
-- remove old rows by their age).
CREATE FUNCTION tatva_firms_of_person(person uuid) RETURNS uuid[]
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT ARRAY(
    SELECT id FROM firms WHERE created_by_user_id = person
        OR professional_id IN (SELECT id FROM professionals WHERE user_id = person)
    UNION SELECT firm_id FROM firm_members WHERE person IN (user_id, invited_by_user_id)
    UNION SELECT firm_id FROM files WHERE owner_user_id = person AND firm_id IS NOT NULL
    UNION SELECT firm_id FROM ai_runs WHERE user_id = person AND firm_id IS NOT NULL
    UNION SELECT p.firm_id FROM project_estimate_exports x JOIN projects p ON p.id = x.project_id
           WHERE x.requested_by_user_id = person AND p.firm_id IS NOT NULL)
$$;
CREATE FUNCTION tatva_all_firms() RETURNS uuid[]
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT ARRAY(SELECT id FROM firms)
$$;
REVOKE ALL ON FUNCTION tatva_firms_of_person(uuid), tatva_all_firms() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tatva_firms_of_person(uuid), tatva_all_firms() TO tatva_worker;
GRANT EXECUTE ON FUNCTION tatva_all_firms() TO tatva_ai;

-- Runs at commit, when the last owner may already have left and would no longer see the firm.
ALTER FUNCTION firms_keep_an_owner() SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp;

-- -- the rules --------------------------------------------------------------------------------------

ALTER TABLE firms ENABLE ROW LEVEL SECURITY;
CREATE POLICY firm_open ON firms USING (id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]));
CREATE POLICY firm_start ON firms FOR INSERT WITH CHECK (created_by_user_id = (SELECT tatva_person()));
CREATE POLICY firm_invited ON firms FOR SELECT USING (id = ANY ((SELECT tatva_invited_firms())::uuid[]));
CREATE POLICY firm_link ON firms FOR SELECT USING (id = (SELECT tatva_link_firm()));

ALTER TABLE firm_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY firm_open ON firm_members
  USING (firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]));
-- One's own rows, also after leaving, to read only.
CREATE POLICY member_own ON firm_members FOR SELECT USING (user_id = (SELECT tatva_person()));
CREATE POLICY member_first ON firm_members FOR INSERT
  WITH CHECK (user_id = (SELECT tatva_person()) AND role = 'owner' AND tatva_firm_is_new(firm_id));
CREATE POLICY member_invited ON firm_members FOR SELECT
  USING (status = 'invited' AND invited_phone_hash = (SELECT tatva_invite_hash()));
CREATE POLICY member_answer ON firm_members FOR UPDATE
  USING (status = 'invited' AND invited_phone_hash = (SELECT tatva_invite_hash()))
  WITH CHECK (user_id = (SELECT tatva_person()) AND status IN ('active', 'declined'));

-- Rows that always belong to a firm.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['firm_clients', 'firm_quote_counters', 'firm_job_approvals',
    'intelligence_projects', 'intelligence_versions', 'intelligence_rate_books'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY firm_open ON %I USING (firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]))', t);
  END LOOP;
END $$;

-- Rows of a person, a marketplace job or a firm.
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY firm_open ON projects
  USING (firm_id IS NULL OR firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]));
CREATE POLICY firm_link ON projects FOR SELECT USING (id = (SELECT tatva_link_job()));
ALTER TABLE home_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY firm_open ON home_plans
  USING (firm_id IS NULL OR firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]));
ALTER TABLE files ENABLE ROW LEVEL SECURITY;
CREATE POLICY firm_open ON files
  USING (firm_id IS NULL OR firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]));
CREATE POLICY file_link ON files FOR SELECT
  USING (id = (SELECT nullif(current_setting('app.file_id', true), '')::uuid));
ALTER TABLE ai_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY firm_open ON ai_runs
  USING (firm_id IS NULL OR firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]));

-- Rows that hang off one of those: they open when it does. The parent is read under its own rule.
DO $$
DECLARE r record; q text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('home_plans', 'plan_id', ARRAY[
        'drawing_issues', 'execution_approvals', 'geometry_jobs', 'home_plan_versions',
        'plan_comment_reads', 'plan_exports', 'plan_locks', 'plan_members', 'plan_quotes',
        'plan_reviews', 'plan_room_links', 'plan_shares', 'plan_threads', 'project_assets',
        'site_capture_measurements', 'site_capture_notes', 'site_capture_photos', 'site_visits',
        'spatial_captures', 'spec_items', 'spec_samples', 'validation_records']),
      ('projects', 'project_id', ARRAY[
        'lab_estimate_scopes', 'professional_reviews', 'project_estimate_exports',
        'project_estimate_fee_choices', 'project_estimate_fee_options', 'project_estimate_lines',
        'project_estimate_milestones', 'project_estimate_shares', 'project_estimates',
        'project_events', 'project_evidence', 'project_exports', 'project_handover_lines',
        'project_issues', 'project_milestones', 'review_requests']),
      ('plan_threads', 'thread_id', ARRAY['plan_comments']),
      ('plan_quotes', 'quote_id', ARRAY['plan_quote_acceptances']),
      ('plan_reviews', 'review_id', ARRAY['plan_review_comments']),
      ('drawing_issues', 'issue_id', ARRAY['drawing_issue_files']),
      ('project_milestones', 'milestone_id', ARRAY['project_milestone_date_changes']),
      ('site_visits', 'visit_id', ARRAY['site_measurements']),
      ('site_measurements', 'measurement_id', ARRAY['site_measurement_photos']),
      ('ai_runs', 'run_id', ARRAY['ai_run_events', 'ai_run_outputs'])
    ) AS v (parent, col, kids)
  LOOP
    FOREACH q IN ARRAY r.kids LOOP
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', q);
      EXECUTE format(
        'CREATE POLICY firm_open ON %1$I USING (%2$I IS NULL OR EXISTS (SELECT 1 FROM %3$I up WHERE up.id = %1$I.%2$I))',
        q, r.col, r.parent);
    END LOOP;
  END LOOP;
END $$;

-- -- the two roles that look past the rules --------------------------------------------------------

GRANT USAGE, CREATE ON SCHEMA public TO tatva_rules;
GRANT SELECT ON firms, firm_members, professionals, projects, home_plans, files, ai_runs,
  project_estimate_shares, project_estimate_exports TO tatva_rules;
DO $$
DECLARE t text; f regprocedure;
BEGIN
  FOREACH t IN ARRAY ARRAY['firms', 'firm_members', 'projects', 'home_plans', 'files', 'ai_runs',
                           'project_estimate_shares', 'project_estimate_exports'] LOOP
    EXECUTE format('CREATE POLICY rules_read ON %I FOR SELECT TO tatva_rules USING (true)', t);
  END LOOP;
  FOR f IN SELECT oid FROM pg_proc
            WHERE pronamespace = 'public'::regnamespace AND prosecdef
              AND (proname LIKE 'tatva\_%' OR proname = 'firms_keep_an_owner') LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO tatva_rules', f);
  END LOOP;
  FOR t IN SELECT relname FROM pg_class
            WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relrowsecurity LOOP
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY owner_task ON %I TO %I USING (current_setting(''app.owner_task'', true) = ''on'')', t, current_user);
  END LOOP;
END $$;
REVOKE CREATE ON SCHEMA public FROM tatva_rules;

-- The AI worker reads `project_assets`; its rule looks at the plan's firm.
GRANT SELECT (id, firm_id) ON home_plans TO tatva_ai;
