-- 0410 editing a published board (PT-08 FR-8, TATVA-MVP-EXPERIENCE, 27 Dec 2026).
-- The owner may change what a published board shows and its link stays the same. Every publish and every
-- edit writes one proof row: exactly what was shown, under which statement, by whom and when. An older
-- proof is never changed by a newer one. `publications` and `publication_items` keep the page as it is now.
--
-- * `revision` 1 is the first publish. Pages published before this migration get theirs here, from the
--   content they were published with.
-- * A proof is never deleted and its hash, statement, person and date never change (a trigger). Only
--   account erasure empties the words (title, name and items), as it does for the page itself.
--
-- Rollback (forward-only migrator): a later migration drops `publication_proofs` and its function, deletes
-- the 'edited' events and narrows the check again. Older api builds never read this table; a page they
-- publish has no proof row until its first edit, which writes the missing one first.

CREATE TABLE publication_proofs (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  publication_id    uuid        NOT NULL REFERENCES publications(id) ON DELETE RESTRICT,
  revision          integer     NOT NULL,
  title             text        NOT NULL,
  display_name      text        NOT NULL,
  statement_version text        NOT NULL,
  content_sha256    text        NOT NULL,
  items             jsonb       NOT NULL,
  actor_user_id     uuid        REFERENCES users(id) ON DELETE RESTRICT,
  at                timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT publication_proofs_revision_ck CHECK (revision >= 1),
  CONSTRAINT publication_proofs_title_ck    CHECK (char_length(title) BETWEEN 1 AND 80),
  CONSTRAINT publication_proofs_name_ck     CHECK (char_length(display_name) BETWEEN 1 AND 40),
  CONSTRAINT publication_proofs_hash_ck     CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT publication_proofs_items_ck    CHECK (jsonb_typeof(items) = 'array'),
  CONSTRAINT publication_proofs_revision_uq UNIQUE (publication_id, revision)
);

CREATE FUNCTION publication_proofs_keep() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     OR (NEW.id, NEW.publication_id, NEW.revision, NEW.statement_version, NEW.content_sha256, NEW.at)
        IS DISTINCT FROM
        (OLD.id, OLD.publication_id, OLD.revision, OLD.statement_version, OLD.content_sha256, OLD.at)
     OR NEW.actor_user_id IS DISTINCT FROM OLD.actor_user_id
     OR (NEW.items <> OLD.items AND NEW.items <> '[]'::jsonb) THEN
    RAISE EXCEPTION 'publication_proofs keeps every proof';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER publication_proofs_no_change
  BEFORE UPDATE OR DELETE ON publication_proofs
  FOR EACH ROW EXECUTE FUNCTION publication_proofs_keep();

INSERT INTO publication_proofs (publication_id, revision, title, display_name, statement_version,
                                content_sha256, items, actor_user_id, at)
SELECT p.id, 1, p.title, p.display_name, p.statement_version, p.content_sha256,
       coalesce((SELECT jsonb_agg(jsonb_build_object('ref', i.item_ref, 'content', i.content)
                                  ORDER BY i.sort_order)
                   FROM publication_items i WHERE i.publication_id = p.id), '[]'::jsonb),
       p.owner_user_id, p.published_at
  FROM publications p;

ALTER TABLE publication_events DROP CONSTRAINT publication_events_kind_ck;
ALTER TABLE publication_events ADD CONSTRAINT publication_events_kind_ck
  CHECK (kind IN ('published', 'withdrawn', 'held', 'released', 'edited'));

GRANT SELECT, INSERT ON publication_proofs TO tatva_app;
GRANT SELECT ON publication_proofs TO tatva_admin;
GRANT SELECT, UPDATE ON publication_proofs TO tatva_worker;
