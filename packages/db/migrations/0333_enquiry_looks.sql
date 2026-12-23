-- 0333 enquiry looks (INT-03 FR-6, 22 Dec 2026): the one public photo and the styles a homeowner
-- chose to send with an enquiry. Additive only. The row follows its conversation; a photo that is
-- later removed leaves the styles behind.
--
-- Rollback (forward-only migrator): switch `mvx_look_search` off; a later migration drops the table.

CREATE TABLE conversation_looks (
  conversation_id    uuid        PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE,
  portfolio_image_id uuid        REFERENCES portfolio_images(id) ON DELETE SET NULL,
  style_ids          uuid[]      NOT NULL DEFAULT '{}',
  source             text        NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversation_looks_source_ck CHECK (source IN ('board', 'idea', 'concept')),
  CONSTRAINT conversation_looks_styles_ck CHECK (cardinality(style_ids) <= 5)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON conversation_looks TO tatva_app;
GRANT SELECT, DELETE ON conversation_looks TO tatva_worker;
GRANT SELECT ON conversation_looks TO tatva_admin;
