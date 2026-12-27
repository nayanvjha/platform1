-- 0408 board like reasons (PT-04 FR-2, TATVA-MVP-EXPERIENCE, 27 Dec 2026).
-- "What do you like?" gains lighting, storage and the whole look beside the five of 0141. Widens one
-- check; no row changes, and the five earlier reasons stay valid where they were chosen.
--
-- Older builds read the reasons as a closed list, so the API sends the three new ones only to a
-- client that says it knows them (`x-tatva-client-features: like_aspects`).
--
-- Rollback (forward-only migrator): a later migration takes the three words out of `liked_aspects`
-- and narrows the check again. An older API build reads and writes the first five as before, but
-- would answer the new words as they are, so clear them first.

ALTER TABLE board_items DROP CONSTRAINT board_items_liked_aspects_ck;
ALTER TABLE board_items ADD CONSTRAINT board_items_liked_aspects_ck CHECK (
  liked_aspects <@ ARRAY['colour', 'layout', 'material', 'furniture', 'mood',
                         'lighting', 'storage', 'whole_look']::text[]
  AND cardinality(liked_aspects) <= 8);
