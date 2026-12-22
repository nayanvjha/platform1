-- 0228 board invite links (PT-05 part 2, 19 Dec 2026). The owner makes one link per board that lets
-- anyone holding it join as a viewer for 7 days. Only the SHA-256 of the token is stored; the token
-- itself is shown once to the owner. Revoked or expired links answer like an unknown one. Kept apart
-- from board_shares so conversation shares and their reads are untouched. Additive.
--
-- Rollback (forward-only migrator): a later migration DROPs board_invite_links.

CREATE TABLE board_invite_links (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id    uuid        NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  token_hash  text        NOT NULL,
  created_by  uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  CONSTRAINT board_invite_links_token_ck  CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT board_invite_links_expiry_ck CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX board_invite_links_token_uq ON board_invite_links (token_hash);
CREATE INDEX board_invite_links_board_idx ON board_invite_links (board_id) WHERE revoked_at IS NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON board_invite_links TO tatva_app, tatva_admin, tatva_worker;
