-- 0282 project shortlist: let the worker erase a member's shortlist rows (HZ-08, 20 Dec 2026).
-- Additive only. 0270 gave the table to the app and staff only; the account-deletion job (J-10)
-- runs as tatva_worker and must remove the rows an erased member added to other people's projects
-- (added_by_user_id is NOT NULL and points at users). The worker can read and delete the table; it
-- never writes shortlist rows, and no route shows this table to a professional.
--
-- Rollback (forward-only migrator): a later migration revokes the grant.

GRANT SELECT, DELETE ON project_shortlist TO tatva_worker;
