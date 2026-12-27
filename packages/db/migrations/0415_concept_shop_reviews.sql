-- 0415 staff review of suggested products (AI-09 FR-10 and AC-5 with AI-11, TATVA-MVP-EXPERIENCE,
-- 27 Dec 2026). Additive only; older api and worker builds never read the table.
--
-- One row per staff member and suggested match: whether the listed product is similar in style or
-- material to the item in the concept. Ids and a yes or no only, no picture and no member name. It
-- goes with the suggestion, so with the concept, the project or the product.
--
-- Rollback (forward-only migrator): older builds ignore the table; a later migration drops it.

CREATE TABLE concept_shop_reviews (
  output_id      uuid        NOT NULL,
  product_id     uuid        NOT NULL,
  rater_staff_id uuid        NOT NULL REFERENCES staff(id),
  is_similar     boolean     NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (output_id, product_id, rater_staff_id),
  FOREIGN KEY (output_id, product_id)
    REFERENCES concept_shop_views (output_id, product_id) ON DELETE CASCADE
);
CREATE INDEX concept_shop_reviews_rater_idx ON concept_shop_reviews (rater_staff_id);

GRANT SELECT, INSERT ON concept_shop_reviews TO tatva_admin;
