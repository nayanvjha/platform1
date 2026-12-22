-- 0332 saved directory searches: let the worker erase a member's rows (HZ-06, 22 Dec 2026).
-- Additive only. 0331 gave the table to the app and staff; the account-deletion job (J-10) runs as
-- tatva_worker, keeps the anonymised user row, and so has to delete these rows itself.
--
-- Rollback (forward-only migrator): a later migration revokes the grant.

GRANT SELECT, DELETE ON saved_directory_searches TO tatva_worker;
