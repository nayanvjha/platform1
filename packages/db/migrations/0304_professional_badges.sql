-- 0304 system-granted trust badges (HZ-11, TATVA-MVP-EXPERIENCE). Additive only.
--
-- * `professional_badges`: one row per grant. Only the daily worker job writes a grant; staff may
--   only revoke or hold one (their column grants below); no one else writes. A badge is shown only
--   while the recorded facts still satisfy its rule, so a row alone shows nothing.
-- * `professional_complete_since`: since when the job has seen a profile meet the HZ-02 minimum
--   without a break. No older record of this exists, so the 30 days start when the job first runs.
-- The API connects as `tatva_api` (`tatva_app` and `tatva_admin`), so between those two the split
-- is in code, as for `professional_claims`.
--
-- Rollback (forward-only migrator): switch `mvx_trust_badges` off; a later migration drops both.

CREATE TABLE professional_badges (
  professional_id     uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  badge               text        NOT NULL,
  granted_at          timestamptz NOT NULL DEFAULT now(),
  revoked_at          timestamptz,
  revoke_reason       text,
  revoked_by_staff_id uuid        REFERENCES staff(id),
  held_until          timestamptz,
  basis               jsonb       NOT NULL,
  PRIMARY KEY (professional_id, badge, granted_at),
  CONSTRAINT professional_badges_badge_ck CHECK (badge IN
    ('verified', 'coa_checked', 'well_reviewed', 'responds_quickly', 'jobs_on_tatva', 'complete_profile')),
  CONSTRAINT professional_badges_reason_ck CHECK (revoke_reason IS NULL OR char_length(revoke_reason) BETWEEN 1 AND 500)
);
CREATE UNIQUE INDEX professional_badges_live_uq ON professional_badges (professional_id, badge)
  WHERE revoked_at IS NULL;

CREATE TABLE professional_complete_since (
  professional_id uuid        PRIMARY KEY REFERENCES professionals(id) ON DELETE CASCADE,
  since           timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON professional_badges, professional_complete_since TO tatva_app, tatva_admin;
GRANT UPDATE (revoked_at, revoke_reason, revoked_by_staff_id, held_until) ON professional_badges TO tatva_admin;
GRANT SELECT, INSERT, UPDATE, DELETE ON professional_badges, professional_complete_since TO tatva_worker;
