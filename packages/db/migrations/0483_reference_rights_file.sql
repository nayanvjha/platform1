-- 0483 Which file's rights a reference depends on (2 Jan 2027). One new column, filled for old rows.
--
-- A reference is the member's own private copy. When the picture it was copied from was not the
-- member's own (an idea, a picture on a moodboard, a Design Library picture), `rights_file_id` keeps
-- that file, so a run can ask its rights record again: rights can be withdrawn after the picture was
-- added. Empty means the member's own upload, which needs no record. An id only, without a foreign
-- key: a file that is gone counts as withdrawn.
--
-- Rollback (forward-only migrator): nothing to do. An older server never reads the column.

ALTER TABLE workspace_references ADD COLUMN rights_file_id uuid;

UPDATE workspace_references w SET rights_file_id = f.id
  FROM canvas_elements e JOIN files f ON f.id = e.file_id
 WHERE w.source ->> 'kind' = 'moodboard_item' AND e.id::text = w.source ->> 'id'
   AND f.owner_user_id IS DISTINCT FROM w.user_id;

UPDATE workspace_references w SET rights_file_id = f.id
  FROM portfolio_images i JOIN files f ON f.id = i.file_id
 WHERE w.source ->> 'kind' = 'idea' AND i.id::text = w.source ->> 'id'
   AND f.owner_user_id IS DISTINCT FROM w.user_id;

UPDATE workspace_references w SET rights_file_id = d.file_id
  FROM collection_items ci
  LEFT JOIN library_assets la ON la.id = ci.library_asset_id
  JOIN studio_designs d ON d.id = coalesce(ci.studio_design_id, la.studio_design_id)
 WHERE ci.id = w.collection_item_id;
