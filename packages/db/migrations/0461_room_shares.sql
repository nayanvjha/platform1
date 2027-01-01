-- 0461 A designed room sent to a professional (27 Dec 2026).
--
-- One row for one yes: the content the homeowner read before sending, as it was then, with its
-- fingerprint. It belongs to a conversation, so its two sides are the conversation's own.
--
-- * Taking it back empties `content` and never brings it back; the row stays, so that both sides can
--   see that a room was shared and when it was taken back.
-- * The content of a share is never changed to another content.
-- * It goes with the conversation, and with the account of the homeowner (the deletion job).
--
-- Rollback (forward-only migrator): a later migration drops the table and the function.

CREATE TABLE room_shares (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid        NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  owner_user_id   uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- No foreign key: a room deleted from the project does not silently end or change a share.
  room_id         uuid        NOT NULL,
  version         integer     NOT NULL,
  with_price      boolean     NOT NULL,
  with_budget     boolean     NOT NULL,
  content         jsonb,
  fingerprint     text        NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  withdrawn_at    timestamptz,
  CONSTRAINT room_shares_version_ck     CHECK (version BETWEEN 1 AND 500),
  CONSTRAINT room_shares_fingerprint_ck CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  CONSTRAINT room_shares_content_ck     CHECK (content IS NULL OR (jsonb_typeof(content) = 'object' AND pg_column_size(content) <= 1000000)),
  CONSTRAINT room_shares_withdrawn_ck   CHECK ((content IS NULL) = (withdrawn_at IS NOT NULL))
);
CREATE INDEX room_shares_conversation_idx ON room_shares (conversation_id, created_at);
CREATE INDEX room_shares_owner_idx ON room_shares (owner_user_id, room_id, created_at);

CREATE FUNCTION room_shares_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.withdrawn_at IS NOT NULL OR NEW.withdrawn_at IS NULL
     OR (NEW.id, NEW.conversation_id, NEW.owner_user_id, NEW.room_id, NEW.version, NEW.with_price,
         NEW.with_budget, NEW.fingerprint, NEW.created_at)
        IS DISTINCT FROM
        (OLD.id, OLD.conversation_id, OLD.owner_user_id, OLD.room_id, OLD.version, OLD.with_price,
         OLD.with_budget, OLD.fingerprint, OLD.created_at)
  THEN
    RAISE EXCEPTION 'room_shares_frozen: a shared room can only be taken back'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER room_shares_frozen BEFORE UPDATE ON room_shares
  FOR EACH ROW EXECUTE FUNCTION room_shares_frozen();

GRANT SELECT, INSERT, UPDATE ON room_shares TO tatva_app;
GRANT SELECT, DELETE ON room_shares TO tatva_worker;
