-- 0214 (HZ-03, TATVA-MVP-EXPERIENCE, 18 Dec 2026): verification v2, one row per claim a professional
-- makes (COA registration, GSTIN, a qualification, years of experience, an award) with its evidence
-- state. Additive only; older api and worker builds never read this table.
--
-- A claim is `verified` only by a staff decision (FR-2). What the database guarantees: the worker
-- (jobs, document readers, imports) may only read this table, and a verified row must name the
-- staff member and the time. The API connects as `tatva_api` (both `tatva_app` and `tatva_admin`),
-- so inside the API the split is in code: the member route writes only `self_declared` or
-- `submitted` (and clears a stale decision when a value changes), and only the staff decision
-- route sets the decision columns.

CREATE TABLE professional_claims (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id     uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  kind                text        NOT NULL,
  value               text        NOT NULL,
  state               text        NOT NULL DEFAULT 'self_declared',
  evidence_file_id    uuid        REFERENCES files(id),
  decided_by_staff_id uuid        REFERENCES staff(id),
  decided_at          timestamptz,
  reason_code         text,
  note                text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT professional_claims_kind_ck
    CHECK (kind IN ('coa', 'gstin', 'qualification', 'experience_years', 'award')),
  CONSTRAINT professional_claims_state_ck
    CHECK (state IN ('self_declared', 'submitted', 'verified', 'rejected')),
  CONSTRAINT professional_claims_value_ck CHECK (length(value) BETWEEN 1 AND 200),
  CONSTRAINT professional_claims_verified_by_staff_ck
    CHECK (state <> 'verified' OR (decided_by_staff_id IS NOT NULL AND decided_at IS NOT NULL)),
  CONSTRAINT professional_claims_rejected_reason_ck
    CHECK (state <> 'rejected' OR reason_code IS NOT NULL),
  CONSTRAINT professional_claims_unique UNIQUE (professional_id, kind, value)
);
CREATE INDEX professional_claims_professional_idx ON professional_claims (professional_id);

-- Member routes: read, declare or submit (no grant on the decision columns for the app group).
GRANT SELECT, DELETE ON professional_claims TO tatva_app;
GRANT INSERT (professional_id, kind, value, state, evidence_file_id) ON professional_claims TO tatva_app;
GRANT UPDATE (value, state, evidence_file_id, updated_at) ON professional_claims TO tatva_app;
-- Staff decide.
GRANT SELECT, UPDATE ON professional_claims TO tatva_admin;
GRANT SELECT ON professional_claims TO tatva_worker;

-- Backfill: what staff already checked becomes a verified claim with the stored staff member.
INSERT INTO professional_claims (professional_id, kind, value, state, decided_by_staff_id, decided_at)
SELECT p.id, 'coa', p.coa_registration_no, 'verified', p.coa_checked_by_staff_id, p.coa_checked_at
  FROM professionals p
 WHERE p.coa_registration_no IS NOT NULL AND length(p.coa_registration_no) BETWEEN 1 AND 200
   AND p.coa_checked_at IS NOT NULL AND p.coa_checked_by_staff_id IS NOT NULL
ON CONFLICT (professional_id, kind, value) DO NOTHING;

INSERT INTO professional_claims (professional_id, kind, value, state, decided_by_staff_id, decided_at)
SELECT q.professional_id, 'qualification', left(q.title, 200), 'verified', q.checked_by_staff_id, q.checked_at
  FROM professional_qualifications q
 WHERE q.checked_at IS NOT NULL AND q.checked_by_staff_id IS NOT NULL AND length(q.title) >= 1
ON CONFLICT (professional_id, kind, value) DO NOTHING;
