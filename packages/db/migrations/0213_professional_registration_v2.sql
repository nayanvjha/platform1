-- 0213 (HZ-01, TATVA-MVP-EXPERIENCE, 18 Dec 2026): professional registration v2. Additive only.
-- What a homeowner filters on later (HZ-06): budget bands, working languages, styles, pincodes, a
-- travel limit and remote consultation. Everything here is self-declared by the professional; nothing
-- is public until the profile is complete and verified (HZ-02, HZ-03). Older api and worker builds
-- never read these columns or tables, so they run unchanged on this migration.

ALTER TABLE professionals
  ADD COLUMN travel_limit_km smallint,
  ADD COLUMN remote_ok       boolean NOT NULL DEFAULT false,
  ADD COLUMN budget_bands    text[]  NOT NULL DEFAULT '{}',
  ADD COLUMN languages       text[]  NOT NULL DEFAULT '{}',
  ADD CONSTRAINT professionals_travel_limit_ck
    CHECK (travel_limit_km IS NULL OR travel_limit_km IN (5, 10, 25, 50)),
  ADD CONSTRAINT professionals_budget_bands_ck
    CHECK (budget_bands <@ ARRAY['under_5l', '5_to_15l', '15_to_40l', '40l_plus']::text[]),
  ADD CONSTRAINT professionals_languages_ck
    CHECK (languages <@ ARRAY['en', 'hi', 'mr', 'gu', 'ta', 'te', 'kn', 'ml', 'bn', 'pa']::text[]);

-- At most five rows per professional, enforced in the service (HZ-01 FR-4).
CREATE TABLE professional_styles (
  professional_id uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  style_id        uuid        NOT NULL REFERENCES styles(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (professional_id, style_id)
);

-- Service coverage by six-digit Indian pincode (first digit 1 to 9). Not a home address. At most 30
-- areas (localities plus pincodes) per professional, enforced in the service (HZ-01 FR-2).
CREATE TABLE professional_pincodes (
  professional_id uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  pincode         char(6)     NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (professional_id, pincode),
  CONSTRAINT professional_pincodes_pincode_ck CHECK (pincode ~ '^[1-9][0-9]{5}$')
);
CREATE INDEX professional_pincodes_pincode_idx ON professional_pincodes (pincode);

GRANT SELECT, INSERT, DELETE ON professional_styles, professional_pincodes TO tatva_app;
GRANT SELECT ON professional_styles, professional_pincodes TO tatva_admin;
GRANT SELECT, DELETE ON professional_styles, professional_pincodes TO tatva_worker;
