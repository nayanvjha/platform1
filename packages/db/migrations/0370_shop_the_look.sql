-- 0370 shop the look (AI-09, TATVA-MVP-EXPERIENCE, 23 Dec 2026). Additive only. Nothing reads or
-- writes these tables while `features.mvx_ai_shop_look` is off.
--
-- * `concept_shop_views`: which similar listed products a member was shown for one of their own
--   Tatva AI concepts (ids and reasons only, no words and no picture). One row per concept and
--   product. For the owner's "what was suggested" record and the relevance review. Goes with the
--   concept, the project or the product.
-- * `supplier_enquiry_pictures`: the one picture a member chose to send with a question to a maker,
--   after ticking "Share this picture". Readable by that maker until `expires_at` (7 days). Goes with
--   the enquiry, the concept or the file.
-- * `shop_preferences`: "Tell me when makers list more". Stored only; nothing is sent today.
--
-- Rollback (forward-only migrator): switch `mvx_ai_shop_look` off; a later migration drops the tables.

CREATE TABLE concept_shop_views (
  output_id      uuid        NOT NULL REFERENCES ai_run_outputs(id) ON DELETE CASCADE,
  product_id     uuid        NOT NULL REFERENCES catalogue_products(id) ON DELETE CASCADE,
  project_id     uuid        NOT NULL REFERENCES design_projects(id) ON DELETE CASCADE,
  category       text        NOT NULL,
  reasons        text[]      NOT NULL,
  first_shown_at timestamptz NOT NULL DEFAULT now(),
  last_shown_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (output_id, product_id),
  CONSTRAINT concept_shop_views_category_ck CHECK (char_length(category) BETWEEN 1 AND 60),
  CONSTRAINT concept_shop_views_reasons_ck  CHECK (reasons <@ ARRAY['style', 'material'] AND cardinality(reasons) >= 1)
);
CREATE INDEX concept_shop_views_project_idx ON concept_shop_views (project_id);
CREATE INDEX concept_shop_views_product_idx ON concept_shop_views (product_id);

CREATE TABLE supplier_enquiry_pictures (
  enquiry_id      uuid        PRIMARY KEY REFERENCES catalogue_supplier_enquiries(id) ON DELETE CASCADE,
  output_id       uuid        NOT NULL REFERENCES ai_run_outputs(id) ON DELETE CASCADE,
  file_id         uuid        NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  shared_by       uuid        NOT NULL REFERENCES users(id),
  consent_version text        NOT NULL,
  shared_at       timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  CONSTRAINT supplier_enquiry_pictures_consent_ck CHECK (consent_version ~ '^[a-z0-9.-]{1,40}$'),
  CONSTRAINT supplier_enquiry_pictures_expiry_ck  CHECK (expires_at > shared_at)
);
CREATE INDEX supplier_enquiry_pictures_output_idx ON supplier_enquiry_pictures (output_id);
CREATE INDEX supplier_enquiry_pictures_file_idx ON supplier_enquiry_pictures (file_id);
CREATE INDEX supplier_enquiry_pictures_shared_by_idx ON supplier_enquiry_pictures (shared_by);

CREATE TABLE shop_preferences (
  user_id            uuid        PRIMARY KEY REFERENCES users(id),
  notify_when_listed boolean     NOT NULL DEFAULT false,
  updated_at         timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON concept_shop_views, supplier_enquiry_pictures, shop_preferences TO tatva_app;
GRANT SELECT, DELETE ON concept_shop_views, supplier_enquiry_pictures, shop_preferences TO tatva_worker;
GRANT SELECT ON concept_shop_views, supplier_enquiry_pictures, shop_preferences TO tatva_admin;
