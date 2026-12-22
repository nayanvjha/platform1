-- 0260 publications (PT-08, TATVA-MVP-EXPERIENCE, 19 Dec 2026). A member publishes a board by ticking
-- the items to show and confirming a rights statement. The published page is a frozen snapshot of
-- the ticked items (`publication_items.content`), so a later edit to the board never changes what
-- was published without a new proof. Withdrawing hides the page and keeps every row. Additive only.
--
-- * `item_kind` is text with a check so a later kind (Tatva AI concept) is a new check, not a new
--   enum value that cannot be used in the migration that adds it.
-- * `content_sha256` is the hash of the frozen content, the title, the display name and the
--   statement version: the proof of exactly what was published under which words.
-- * `publication_events` is append-only (a trigger refuses update and delete).
-- * At most one live (not withdrawn) publication per board.
--
-- Rollback (forward-only migrator): a later migration DROPs the three tables. Switches
-- `mvx_publish_v2` and `mvx_member_publish` off hide every public page with no data loss.

CREATE TABLE publications (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  item_kind         text        NOT NULL,
  item_id           uuid        NOT NULL,
  owner_user_id     uuid        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title             text        NOT NULL,
  display_name      text        NOT NULL,
  statement_version text        NOT NULL,
  content_sha256    text        NOT NULL,
  status            text        NOT NULL DEFAULT 'published',
  published_at      timestamptz NOT NULL DEFAULT now(),
  withdrawn_at      timestamptz,
  CONSTRAINT publications_kind_ck      CHECK (item_kind IN ('board')),
  CONSTRAINT publications_status_ck    CHECK (status IN ('published', 'held', 'withdrawn')),
  CONSTRAINT publications_title_ck     CHECK (char_length(title) BETWEEN 1 AND 80),
  CONSTRAINT publications_name_ck      CHECK (char_length(display_name) BETWEEN 1 AND 40),
  CONSTRAINT publications_hash_ck      CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT publications_withdrawn_ck CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL))
);
CREATE UNIQUE INDEX publications_one_live_uq ON publications (item_kind, item_id) WHERE status <> 'withdrawn';
CREATE INDEX publications_owner_idx ON publications (owner_user_id, published_at DESC);

CREATE TABLE publication_items (
  publication_id uuid        NOT NULL REFERENCES publications(id) ON DELETE CASCADE,
  item_ref       uuid        NOT NULL,
  sort_order     integer     NOT NULL,
  content        jsonb       NOT NULL,
  ticked_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (publication_id, item_ref),
  CONSTRAINT publication_items_content_ck CHECK (jsonb_typeof(content) = 'object')
);

CREATE TABLE publication_events (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  publication_id uuid        NOT NULL REFERENCES publications(id) ON DELETE RESTRICT,
  kind           text        NOT NULL,
  actor_user_id  uuid        REFERENCES users(id) ON DELETE RESTRICT,
  at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT publication_events_kind_ck CHECK (kind IN ('published', 'withdrawn', 'held', 'released'))
);
CREATE INDEX publication_events_pub_idx ON publication_events (publication_id, at);

CREATE FUNCTION publication_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'publication_events is append-only';
END $$;
CREATE TRIGGER publication_events_no_change
  BEFORE UPDATE OR DELETE ON publication_events
  FOR EACH ROW EXECUTE FUNCTION publication_events_append_only();

GRANT SELECT, INSERT, UPDATE, DELETE ON publications, publication_items TO tatva_app, tatva_admin, tatva_worker;
GRANT SELECT, INSERT, UPDATE, DELETE ON publication_events TO tatva_app, tatva_admin, tatva_worker;
