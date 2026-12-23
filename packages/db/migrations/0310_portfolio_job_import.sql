-- 0310 portfolio job facts and import from a Tatva job (HZ-04, TATVA-MVP-EXPERIENCE). Additive only.
--
-- * `area_sqft`, `job_budget_band`, `scope`: optional facts a homeowner reads on a project (size, the
--   money band in the HZ-01 codes of 0213, up to five scope tags). `budget_band` (0044) is the Ideas
--   inspiration tier and stays as it is: a different question, so a different column.
-- * `source_job_id`: the job (`projects`) a portfolio project was imported from. Set once by the import
--   route. ON DELETE SET NULL keeps the portfolio row if a job row ever goes; the guard below still
--   holds for every row that has one.
-- * Guard `portfolio_projects_job_consent_guard`: a project imported from a job is published only while
--   that job's homeowner has a granted consent for this very portfolio project and job. The API also
--   checks that the agreed content matches (hash); this trigger is the backstop for every other path
--   (staff restore, scripts), so AC-1 ("0 imported projects published without a granted consent")
--   holds in the database, whatever the switches say.
--
-- Rollback (forward-only migrator): a later migration DROPs the trigger and function, then the four
-- columns and their checks.

ALTER TABLE portfolio_projects
  ADD COLUMN area_sqft       integer,
  ADD COLUMN job_budget_band text,
  ADD COLUMN scope           text[] NOT NULL DEFAULT '{}',
  ADD COLUMN source_job_id   uuid REFERENCES projects(id) ON DELETE SET NULL;

ALTER TABLE portfolio_projects
  ADD CONSTRAINT portfolio_area_sqft_ck CHECK (area_sqft IS NULL OR area_sqft BETWEEN 50 AND 100000),
  ADD CONSTRAINT portfolio_job_budget_band_ck
    CHECK (job_budget_band IS NULL OR job_budget_band IN ('under_5l', '5_to_15l', '15_to_40l', '40l_plus')),
  ADD CONSTRAINT portfolio_scope_ck
    CHECK (cardinality(scope) <= 5
           AND scope <@ ARRAY['full_home', 'kitchen_only', 'single_room', 'renovation', 'new_build',
                              'furniture_only', 'bathroom', 'false_ceiling', 'painting', 'lighting']::text[]);

CREATE INDEX portfolio_source_job_idx ON portfolio_projects (source_job_id) WHERE source_job_id IS NOT NULL;

CREATE FUNCTION portfolio_projects_job_consent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'published' AND NEW.source_job_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'published'
          OR OLD.source_job_id IS DISTINCT FROM NEW.source_job_id)
     AND NOT EXISTS (SELECT 1 FROM portfolio_consents c
                      WHERE c.portfolio_project_id = NEW.id
                        AND c.project_id = NEW.source_job_id
                        AND c.status = 'granted') THEN
    RAISE EXCEPTION 'portfolio_job_consent_ck: a project imported from a job needs the homeowner''s consent'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER portfolio_projects_job_consent_guard
  BEFORE INSERT OR UPDATE OF status, source_job_id ON portfolio_projects
  FOR EACH ROW EXECUTE FUNCTION portfolio_projects_job_consent_guard();
