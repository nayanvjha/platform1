-- 0402 (HZ-03, TATVA-MVP-EXPERIENCE). Additive only.
--
-- A claim whose value changes loses the staff decision made on the old value (FR-7). The API role
-- may not write the decision columns (0214, FR-2: the member side can never decide a claim), so the
-- API could not clear them either and the save was refused. The database now clears them itself:
-- the role keeps its narrow grants, and no caller can leave an old decision behind a new value.
--
-- Older api builds are unaffected: they cannot change a decided claim today.
-- Rollback strategy (forward-only migrator): a later migration drops the trigger and the function.

CREATE FUNCTION professional_claims_clear_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.decided_by_staff_id := NULL;
  NEW.decided_at := NULL;
  NEW.reason_code := NULL;
  RETURN NEW;
END $$;

CREATE TRIGGER professional_claims_clear_decision
  BEFORE UPDATE ON professional_claims
  FOR EACH ROW WHEN (NEW.value IS DISTINCT FROM OLD.value)
  EXECUTE FUNCTION professional_claims_clear_decision();
