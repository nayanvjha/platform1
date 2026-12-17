-- 0191 board sections (SMC-01, TATVA-DOCS/50 IMPLEMENTATION-PROMPTS/SMC-01-BUILD-NOTES.md).
-- Additive only: one new table and one nullable column on `board_items`. No existing row changes;
-- every item reads as "Unsorted" (section_id IS NULL), which is today's board.
--
-- * `board_sections`: the named parts of one board, in the owner's order. A name is used once per
--   board, whatever its capitals. `room_type` is set when the section came from a room.
-- * `board_items.section_id`: the pair (section_id, board_id) is the key, so an item can never sit in
--   a section of another board. Deleting a section leaves its items on the board, unsorted: only
--   `section_id` is cleared, never `board_id`.
-- * The order inside a section is the board's own `sort_order`, kept dense over the whole board, so a
--   phone that knows nothing of sections still shows one steady order.
--
-- Rollback strategy (forward-only migrator): a later migration
--   ALTER TABLE board_items DROP CONSTRAINT board_items_section_fkey, DROP COLUMN section_id;
--   DROP TABLE board_sections;

CREATE TABLE board_sections (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id    uuid        NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  name        text        NOT NULL,
  sort_order  integer     NOT NULL DEFAULT 0,
  room_type   room_type,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT board_sections_name_ck CHECK (char_length(name) BETWEEN 1 AND 60),
  CONSTRAINT board_sections_sort_ck CHECK (sort_order >= 0),
  CONSTRAINT board_sections_pair_uq UNIQUE (id, board_id)
);
CREATE UNIQUE INDEX board_sections_name_uq ON board_sections (board_id, lower(name));
CREATE TRIGGER board_sections_set_updated_at BEFORE UPDATE ON board_sections
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
GRANT SELECT, INSERT, UPDATE, DELETE ON board_sections TO tatva_app, tatva_admin, tatva_worker;

ALTER TABLE board_items
  ADD COLUMN section_id uuid,
  ADD CONSTRAINT board_items_section_fkey FOREIGN KEY (section_id, board_id)
    REFERENCES board_sections (id, board_id) ON DELETE SET NULL (section_id);
CREATE INDEX board_items_section_idx ON board_items (section_id, board_id) WHERE section_id IS NOT NULL;
