-- 0203 rights the worker's own jobs need and never had, and one for staff.
--
-- The worker signs in as a member of `tatva_worker`; its tests connected as the database owner, who
-- may do everything, so each of these passed every test and failed only on a deployed environment.
-- * J-10 account deletion: 0140 and 0182 gave the worker SELECT on `enquiry_project_shares`, and
--   0060 SELECT on `catalogue_suppliers`. The job deletes from the first and clears one column of the
--   second for every member, so every account deletion would have stopped with "permission denied"
--   and rolled back whole.
-- * J-49 collections schedule: 0072 gave SELECT on `collections`. The job locks and updates them, so
--   it failed on every run and no timed collection ever opened or closed.
-- * J-23 Ideas feed order: 0035 let the worker refresh `ideas_feed_order` but not count its rows, so
--   the job would fail after its refresh once `ideas.feed_order` is enabled.
-- * Console, join two products: 0059 gave `tatva_admin` SELECT, INSERT and DELETE on
--   `catalogue_product_images`; joining moves the pictures to the product that stays.
--
-- Column grants where one or two columns are enough. Additive; no data change. Deleting a share
-- removes its items through the foreign key, which needs no right on the items table.
-- Rollback: REVOKE UPDATE (status, unpublished_at) ON collections FROM tatva_worker;
--           REVOKE DELETE ON enquiry_project_shares FROM tatva_worker;
--           REVOKE UPDATE (profile_draft_by) ON catalogue_suppliers FROM tatva_worker;
--           REVOKE SELECT ON ideas_feed_order FROM tatva_worker;
--           REVOKE UPDATE (product_id) ON catalogue_product_images FROM tatva_admin.
GRANT UPDATE (status, unpublished_at) ON collections TO tatva_worker;
GRANT DELETE ON enquiry_project_shares TO tatva_worker;
GRANT UPDATE (profile_draft_by) ON catalogue_suppliers TO tatva_worker;
GRANT SELECT ON ideas_feed_order TO tatva_worker;
GRANT UPDATE (product_id) ON catalogue_product_images TO tatva_admin;
