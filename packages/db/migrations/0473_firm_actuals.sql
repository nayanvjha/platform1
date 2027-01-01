-- 0473 a person's check of a quote, and what the job cost in the end (27 Dec
-- 2026). Additive only; it needs 0472 (`firm_record_frozen`).
--
-- * `firm_quote_checks` is a named person's check of one final version: the total they read, and each
--   fault with its reason. No fault means right. A final version never changes, so neither does what
--   was checked; the newest check counts.
-- * `firm_actuals` is what one line of the agreed quote used and cost, from the firm's own papers. A
--   row without a line is something the quote did not have. A correction is a new row that names the
--   one it replaces. It is the firm's cost, so it is never on anything a client sees.
--
-- The rule names the open firms itself: through a link to a quote the job is readable, and what it cost
-- must not be.
--
-- Rollback: a later migration drops both tables.

CREATE TABLE firm_quote_checks (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  seq                 bigint      GENERATED ALWAYS AS IDENTITY,
  project_id          uuid        NOT NULL,
  version             integer     NOT NULL,
  total_paise         bigint      NOT NULL,
  faults              jsonb       NOT NULL DEFAULT '[]',
  checked_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, version) REFERENCES project_estimates (project_id, version) ON DELETE CASCADE,
  CONSTRAINT firm_quote_checks_total_ck  CHECK (total_paise >= 0),
  CONSTRAINT firm_quote_checks_faults_ck CHECK (jsonb_typeof(faults) = 'array')
);
CREATE INDEX firm_quote_checks_version_idx ON firm_quote_checks (project_id, version, seq DESC);
CREATE INDEX firm_quote_checks_person_idx ON firm_quote_checks (checked_by_user_id);

CREATE TABLE firm_actuals (
  id                   uuid          PRIMARY KEY,
  seq                  bigint        GENERATED ALWAYS AS IDENTITY,
  project_id           uuid          NOT NULL,
  version              integer       NOT NULL,
  line_key             uuid,
  label                text,
  quantity             numeric(12,3),
  amount_paise         bigint        NOT NULL,
  source               text          NOT NULL,
  source_ref           text          NOT NULL,
  dated_on             date          NOT NULL,
  reason               text,
  replaces_id          uuid          UNIQUE REFERENCES firm_actuals(id) ON DELETE CASCADE,
  recorded_by_user_id  uuid          REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz   NOT NULL DEFAULT now(),
  FOREIGN KEY (project_id, version) REFERENCES project_estimates (project_id, version) ON DELETE CASCADE,
  CONSTRAINT firm_actuals_what_ck     CHECK ((line_key IS NULL) = (label IS NOT NULL)),
  CONSTRAINT firm_actuals_label_ck    CHECK (char_length(label) BETWEEN 1 AND 120),
  CONSTRAINT firm_actuals_quantity_ck CHECK (quantity >= 0),
  CONSTRAINT firm_actuals_amount_ck   CHECK (amount_paise >= 0),
  CONSTRAINT firm_actuals_source_ck   CHECK (source IN ('supplier_bill', 'contractor_bill', 'wage_record', 'stock_record', 'other_record')),
  CONSTRAINT firm_actuals_ref_ck      CHECK (char_length(source_ref) BETWEEN 1 AND 60),
  CONSTRAINT firm_actuals_reason_ck   CHECK (reason IN ('design_change', 'missed_item', 'rate', 'site_condition', 'measurement', 'unknown'))
);
CREATE INDEX firm_actuals_job_idx ON firm_actuals (project_id, seq);
-- One first row for each line; everything after it replaces another row.
CREATE UNIQUE INDEX firm_actuals_line_uq ON firm_actuals (project_id, version, line_key)
  WHERE replaces_id IS NULL AND line_key IS NOT NULL;
CREATE INDEX firm_actuals_person_idx ON firm_actuals (recorded_by_user_id);

CREATE TRIGGER firm_quote_checks_frozen BEFORE UPDATE ON firm_quote_checks
  FOR EACH ROW EXECUTE FUNCTION firm_record_frozen('checked_by_user_id');
CREATE TRIGGER firm_actuals_frozen BEFORE UPDATE ON firm_actuals
  FOR EACH ROW EXECUTE FUNCTION firm_record_frozen('recorded_by_user_id');

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['firm_quote_checks', 'firm_actuals'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY firm_open ON %I USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = project_id AND p.firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[])))', t);
    EXECUTE format('CREATE POLICY owner_task ON %I TO %I USING (current_setting(''app.owner_task'', true) = ''on'')', t, current_user);
  END LOOP;
END $$;

GRANT SELECT, INSERT ON firm_quote_checks, firm_actuals TO tatva_app;
GRANT USAGE ON SEQUENCE firm_quote_checks_seq_seq, firm_actuals_seq_seq TO tatva_app;
GRANT SELECT, UPDATE, DELETE ON firm_quote_checks, firm_actuals TO tatva_worker;
