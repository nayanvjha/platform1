-- 0466 a firm's own rate files (26 Dec 2026). Additive only. Numbered after
-- 0464, whose row rules it needs.
--
-- * `firm_rate_books` is one confirmed version. Versions of a firm count up and are never changed: a
--   new file makes a new version, and a version can only be withdrawn, once.
-- * `firm_rate_rows` are its rates. `stated_paise` is what the file says, `rate_paise` the same before
--   GST. A quote line copies the rate and remembers the row in `project_estimate_lines.rate_item_id`,
--   so no later version reaches a quote by itself.
-- * The file itself is not stored: only its name and fingerprint.
--
-- Rollback (forward-only migrator): a later migration DROPs the two tables and the function.

CREATE TABLE firm_rate_books (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  firm_id               uuid        NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  version               integer     NOT NULL,
  name                  text        NOT NULL,
  city                  text,
  starts_on             date        NOT NULL,
  ends_on               date        NOT NULL,
  file_name             text        NOT NULL,
  file_sha256           text        NOT NULL,
  left_out              integer     NOT NULL,
  created_by_user_id    uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  withdrawn_at          timestamptz,
  withdrawn_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT firm_rate_books_version_uq UNIQUE (firm_id, version),
  CONSTRAINT firm_rate_books_firm_uq    UNIQUE (id, firm_id),
  CONSTRAINT firm_rate_books_version_ck CHECK (version BETWEEN 1 AND 1000),
  CONSTRAINT firm_rate_books_name_ck    CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  CONSTRAINT firm_rate_books_city_ck    CHECK (city IS NULL OR char_length(btrim(city)) BETWEEN 1 AND 60),
  CONSTRAINT firm_rate_books_dates_ck   CHECK (starts_on <= ends_on),
  CONSTRAINT firm_rate_books_file_ck    CHECK (char_length(file_name) BETWEEN 1 AND 200
                                               AND file_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT firm_rate_books_out_ck     CHECK (left_out >= 0)
);
CREATE INDEX firm_rate_books_maker_idx ON firm_rate_books (created_by_user_id);
CREATE INDEX firm_rate_books_withdrawer_idx ON firm_rate_books (withdrawn_by_user_id);

CREATE TABLE firm_rate_rows (
  id                uuid     PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id           uuid     NOT NULL,
  firm_id           uuid     NOT NULL,
  row_no            integer  NOT NULL,
  item_key          text     NOT NULL,
  name              text     NOT NULL,
  category          text     NOT NULL DEFAULT '',
  spec              text     NOT NULL DEFAULT '',
  unit              text     NOT NULL,
  stated_paise      bigint   NOT NULL,
  gst_included      boolean  NOT NULL,
  rate_paise        bigint   NOT NULL,
  tax_treatment     text     NOT NULL,
  tax_rate_percent  numeric(5,2),
  CONSTRAINT firm_rate_rows_book_fk FOREIGN KEY (book_id, firm_id)
    REFERENCES firm_rate_books (id, firm_id) ON DELETE CASCADE,
  CONSTRAINT firm_rate_rows_item_uq UNIQUE (book_id, item_key),
  CONSTRAINT firm_rate_rows_row_uq  UNIQUE (book_id, row_no),
  CONSTRAINT firm_rate_rows_words_ck CHECK (char_length(name) BETWEEN 1 AND 120
    AND char_length(category) <= 60 AND char_length(spec) <= 500),
  CONSTRAINT firm_rate_rows_unit_ck CHECK (unit IN ('nos', 'set', 'lot', 'sq_ft', 'running_ft',
                                                    'sq_m', 'running_m', 'point')),
  -- Zero is never a price: a rate that is not known is not in the version.
  CONSTRAINT firm_rate_rows_rate_ck CHECK (rate_paise BETWEEN 1 AND stated_paise
    AND stated_paise <= 10000000000 AND (gst_included OR rate_paise = stated_paise)),
  CONSTRAINT firm_rate_rows_tax_ck CHECK (tax_treatment IN ('taxable', 'exempt', 'non_taxable')
    AND (tax_treatment = 'taxable') = (tax_rate_percent IS NOT NULL)
    AND (tax_rate_percent IS NULL OR tax_rate_percent BETWEEN 0 AND 40))
);
CREATE INDEX firm_rate_rows_firm_idx ON firm_rate_rows (firm_id);

-- A version is written once. It may be withdrawn, once, and the erasure of an account takes a name off.
CREATE FUNCTION firm_rate_books_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'firm_rate_rows' THEN
    RAISE EXCEPTION 'firm_rate_rows_frozen: a rate of a kept version is never changed'
      USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.id, NEW.firm_id, NEW.version, NEW.name, NEW.city, NEW.starts_on, NEW.ends_on, NEW.file_name,
      NEW.file_sha256, NEW.left_out, NEW.created_at)
     IS DISTINCT FROM (OLD.id, OLD.firm_id, OLD.version, OLD.name, OLD.city, OLD.starts_on, OLD.ends_on,
      OLD.file_name, OLD.file_sha256, OLD.left_out, OLD.created_at)
     OR (OLD.withdrawn_at IS NOT NULL AND NEW.withdrawn_at IS DISTINCT FROM OLD.withdrawn_at) THEN
    RAISE EXCEPTION 'firm_rate_books_frozen: a kept version is only ever withdrawn'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER firm_rate_books_frozen BEFORE UPDATE ON firm_rate_books
  FOR EACH ROW EXECUTE FUNCTION firm_rate_books_frozen();
CREATE TRIGGER firm_rate_rows_frozen BEFORE UPDATE ON firm_rate_rows
  FOR EACH ROW EXECUTE FUNCTION firm_rate_books_frozen();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['firm_rate_books', 'firm_rate_rows'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY firm_open ON %I USING (firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]))', t);
    EXECUTE format('CREATE POLICY owner_task ON %I TO %I USING (current_setting(''app.owner_task'', true) = ''on'')', t, current_user);
  END LOOP;
END $$;

GRANT SELECT, INSERT ON firm_rate_books, firm_rate_rows TO tatva_app;
GRANT UPDATE (withdrawn_at, withdrawn_by_user_id) ON firm_rate_books TO tatva_app;
GRANT SELECT, UPDATE, DELETE ON firm_rate_books TO tatva_worker;
GRANT SELECT, DELETE ON firm_rate_rows TO tatva_worker;
