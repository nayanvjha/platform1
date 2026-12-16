-- 0210 canvas templates (SMC-02, TATVA-DOCS/50 IMPLEMENTATION-PROMPTS/SMC-02). Additive only: no
-- existing row changes and no member's canvas reads differently.
--
-- * `canvas_documents.kind` may be 'template'. Such a document belongs to the library holder (0031: a
--   suspended account nobody can sign in to) and to no project, so no member route can reach it.
-- * `canvas_templates`: what staff say about a template, and whether members may see it.
--
-- Rollback strategy (forward-only migrator): a later migration
--   DROP TABLE canvas_templates;
--   DELETE FROM canvas_documents WHERE kind = 'template';
--   ALTER TABLE canvas_documents DROP CONSTRAINT canvas_documents_template_ck,
--     DROP CONSTRAINT canvas_documents_kind_ck,
--     ADD CONSTRAINT canvas_documents_kind_ck CHECK (kind IN ('infinite', 'board_a4'));

ALTER TABLE canvas_documents
  DROP CONSTRAINT canvas_documents_kind_ck,
  ADD CONSTRAINT canvas_documents_kind_ck CHECK (kind IN ('infinite', 'board_a4', 'template')),
  ADD CONSTRAINT canvas_documents_template_ck CHECK (
    kind <> 'template'
    OR (project_id IS NULL AND owner_user_id = '7a7e11b0-0000-4000-8000-000000000001'));

CREATE TABLE canvas_templates (
  document_id        uuid        PRIMARY KEY REFERENCES canvas_documents(id) ON DELETE CASCADE,
  status             text        NOT NULL DEFAULT 'draft',
  category           text        NOT NULL,
  style_slugs        text[]      NOT NULL DEFAULT '{}',
  room_types         room_type[] NOT NULL DEFAULT '{}',
  created_by_staff   uuid        REFERENCES staff(id) ON DELETE SET NULL,
  published_by_staff uuid        REFERENCES staff(id) ON DELETE SET NULL,
  published_at       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT canvas_templates_status_ck    CHECK (status IN ('draft', 'published')),
  CONSTRAINT canvas_templates_published_ck CHECK ((status = 'published') = (published_at IS NOT NULL)),
  CONSTRAINT canvas_templates_category_ck  CHECK (category IN (
    'living', 'bedroom', 'kitchen', 'bathroom', 'dining', 'home_office', 'commercial', 'furniture',
    'lighting', 'material_palette', 'architecture', 'client_presentation', 'full_home')),
  CONSTRAINT canvas_templates_styles_ck    CHECK (cardinality(style_slugs) <= 9)
);
CREATE INDEX canvas_templates_published_idx ON canvas_templates (category) WHERE status = 'published';
CREATE TRIGGER canvas_templates_set_updated_at BEFORE UPDATE ON canvas_templates
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
GRANT SELECT, INSERT, UPDATE, DELETE ON canvas_templates TO tatva_app, tatva_admin, tatva_worker;
