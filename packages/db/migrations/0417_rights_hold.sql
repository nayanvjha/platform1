-- 0417 a valid rights notice holds the content through its case (PT-10 FR-6, 27 Dec 2026).
-- Additive only. Written only by a staff route that answers 404 while `features.mvx_rights_notice`
-- is off, so no row has either value until then.
--
-- * `rights_held_at`: when staff found the notice valid and the content was held. The hold stands
--   while this is set and the case is not resolved; resolving the case ends it.
-- * `rights_hold_snapshot`: what the hold changed, ids and states only (`{"files": {id: status}}` or
--   `{"project_status": status}`), so a rejected case puts exactly that back.
--
-- Rollback (forward-only migrator): both columns are nullable and unused while the switch is off. A
-- later migration may drop them once no open case has `rights_held_at`.

ALTER TABLE removal_requests
  ADD COLUMN rights_held_at       timestamptz,
  ADD COLUMN rights_hold_snapshot jsonb,
  ADD CONSTRAINT removal_rights_hold_ck      CHECK (rights_held_at IS NULL OR kind = 'rights_holder'),
  ADD CONSTRAINT removal_rights_hold_pair_ck CHECK ((rights_held_at IS NULL) = (rights_hold_snapshot IS NULL));
