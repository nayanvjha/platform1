-- 0407 publish a Tatva AI concept (PT-08 FR-1 and FR-5, TATVA-MVP-EXPERIENCE, 27 Dec 2026).
-- A member may publish one of their own Tatva AI pictures (`item_id` is the redesign version). It is
-- shown only on its own page and in the "Made with Tatva AI" collection, never in the Ideas feed or on
-- a professional's work. Widens one check; no row changes.
--
-- Rollback (forward-only migrator): withdraw the `ai_concept` rows, then a later migration narrows the
-- check again. Older api builds never read these rows: they join `boards` on `item_id`.

ALTER TABLE publications DROP CONSTRAINT publications_kind_ck;
ALTER TABLE publications ADD CONSTRAINT publications_kind_ck
  CHECK (item_kind IN ('board', 'ai_concept'));

CREATE INDEX publications_concepts_idx ON publications (published_at DESC, id DESC)
  WHERE item_kind = 'ai_concept' AND status = 'published';

-- PT-10 FR-1: a published page (board or Tatva AI concept) can be reported, held and given back. The
-- hold uses the status and events 0260 already has. The values are not used in this migration.
ALTER TYPE report_target     ADD VALUE IF NOT EXISTS 'publication';
ALTER TYPE moderation_target ADD VALUE IF NOT EXISTS 'publication';
