-- 0302 leads pipeline, part 2 (HZ-10, TATVA-MVP-EXPERIENCE, 22 Dec 2026). Additive only.
--
-- `professional_metrics`: the response figures the nightly job last worked out for a professional,
-- with their sample sizes (the windows are fixed: 90 days for the median and jobs won, 30 days for
-- requests and the reply rate). Counts and medians only, no personal text.
-- The worker grants: account erasure removes notes, hand moves and figures, and the reply nudge
-- skips a lead the professional marked Won or Lost.
--
-- Rollback (forward-only migrator): switch `mvx_pro_pipeline` off; a later migration drops the table.

CREATE TABLE professional_metrics (
  professional_id       uuid        PRIMARY KEY REFERENCES professionals(id) ON DELETE CASCADE,
  computed_at           timestamptz NOT NULL DEFAULT now(),
  reply_sample          integer     NOT NULL,
  median_first_reply_s  integer,
  rate_sample           integer     NOT NULL,
  reply_rate_percent    smallint,
  requests_received_30d integer     NOT NULL,
  jobs_won_90d          integer     NOT NULL
);

GRANT SELECT ON professional_metrics TO tatva_admin;
GRANT SELECT, INSERT, UPDATE, DELETE ON professional_metrics TO tatva_worker;
GRANT SELECT, DELETE ON lead_pipeline, lead_stage_events, lead_notes TO tatva_worker;
