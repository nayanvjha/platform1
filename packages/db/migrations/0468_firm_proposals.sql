-- 0468 a firm's proposal and its client's answer (27 Dec 2026). Additive, but
-- for one check of 0041 that is widened. Numbered after 0464, whose row rules it needs.
--
-- * `firm_proposals` is what one final version of a quote was made from: the design version, its plan,
--   what each piece is and costs, and what is left out, with the fingerprint of all of it and of the
--   quote itself. Written once, together with the final version.
-- * `firm_proposal_answers` is what someone who held the private link answered: a yes to exactly that
--   fingerprint, or a change they ask for. The name is the one they typed. Nobody proved who they are,
--   and no page may say that anybody did. One yes a version, never changed.
-- * An agreed quote needed a person of Tatva who decided. A client of a firm has no account, so the
--   link they answered on may stand there.
-- * A link may read its job and not write it. `tatva_link_agreed` moves the job on, only when the yes
--   is there and the quote version is accepted.
--
-- Rollback (forward-only migrator): a later migration drops both tables and the function, puts
-- `project_estimates_decided_ck` back as in 0041 and drops the column.

CREATE TABLE firm_proposals (
  project_id          uuid        NOT NULL,
  version             integer     NOT NULL,
  firm_id             uuid        NOT NULL,
  design_id           uuid        NOT NULL,
  design_version      integer     NOT NULL,
  content             jsonb       NOT NULL,
  fingerprint         text        NOT NULL,
  created_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, version),
  CONSTRAINT firm_proposals_job_fk FOREIGN KEY (project_id, firm_id)
    REFERENCES projects (id, firm_id) ON DELETE CASCADE,
  CONSTRAINT firm_proposals_estimate_fk FOREIGN KEY (project_id, version)
    REFERENCES project_estimates (project_id, version) ON DELETE CASCADE,
  CONSTRAINT firm_proposals_print_ck   CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  CONSTRAINT firm_proposals_content_ck CHECK (jsonb_typeof(content) = 'object')
);
CREATE INDEX firm_proposals_design_idx ON firm_proposals (firm_id, design_id, created_at DESC);
CREATE INDEX firm_proposals_maker_idx ON firm_proposals (created_by_user_id);

CREATE TABLE firm_proposal_answers (
  seq          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  project_id   uuid        NOT NULL,
  version      integer     NOT NULL,
  share_id     uuid        NOT NULL,
  kind         text        NOT NULL,
  fingerprint  text        NOT NULL,
  name         text        NOT NULL,
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT firm_proposal_answers_proposal_fk FOREIGN KEY (project_id, version)
    REFERENCES firm_proposals (project_id, version) ON DELETE CASCADE,
  CONSTRAINT firm_proposal_answers_kind_ck CHECK (kind IN ('approved', 'change')),
  CONSTRAINT firm_proposal_answers_name_ck CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT firm_proposal_answers_note_ck CHECK ((kind = 'change') = (note IS NOT NULL)
                                                  AND char_length(note) BETWEEN 1 AND 1000)
);
CREATE INDEX firm_proposal_answers_version_idx ON firm_proposal_answers (project_id, version, seq);
CREATE UNIQUE INDEX firm_proposal_answers_yes_uq ON firm_proposal_answers (project_id, version)
  WHERE kind = 'approved';

-- Only the erasure of an account may touch a proposal, and only to take the maker's name off it.
CREATE FUNCTION firm_proposals_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'firm_proposals'
     AND to_jsonb(NEW) - 'created_by_user_id' = to_jsonb(OLD) - 'created_by_user_id'
     AND to_jsonb(NEW) -> 'created_by_user_id' = 'null'::jsonb THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'firm_proposals_frozen: what a client was sent or answered is never changed'
    USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER firm_proposals_frozen BEFORE UPDATE ON firm_proposals
  FOR EACH ROW EXECUTE FUNCTION firm_proposals_frozen();
CREATE TRIGGER firm_proposal_answers_frozen BEFORE UPDATE ON firm_proposal_answers
  FOR EACH ROW EXECUTE FUNCTION firm_proposals_frozen();

ALTER TABLE project_estimates ADD COLUMN decided_by_share_id uuid;
ALTER TABLE project_estimates DROP CONSTRAINT project_estimates_decided_ck;
ALTER TABLE project_estimates ADD CONSTRAINT project_estimates_decided_ck
  CHECK (status NOT IN ('accepted', 'declined')
         OR (decided_at IS NOT NULL AND num_nonnulls(decided_by_user_id, decided_by_share_id) > 0));

-- -- the row rules ----------------------------------------------------------------------------------

ALTER TABLE firm_proposals ENABLE ROW LEVEL SECURITY;
ALTER TABLE firm_proposals FORCE ROW LEVEL SECURITY;
ALTER TABLE firm_proposal_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE firm_proposal_answers FORCE ROW LEVEL SECURITY;
CREATE POLICY firm_open ON firm_proposals
  USING (firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]));
CREATE POLICY firm_link ON firm_proposals FOR SELECT USING (project_id = (SELECT tatva_link_job()));
-- The firm reads the answers. Only the link writes one, so staff cannot answer for their client.
CREATE POLICY firm_open ON firm_proposal_answers
  USING (EXISTS (SELECT 1 FROM firm_proposals p
                  WHERE p.project_id = firm_proposal_answers.project_id
                    AND p.version = firm_proposal_answers.version))
  WITH CHECK (project_id = (SELECT tatva_link_job()));
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['firm_proposals', 'firm_proposal_answers'] LOOP
    EXECUTE format('CREATE POLICY owner_task ON %I TO %I USING (current_setting(''app.owner_task'', true) = ''on'')', t, current_user);
  END LOOP;
END $$;

GRANT SELECT, INSERT ON firm_proposals, firm_proposal_answers TO tatva_app;
GRANT SELECT, UPDATE, DELETE ON firm_proposals, firm_proposal_answers TO tatva_worker;

CREATE FUNCTION tatva_link_agreed() RETURNS boolean
  LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH yes AS (
    SELECT e.project_id, e.version FROM project_estimates e
      JOIN project_estimate_shares s ON s.project_id = e.project_id AND s.version = e.version
      JOIN firm_proposal_answers a ON a.project_id = e.project_id AND a.version = e.version
     WHERE e.project_id = tatva_link_job() AND e.status = 'accepted' AND a.kind = 'approved'
       AND s.token_hash = current_setting('app.link_hash', true)
  ), moved AS (
    UPDATE projects p SET status = 'active', accepted_estimate_version = yes.version,
                          accepted_at = now(), updated_at = now()
      FROM yes WHERE p.id = yes.project_id AND p.status IN ('proposed', 'active')
    RETURNING p.id
  )
  SELECT EXISTS (SELECT 1 FROM moved)
$$;
GRANT SELECT ON project_estimates, firm_proposals, firm_proposal_answers TO tatva_rules;
GRANT UPDATE (status, accepted_estimate_version, accepted_at, updated_at) ON projects TO tatva_rules;
CREATE POLICY rules_read ON project_estimates FOR SELECT TO tatva_rules USING (true);
CREATE POLICY rules_read ON firm_proposal_answers FOR SELECT TO tatva_rules USING (true);
CREATE POLICY rules_agreed ON projects FOR UPDATE TO tatva_rules USING (id = (SELECT tatva_link_job()));
GRANT USAGE, CREATE ON SCHEMA public TO tatva_rules;
ALTER FUNCTION tatva_link_agreed() OWNER TO tatva_rules;
REVOKE CREATE ON SCHEMA public FROM tatva_rules;
