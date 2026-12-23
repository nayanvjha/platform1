-- 0404 board comments (PT-05 "Can comment", TATVA-MVP-EXPERIENCE, 23 Dec 2026). A member who may comment
-- (commenter, editor or the owner) writes about a board or about one item on it. Additive only.
--
-- * Access is the board's own (boards.owner_user_id and an active board_members row); nothing here grants it.
-- * Removing a comment empties it: the row stays with no body, as canvas_comments. Erasing an account also
--   takes the author away (J-10). A board that goes takes its comments with it.
-- * An item that goes leaves the comment on the board (`on_item` still says what it was about).
--
-- Rollback (forward-only migrator): a later migration DROPs board_comments. Switch `mvx_board_collab` off
-- closes every route that reads it, with no data loss.

CREATE TABLE board_comments (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id        uuid        NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  item_id         uuid        REFERENCES board_items(id) ON DELETE SET NULL,
  on_item         boolean     NOT NULL DEFAULT false,
  author_user_id  uuid        REFERENCES users(id) ON DELETE SET NULL,
  body            text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,
  CONSTRAINT board_comments_body_ck CHECK (body IS NULL OR char_length(body) BETWEEN 1 AND 1000),
  CONSTRAINT board_comments_deleted_ck CHECK ((body IS NULL) = (deleted_at IS NOT NULL)),
  CONSTRAINT board_comments_item_ck CHECK (item_id IS NULL OR on_item)
);
CREATE INDEX board_comments_board_idx ON board_comments (board_id, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX board_comments_item_idx ON board_comments (item_id) WHERE item_id IS NOT NULL;
CREATE INDEX board_comments_author_idx ON board_comments (author_user_id, created_at);

GRANT SELECT, INSERT, UPDATE ON board_comments TO tatva_app;
GRANT SELECT, UPDATE, DELETE ON board_comments TO tatva_worker;
GRANT SELECT ON board_comments TO tatva_admin;
