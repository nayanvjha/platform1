-- 0200 professional management (TATVA-DOCS/51-PROFESSIONAL-MARKETPLACE/03-BUILD-SPEC.md, section A).
-- Additive only: no existing row changes meaning.
--
-- 1. Staff may take a verified professional out of the marketplace without touching the
--    verification ("hide the listing"). Both columns are set together or not at all. The public rule
--    (`ownerPublicSql`) reads `listing_hidden_at`.
-- 2. When staff first open a waiting case, so the register tells "Pending" from "Under review"
--    without a new status. Cleared when the professional sends corrections.
-- 3. Internal staff notes on a professional. Never in a member's or public answer: `tatva_app` has no
--    grant. Notes are written once, never edited. Erasure keeps the professional row as a tombstone,
--    so the worker deletes them itself.
--
-- Rollback strategy (forward-only migrator): a later migration DROP TABLE professional_notes, then
-- DROP COLUMN on the three added columns (a hidden listing becomes public again).

ALTER TABLE professionals
  ADD COLUMN listing_hidden_at          timestamptz,
  ADD COLUMN listing_hidden_by_staff_id uuid REFERENCES staff(id),
  ADD CONSTRAINT professionals_listing_hidden_ck
    CHECK ((listing_hidden_at IS NULL) = (listing_hidden_by_staff_id IS NULL));

ALTER TABLE verification_cases ADD COLUMN review_started_at timestamptz;

CREATE TABLE professional_notes (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  staff_id        uuid        NOT NULL REFERENCES staff(id),
  body            text        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT professional_notes_body_ck CHECK (char_length(body) BETWEEN 1 AND 2000)
);
CREATE INDEX professional_notes_professional_idx
  ON professional_notes (professional_id, created_at DESC);

GRANT SELECT, INSERT ON professional_notes TO tatva_admin;
GRANT SELECT, DELETE ON professional_notes TO tatva_worker;
