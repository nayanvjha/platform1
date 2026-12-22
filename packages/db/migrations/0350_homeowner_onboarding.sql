-- 0350 homeowner onboarding (UX-05, TATVA-MVP-EXPERIENCE, 22 Dec 2026). Additive and nullable;
-- older api and worker builds never read these columns. Nothing reads or writes them while
-- `features.mvx_onboarding_intent` is off.
--
-- On `homeowner_profiles`, as 0019: the row is per account, already personal data, the existing
-- table grants cover the new columns, and the account-deletion job (J-10) already deletes the row.
-- The answers themselves (room, city, pincode, budget band) are in `home_projects.request_brief`
-- (0271), which goes with the project.
--
-- `primary_intent` is checked by the API, not by a constraint, so a later intent needs no migration.
--
-- Rollback (forward-only migrator): switch `mvx_onboarding_intent` off; a later migration may drop
-- the two columns.

ALTER TABLE homeowner_profiles
  ADD COLUMN primary_intent          text,
  ADD COLUMN onboarding_completed_at timestamptz,
  ADD CONSTRAINT homeowner_profiles_intent_ck CHECK (
    primary_intent IS NULL OR char_length(primary_intent) BETWEEN 1 AND 40);
