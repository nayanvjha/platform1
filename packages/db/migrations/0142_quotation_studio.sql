-- 0142 quotation studio (Decorics parity run, unit DQ-2, 13 Dec 2026; TATVA-DOCS/DECORICS-QUOTATION).
-- Additive only. No existing row changes meaning; every legacy estimate reads `pricing_version` NULL
-- and keeps the 0041 single-rate GST arithmetic. Everything new is used only while
-- `features.quotation_studio` is on (seed 142, stored off).
--
-- One project, one estimate (D-DQ-R1): the quotation is an estimate version (`project_estimates`).
-- This migration adds what a professional's quotation needs and Tatva did not have:
--   1. `pro_quote_profiles`: the business identity printed on a quotation (name, address, GST state,
--      logo file, number prefix, default terms, payment instructions as text). Tatva moves no money
--      (D-PR-01); payment instructions are words the professional writes.
--   2. `pro_quote_counters`: per professional, per Indian financial year, the last quotation number.
--   3. A rate library the professional owns: project types > rooms > items (`pro_rate_*`). Composite
--      foreign keys keep every room and item inside its owner's library (tenant isolation in the
--      schema, not only the service). Rates are copied into an estimate line; a later rate change
--      never reaches a sent version (the 0041 freeze), and a draft keeps the copied value too.
--   4. Estimate version columns for the pricing engine (`@tatva/contracts` quotation-engine): supplier
--      and place-of-supply state, document discount, round-off, CGST / SGST / IGST, quote number,
--      validity, and the business details as printed (snapshot at send).
--   5. Line columns: pricing method (area, unit, lump sum), length and width for area lines, line
--      discount, tax treatment and rate per line, description, the library item it came from.
--      `amount_paise = round(quantity * rate_paise)` (0041) still holds: it is the gross amount.
--   6. Milestones may be a percentage of the payable amount.
--   7. Design-fee alternatives per version, frozen with it, and the append-only record of which
--      alternative a client indicated or accepted.
--   8. Share links for a sent version: only a SHA-256 hash of the token is stored; links expire and
--      can be revoked; a view counter. A link never accepts (D-DQ-02): acceptance stays the
--      signed-in approval (AD-S2-03).
--
-- Rollback strategy (forward-only migrator): a later migration drops the new tables, the new
-- columns and their checks, and restores the 0041 body of project_estimates_frozen().

-- ---------------------------------------------------------------------------------------------
-- 1, 2. Business identity and numbering
-- ---------------------------------------------------------------------------------------------

