-- 0479 invitations to a board by phone number (PT-05, 29 Dec 2026). An invitation to a number waits
-- here until the person who signs in with that number answers it, whether or not the number has an
-- account today, as firm invitations do (0287 onwards). Additive only.
--
-- * Only the keyed hash of the number is kept (the sign-in module's method), never the number.
-- * `board_members` keeps everyone who joined, professionals picked by name, and older invitations.
--
-- Rollback (forward-only migrator): a later migration DROPs board_number_invites. The earlier server
-- ignores this table: invitations still waiting here are not shown until it is back.

CREATE TABLE board_number_invites (
  id          uuid              PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id    uuid              NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  phone_hash  text              NOT NULL,
  role        board_member_role NOT NULL,
  invited_by  uuid              NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz       NOT NULL DEFAULT now(),
  CONSTRAINT board_number_invites_uq UNIQUE (board_id, phone_hash),
  CONSTRAINT board_number_invites_hash_ck CHECK (phone_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX board_number_invites_phone_idx ON board_number_invites (phone_hash);

GRANT SELECT, INSERT, UPDATE, DELETE ON board_number_invites TO tatva_app, tatva_admin, tatva_worker;
