-- 0469 a firm's own rate for one item of a cost sheet (27 Dec 2026). Additive
-- only. Numbered after 0464, whose row rules it needs.
--
-- * One row is one decision: this item costs this much, for one project or (no project) for all work
--   of the firm. The newest row of an item counts. No row is ever changed: a design version reads the
--   rates as they stood when the next version was made, so its price stays what it was.
-- * No rate in a row means that the firm took its rate away again. Zero is never a price.
--
-- Rollback (forward-only migrator): a later migration DROPs the table and the function.

CREATE TABLE intelligence_item_rates (
  seq                 bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  firm_id             uuid        NOT NULL REFERENCES firms(id) ON DELETE CASCADE,
  project_id          uuid,
  rate_key            text        NOT NULL,
  rate_paise          bigint,
  created_by_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT intelligence_item_rates_project_fk FOREIGN KEY (firm_id, project_id)
    REFERENCES intelligence_projects (firm_id, id) ON DELETE CASCADE,
  CONSTRAINT intelligence_item_rates_key_ck  CHECK (char_length(rate_key) BETWEEN 3 AND 240),
  CONSTRAINT intelligence_item_rates_rate_ck CHECK (rate_paise IS NULL OR rate_paise BETWEEN 1 AND 10000000000)
);
CREATE INDEX intelligence_item_rates_item_idx ON intelligence_item_rates (firm_id, project_id, rate_key, seq DESC);
CREATE INDEX intelligence_item_rates_maker_idx ON intelligence_item_rates (created_by_user_id);

-- Only the erasure of an account may touch a row, and only to take the name off it.
CREATE FUNCTION intelligence_item_rates_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.seq, NEW.firm_id, NEW.project_id, NEW.rate_key, NEW.rate_paise, NEW.created_at)
     IS DISTINCT FROM (OLD.seq, OLD.firm_id, OLD.project_id, OLD.rate_key, OLD.rate_paise, OLD.created_at)
     OR NEW.created_by_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'intelligence_item_rates_frozen: a rate that was set is never changed'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER intelligence_item_rates_frozen BEFORE UPDATE ON intelligence_item_rates
  FOR EACH ROW EXECUTE FUNCTION intelligence_item_rates_frozen();

ALTER TABLE intelligence_item_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE intelligence_item_rates FORCE ROW LEVEL SECURITY;
CREATE POLICY firm_open ON intelligence_item_rates
  USING (firm_id = ANY ((SELECT tatva_open_firms(current_user))::uuid[]));
DO $$ BEGIN
  EXECUTE format('CREATE POLICY owner_task ON intelligence_item_rates TO %I USING (current_setting(''app.owner_task'', true) = ''on'')', current_user);
END $$;

GRANT SELECT, INSERT ON intelligence_item_rates TO tatva_app;
GRANT SELECT, UPDATE, DELETE ON intelligence_item_rates TO tatva_worker;