CREATE TABLE pro_quote_profiles (
  professional_id       uuid        PRIMARY KEY REFERENCES professionals(id) ON DELETE CASCADE,
  business_name         text        NOT NULL,
  address               text        NOT NULL DEFAULT '',
  state_code            text,
  phone                 text,
  email                 text,
  logo_file_id          uuid        REFERENCES files(id) ON DELETE SET NULL,
  number_prefix         text        NOT NULL DEFAULT 'QT',
  default_terms         text        NOT NULL DEFAULT '',
  payment_instructions  text        NOT NULL DEFAULT '',
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pro_quote_profiles_name_ck    CHECK (char_length(business_name) BETWEEN 1 AND 120),
  CONSTRAINT pro_quote_profiles_address_ck CHECK (char_length(address) <= 400),
  CONSTRAINT pro_quote_profiles_state_ck   CHECK (state_code IS NULL OR state_code ~ '^[0-9]{2}$'),
  CONSTRAINT pro_quote_profiles_phone_ck   CHECK (phone IS NULL OR char_length(phone) BETWEEN 6 AND 20),
  CONSTRAINT pro_quote_profiles_email_ck   CHECK (email IS NULL OR (char_length(email) <= 200 AND email ~ '^[^@\s]+@[^@\s]+$')),
  CONSTRAINT pro_quote_profiles_prefix_ck  CHECK (number_prefix ~ '^[A-Z0-9][A-Z0-9-]{0,9}$'),
  CONSTRAINT pro_quote_profiles_terms_ck   CHECK (char_length(default_terms) <= 4000),
  CONSTRAINT pro_quote_profiles_pay_ck     CHECK (char_length(payment_instructions) <= 1000)
);
CREATE TRIGGER pro_quote_profiles_set_updated_at BEFORE UPDATE ON pro_quote_profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE pro_quote_counters (
  professional_id  uuid    NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  financial_year   text    NOT NULL,
  last_seq         integer NOT NULL DEFAULT 0,
  PRIMARY KEY (professional_id, financial_year),
  CONSTRAINT pro_quote_counters_fy_ck  CHECK (financial_year ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT pro_quote_counters_seq_ck CHECK (last_seq BETWEEN 0 AND 999999)
);

-- ---------------------------------------------------------------------------------------------
-- 3. Rate library
-- ---------------------------------------------------------------------------------------------

CREATE TABLE pro_rate_project_types (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id  uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  name             text        NOT NULL,
  sort_order       integer     NOT NULL DEFAULT 0,
  archived_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pro_rate_project_types_owner_uq UNIQUE (id, professional_id),
  CONSTRAINT pro_rate_project_types_name_ck  CHECK (char_length(name) BETWEEN 1 AND 60),
  CONSTRAINT pro_rate_project_types_sort_ck  CHECK (sort_order BETWEEN 0 AND 10000)
);
CREATE UNIQUE INDEX pro_rate_project_types_name_uq
  ON pro_rate_project_types (professional_id, lower(name)) WHERE archived_at IS NULL;
CREATE TRIGGER pro_rate_project_types_set_updated_at BEFORE UPDATE ON pro_rate_project_types
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE pro_rate_rooms (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id  uuid        NOT NULL,
  project_type_id  uuid        NOT NULL,
  name             text        NOT NULL,
  sort_order       integer     NOT NULL DEFAULT 0,
  archived_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pro_rate_rooms_type_fkey FOREIGN KEY (project_type_id, professional_id)
    REFERENCES pro_rate_project_types (id, professional_id) ON DELETE CASCADE,
  CONSTRAINT pro_rate_rooms_owner_uq UNIQUE (id, professional_id),
  CONSTRAINT pro_rate_rooms_name_ck  CHECK (char_length(name) BETWEEN 1 AND 60),
  CONSTRAINT pro_rate_rooms_sort_ck  CHECK (sort_order BETWEEN 0 AND 10000)
);
CREATE UNIQUE INDEX pro_rate_rooms_name_uq
  ON pro_rate_rooms (project_type_id, lower(name)) WHERE archived_at IS NULL;
CREATE TRIGGER pro_rate_rooms_set_updated_at BEFORE UPDATE ON pro_rate_rooms
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE pro_rate_items (
  id                uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id   uuid         NOT NULL,
  room_id           uuid         NOT NULL,
  category          text         NOT NULL DEFAULT '',
  name              text         NOT NULL,
  description       text         NOT NULL DEFAULT '',
  pricing_method    text         NOT NULL,
  unit              text         NOT NULL,
  rate_paise        bigint       NOT NULL,
  tax_treatment     text         NOT NULL DEFAULT 'taxable',
  tax_rate_percent  numeric(4,2),
  material_spec     text         NOT NULL DEFAULT '',
  labour_spec       text         NOT NULL DEFAULT '',
  catalogue_ref     text,
  supplier_ref      text,
  rate_source       text         NOT NULL DEFAULT 'own',
  sort_order        integer      NOT NULL DEFAULT 0,
  archived_at       timestamptz,
  created_at        timestamptz  NOT NULL DEFAULT now(),
  updated_at        timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT pro_rate_items_room_fkey FOREIGN KEY (room_id, professional_id)
    REFERENCES pro_rate_rooms (id, professional_id) ON DELETE CASCADE,
  CONSTRAINT pro_rate_items_category_ck CHECK (char_length(category) <= 60),
  CONSTRAINT pro_rate_items_name_ck     CHECK (char_length(name) BETWEEN 1 AND 120),
  CONSTRAINT pro_rate_items_desc_ck     CHECK (char_length(description) <= 500),
  CONSTRAINT pro_rate_items_method_ck   CHECK (pricing_method IN ('area', 'unit', 'lump_sum')),
  CONSTRAINT pro_rate_items_unit_ck     CHECK (unit IN ('nos', 'set', 'lot', 'sq_ft', 'running_ft', 'sq_m',
                                                        'running_m', 'point')),
  CONSTRAINT pro_rate_items_area_unit_ck CHECK (pricing_method <> 'area' OR unit IN ('sq_ft', 'sq_m')),
  CONSTRAINT pro_rate_items_lump_unit_ck CHECK (pricing_method <> 'lump_sum' OR unit = 'lot'),
  CONSTRAINT pro_rate_items_rate_ck     CHECK (rate_paise BETWEEN 0 AND 10000000000),
  CONSTRAINT pro_rate_items_tax_ck      CHECK (tax_treatment IN ('taxable', 'exempt', 'non_taxable')),
  CONSTRAINT pro_rate_items_tax_rate_ck CHECK (tax_rate_percent IS NULL
                                               OR (tax_rate_percent BETWEEN 0 AND 40 AND tax_treatment = 'taxable')),
  CONSTRAINT pro_rate_items_spec_ck     CHECK (char_length(material_spec) <= 500 AND char_length(labour_spec) <= 500),
  CONSTRAINT pro_rate_items_refs_ck     CHECK ((catalogue_ref IS NULL OR char_length(catalogue_ref) BETWEEN 1 AND 120)
                                               AND (supplier_ref IS NULL OR char_length(supplier_ref) BETWEEN 1 AND 120)),
  -- 'example' is a starter-library rate the professional has not replaced (D-DQ-R6).
  CONSTRAINT pro_rate_items_source_ck   CHECK (rate_source IN ('own', 'example')),
  CONSTRAINT pro_rate_items_sort_ck     CHECK (sort_order BETWEEN 0 AND 10000)
);
CREATE INDEX pro_rate_items_room_idx ON pro_rate_items (room_id, sort_order) WHERE archived_at IS NULL;
CREATE INDEX pro_rate_items_owner_idx ON pro_rate_items (professional_id, updated_at DESC);
CREATE TRIGGER pro_rate_items_set_updated_at BEFORE UPDATE ON pro_rate_items
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------------------------
-- 4. Estimate version columns
-- ---------------------------------------------------------------------------------------------

ALTER TABLE project_estimates
  ADD COLUMN pricing_version             smallint,
  ADD COLUMN supplier_state_code         text,
  ADD COLUMN place_of_supply_state_code  text,
  ADD COLUMN document_discount           jsonb,
  ADD COLUMN discount_paise              bigint  NOT NULL DEFAULT 0,
  ADD COLUMN round_to_rupee              boolean NOT NULL DEFAULT false,
  ADD COLUMN round_off_paise             bigint  NOT NULL DEFAULT 0,
  ADD COLUMN cgst_paise                  bigint,
  ADD COLUMN sgst_paise                  bigint,
  ADD COLUMN igst_paise                  bigint,
  ADD COLUMN quote_number                text,
  ADD COLUMN valid_until                 date,
  ADD COLUMN business_snapshot           jsonb,
  ADD CONSTRAINT project_estimates_pricing_version_ck CHECK (pricing_version IS NULL OR pricing_version = 1),
  ADD CONSTRAINT project_estimates_states_ck CHECK (
    (supplier_state_code IS NULL OR supplier_state_code ~ '^[0-9]{2}$')
    AND (place_of_supply_state_code IS NULL OR place_of_supply_state_code ~ '^[0-9]{2}$')),
  ADD CONSTRAINT project_estimates_doc_discount_ck CHECK (
    document_discount IS NULL OR (jsonb_typeof(document_discount) = 'object'
                                  AND document_discount->>'kind' IN ('percent', 'fixed'))),
  ADD CONSTRAINT project_estimates_split_ck CHECK (
    discount_paise >= 0 AND round_off_paise BETWEEN -50 AND 50
    AND (cgst_paise IS NULL OR cgst_paise >= 0) AND (sgst_paise IS NULL OR sgst_paise >= 0)
    AND (igst_paise IS NULL OR igst_paise >= 0)),
  ADD CONSTRAINT project_estimates_quote_number_ck CHECK (
    quote_number IS NULL OR quote_number ~ '^[A-Z0-9][A-Z0-9-]{0,9}/[0-9]{4}-[0-9]{2}/[0-9]{4,6}$'),
  ADD CONSTRAINT project_estimates_business_ck CHECK (
    business_snapshot IS NULL OR jsonb_typeof(business_snapshot) = 'object');

-- The 0041 freeze, now also covering the new columns.
CREATE OR REPLACE FUNCTION project_estimates_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' AND EXISTS (SELECT 1 FROM projects p WHERE p.id = OLD.project_id) THEN
      RAISE EXCEPTION 'project_estimates_frozen: a sent estimate is never deleted'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'draft' AND (
       NEW.project_id IS DISTINCT FROM OLD.project_id OR NEW.version IS DISTINCT FROM OLD.version
    OR NEW.payment_terms IS DISTINCT FROM OLD.payment_terms OR NEW.change_reason IS DISTINCT FROM OLD.change_reason
    OR NEW.gst_mode IS DISTINCT FROM OLD.gst_mode OR NEW.gst_rate_percent IS DISTINCT FROM OLD.gst_rate_percent
    OR NEW.subtotal_paise IS DISTINCT FROM OLD.subtotal_paise OR NEW.gst_paise IS DISTINCT FROM OLD.gst_paise
    OR NEW.total_paise IS DISTINCT FROM OLD.total_paise
    OR (NEW.pricing_version, NEW.supplier_state_code, NEW.place_of_supply_state_code, NEW.document_discount,
        NEW.discount_paise, NEW.round_to_rupee, NEW.round_off_paise, NEW.cgst_paise, NEW.sgst_paise,
        NEW.igst_paise, NEW.quote_number, NEW.valid_until, NEW.business_snapshot)
       IS DISTINCT FROM
       (OLD.pricing_version, OLD.supplier_state_code, OLD.place_of_supply_state_code, OLD.document_discount,
        OLD.discount_paise, OLD.round_to_rupee, OLD.round_off_paise, OLD.cgst_paise, OLD.sgst_paise,
        OLD.igst_paise, OLD.quote_number, OLD.valid_until, OLD.business_snapshot)) THEN
    RAISE EXCEPTION 'project_estimates_frozen: a sent estimate is never edited'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------------------------
-- 5. Line columns (the 0041 line freeze already refuses any change to a sent version's lines)
-- ---------------------------------------------------------------------------------------------

ALTER TABLE project_estimate_lines
  ADD COLUMN pricing_method    text,
  ADD COLUMN length            numeric(12,2),
  ADD COLUMN width             numeric(12,2),
  ADD COLUMN discount          jsonb,
  ADD COLUMN discount_paise    bigint NOT NULL DEFAULT 0,
  ADD COLUMN tax_treatment     text,
  ADD COLUMN tax_rate_percent  numeric(4,2),
  ADD COLUMN description       text,
  ADD COLUMN rate_item_id      uuid,
  ADD CONSTRAINT project_estimate_lines_method_ck CHECK (
    pricing_method IS NULL OR pricing_method IN ('area', 'unit', 'lump_sum')),
  ADD CONSTRAINT project_estimate_lines_area_ck CHECK (
    pricing_method IS DISTINCT FROM 'area'
    OR (length > 0 AND width > 0 AND quantity = round(length * width, 2) AND unit IN ('sq_ft', 'sq_m'))),
  ADD CONSTRAINT project_estimate_lines_lump_ck CHECK (
    pricing_method IS DISTINCT FROM 'lump_sum' OR (quantity = 1 AND unit = 'lot')),
  ADD CONSTRAINT project_estimate_lines_dims_ck CHECK (
    (pricing_method = 'area') OR (length IS NULL AND width IS NULL)),
  ADD CONSTRAINT project_estimate_lines_discount_ck CHECK (
    discount_paise BETWEEN 0 AND amount_paise
    AND (discount IS NULL OR (jsonb_typeof(discount) = 'object' AND discount->>'kind' IN ('percent', 'fixed')))),
  ADD CONSTRAINT project_estimate_lines_tax_ck CHECK (
    (tax_treatment IS NULL OR tax_treatment IN ('taxable', 'exempt', 'non_taxable'))
    AND (tax_rate_percent IS NULL OR (tax_rate_percent BETWEEN 0 AND 40 AND tax_treatment = 'taxable'))),
  ADD CONSTRAINT project_estimate_lines_desc_ck CHECK (description IS NULL OR char_length(description) <= 500);

-- ---------------------------------------------------------------------------------------------
-- 6. Percentage milestones
-- ---------------------------------------------------------------------------------------------

ALTER TABLE project_estimate_milestones
  ADD COLUMN basis    text,
  ADD COLUMN percent  numeric(5,2),
  ADD CONSTRAINT project_estimate_milestones_basis_ck CHECK (
    (basis IS NULL AND percent IS NULL)
    OR (basis = 'fixed' AND percent IS NULL)
    OR (basis = 'percent' AND percent > 0 AND percent <= 100));

-- ---------------------------------------------------------------------------------------------
-- 7. Design-fee alternatives and the client's indicated choice
-- ---------------------------------------------------------------------------------------------

CREATE TABLE project_estimate_fee_options (
  project_id    uuid    NOT NULL,
  version       integer NOT NULL,
  seq           integer NOT NULL,
  option_key    uuid    NOT NULL DEFAULT gen_random_uuid(),
  title         text    NOT NULL,
  method        text    NOT NULL,
  basis         jsonb   NOT NULL,
  tax           jsonb   NOT NULL,
  scope         text    NOT NULL DEFAULT '',
  deliverables  text    NOT NULL DEFAULT '',
  exclusions    text    NOT NULL DEFAULT '',
  fee_paise     bigint  NOT NULL,
  tax_paise     bigint  NOT NULL DEFAULT 0,
  total_paise   bigint  NOT NULL,
  PRIMARY KEY (project_id, version, seq),
  CONSTRAINT project_estimate_fee_options_estimate_fkey FOREIGN KEY (project_id, version)
    REFERENCES project_estimates (project_id, version) ON DELETE CASCADE,
  CONSTRAINT project_estimate_fee_options_key_uq UNIQUE (project_id, version, option_key),
  CONSTRAINT project_estimate_fee_options_seq_ck    CHECK (seq BETWEEN 1 AND 5),
  CONSTRAINT project_estimate_fee_options_title_ck  CHECK (char_length(title) BETWEEN 1 AND 80),
  CONSTRAINT project_estimate_fee_options_method_ck CHECK (method IN ('per_sq_ft', 'fixed', 'percentage')
                                                           AND basis->>'method' = method),
  CONSTRAINT project_estimate_fee_options_tax_ck    CHECK (jsonb_typeof(tax) = 'object'),
  CONSTRAINT project_estimate_fee_options_text_ck   CHECK (char_length(scope) <= 2000
                                                           AND char_length(deliverables) <= 2000
                                                           AND char_length(exclusions) <= 2000),
  CONSTRAINT project_estimate_fee_options_sums_ck   CHECK (fee_paise >= 0 AND tax_paise >= 0
                                                           AND total_paise >= fee_paise)
);

CREATE FUNCTION project_estimate_children_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  st project_estimate_status;
  pid uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.project_id ELSE NEW.project_id END;
  ver integer := CASE WHEN TG_OP = 'DELETE' THEN OLD.version ELSE NEW.version END;
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.project_id, OLD.version) IS DISTINCT FROM (NEW.project_id, NEW.version) THEN
    RAISE EXCEPTION '%: a row never moves to another version', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  SELECT e.status INTO st FROM project_estimates e WHERE e.project_id = pid AND e.version = ver;
  IF FOUND AND st <> 'draft' THEN
    RAISE EXCEPTION '%: the rows of a sent estimate never change', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER project_estimate_fee_options_frozen BEFORE INSERT OR UPDATE OR DELETE ON project_estimate_fee_options
  FOR EACH ROW EXECUTE FUNCTION project_estimate_children_frozen();

-- ---------------------------------------------------------------------------------------------
-- 8. Share links
-- ---------------------------------------------------------------------------------------------

CREATE TABLE project_estimate_shares (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id          uuid        NOT NULL,
  version             integer     NOT NULL,
  token_hash          text        NOT NULL,
  created_by_user_id  uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at          timestamptz NOT NULL DEFAULT now(),
  expires_at          timestamptz NOT NULL,
  revoked_at          timestamptz,
  view_count          integer     NOT NULL DEFAULT 0,
  last_viewed_at      timestamptz,
  CONSTRAINT project_estimate_shares_estimate_fkey FOREIGN KEY (project_id, version)
    REFERENCES project_estimates (project_id, version) ON DELETE CASCADE,
  CONSTRAINT project_estimate_shares_token_uq UNIQUE (token_hash),
  CONSTRAINT project_estimate_shares_token_ck CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT project_estimate_shares_expiry_ck CHECK (expires_at > created_at
                                                      AND expires_at <= created_at + interval '90 days'),
  CONSTRAINT project_estimate_shares_views_ck CHECK (view_count >= 0)
);
CREATE INDEX project_estimate_shares_estimate_idx ON project_estimate_shares (project_id, version);

-- Which fee alternative the client indicated (through a share link) or accepted (signed in).
-- Append-only: a change of mind is a new row.
CREATE TABLE project_estimate_fee_choices (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id       uuid        NOT NULL,
  version          integer     NOT NULL,
  option_key       uuid        NOT NULL,
  by_user_id       uuid        REFERENCES users(id) ON DELETE SET NULL,
  via_share_id     uuid        REFERENCES project_estimate_shares(id) ON DELETE SET NULL,
  kind             text        NOT NULL,
  at               timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT project_estimate_fee_choices_option_fkey FOREIGN KEY (project_id, version, option_key)
    REFERENCES project_estimate_fee_options (project_id, version, option_key) ON DELETE CASCADE,
  CONSTRAINT project_estimate_fee_choices_kind_ck CHECK (kind IN ('indicated', 'accepted')),
  -- An acceptance is always a signed-in person (D-DQ-02).
  CONSTRAINT project_estimate_fee_choices_who_ck CHECK (kind <> 'accepted' OR by_user_id IS NOT NULL)
);
CREATE INDEX project_estimate_fee_choices_estimate_idx ON project_estimate_fee_choices (project_id, version, at DESC);

CREATE FUNCTION project_estimate_fee_choices_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- ON DELETE SET NULL from a user or share deletion may null the two reference columns only.
  IF TG_OP = 'UPDATE'
     AND (NEW.id, NEW.project_id, NEW.version, NEW.option_key, NEW.kind, NEW.at)
         IS NOT DISTINCT FROM (OLD.id, OLD.project_id, OLD.version, OLD.option_key, OLD.kind, OLD.at)
     AND (NEW.by_user_id IS NULL OR NEW.by_user_id IS NOT DISTINCT FROM OLD.by_user_id)
     AND (NEW.via_share_id IS NULL OR NEW.via_share_id IS NOT DISTINCT FROM OLD.via_share_id) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'project_estimate_fee_choices is append-only' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER project_estimate_fee_choices_append_only BEFORE UPDATE ON project_estimate_fee_choices
  FOR EACH ROW EXECUTE FUNCTION project_estimate_fee_choices_append_only();

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------

GRANT SELECT, INSERT, UPDATE ON pro_quote_profiles, pro_quote_counters TO tatva_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON pro_rate_project_types, pro_rate_rooms, pro_rate_items TO tatva_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON project_estimate_fee_options TO tatva_app;
GRANT SELECT, INSERT, UPDATE ON project_estimate_shares TO tatva_app;
GRANT SELECT, INSERT ON project_estimate_fee_choices TO tatva_app;
GRANT SELECT ON pro_quote_profiles, pro_quote_counters, pro_rate_project_types, pro_rate_rooms, pro_rate_items,
  project_estimate_fee_options, project_estimate_shares, project_estimate_fee_choices TO tatva_admin;
GRANT SELECT, DELETE ON pro_quote_profiles, pro_quote_counters, pro_rate_project_types, pro_rate_rooms,
  pro_rate_items, project_estimate_shares TO tatva_worker;
GRANT SELECT ON project_estimate_fee_options, project_estimate_fee_choices TO tatva_worker;
