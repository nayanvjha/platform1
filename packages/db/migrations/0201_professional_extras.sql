-- 0201 professional extras (TATVA-DOCS/51-PROFESSIONAL-MARKETPLACE/08-SIGNUP-ADDITIONS-SPEC.md).
-- Additive only: no existing row changes meaning, and everything here is optional for a professional.
--
-- 1. A logo beside the profile image. It is a file of purpose `cover`, so scanning, moderation and the
--    staff image queue already handle it.
-- 2. Qualifications the professional states about themself. Staff may mark one as checked: both check
--    columns are set together or not at all, and the API clears them when the owner edits the words.
-- 3. Typical prices the professional typed about their own work, in paise like every other amount.
-- 4. The declaration accepted with a submission: wording version and time only. Written once; kept
--    after erasure with the verification case it belongs to, like `verification_events`.
--
-- Rollback strategy (forward-only migrator): a later migration DROP TABLE professional_declarations,
-- professional_rates, professional_qualifications, then DROP COLUMN professionals.logo_file_id.

ALTER TABLE professionals
  ADD COLUMN logo_file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  -- One file is one image: replacing the logo deletes its old file, which must not be the cover.
  ADD CONSTRAINT professionals_logo_not_cover_ck
    CHECK (logo_file_id IS NULL OR cover_file_id IS NULL OR logo_file_id <> cover_file_id);

CREATE TABLE professional_qualifications (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id     uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  kind                text        NOT NULL,
  title               text        NOT NULL,
  institution         text,
  year                smallint,
  sort_order          smallint    NOT NULL DEFAULT 0,
  checked_at          timestamptz,
  checked_by_staff_id uuid        REFERENCES staff(id) ON DELETE RESTRICT,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT professional_qualifications_kind_ck
    CHECK (kind IN ('degree', 'diploma', 'certificate', 'licence', 'training')),
  CONSTRAINT professional_qualifications_title_ck CHECK (char_length(title) BETWEEN 2 AND 120),
  CONSTRAINT professional_qualifications_institution_ck
    CHECK (institution IS NULL OR char_length(institution) BETWEEN 2 AND 120),
  CONSTRAINT professional_qualifications_year_ck CHECK (year IS NULL OR year BETWEEN 1950 AND 2100),
  CONSTRAINT professional_qualifications_checked_ck
    CHECK ((checked_at IS NULL) = (checked_by_staff_id IS NULL))
);
CREATE INDEX professional_qualifications_professional_idx
  ON professional_qualifications (professional_id, sort_order);
CREATE TRIGGER professional_qualifications_set_updated_at BEFORE UPDATE ON professional_qualifications
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE professional_rates (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id  uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  basis            text        NOT NULL,
  amount_min_paise bigint      NOT NULL,
  amount_max_paise bigint,
  note             text,
  sort_order       smallint    NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT professional_rates_basis_ck CHECK (basis IN (
    'per_sqft', 'per_running_ft', 'per_day', 'per_hour', 'per_visit', 'per_point', 'per_piece',
    'per_room', 'per_project', 'design_fee_sqft')),
  CONSTRAINT professional_rates_min_ck CHECK (amount_min_paise BETWEEN 0 AND 10000000000),
  CONSTRAINT professional_rates_max_ck CHECK (amount_max_paise IS NULL
    OR (amount_max_paise >= amount_min_paise AND amount_max_paise <= 10000000000)),
  CONSTRAINT professional_rates_note_ck CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 120)
);
CREATE INDEX professional_rates_professional_idx ON professional_rates (professional_id, sort_order);

CREATE TABLE professional_declarations (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id uuid        NOT NULL REFERENCES professionals(id) ON DELETE RESTRICT,
  case_id         uuid        REFERENCES verification_cases(id) ON DELETE SET NULL,
  version         text        NOT NULL,
  accepted_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT professional_declarations_version_ck CHECK (char_length(version) BETWEEN 1 AND 40)
);
CREATE INDEX professional_declarations_professional_idx
  ON professional_declarations (professional_id, accepted_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON professional_qualifications TO tatva_app;
GRANT SELECT, UPDATE ON professional_qualifications TO tatva_admin;
GRANT SELECT, INSERT, DELETE ON professional_rates TO tatva_app;
-- DELETE: approving a change of trade removes the prices the new trades do not offer, as it does services.
GRANT SELECT, DELETE ON professional_rates TO tatva_admin;
GRANT SELECT, DELETE ON professional_qualifications, professional_rates TO tatva_worker;
GRANT SELECT, INSERT ON professional_declarations TO tatva_app;
GRANT SELECT ON professional_declarations TO tatva_admin;
