-- 0182 enquiry project share grants. 0140 created both tables without granting them to anyone, so
-- "share a project with your enquiry" answered 500 wherever the API connects as its own role (the
-- tests connect as the owner, so they passed). The API writes a share once and reads it; it never
-- changes one (revoking is the board or plan share row's own `revoked_at`). The worker and the
-- console read. Deleting follows the conversation, project or person (ON DELETE CASCADE). Additive.
-- Rollback: REVOKE ALL ON enquiry_project_shares, enquiry_project_share_items
--           FROM tatva_app, tatva_worker, tatva_admin.
GRANT SELECT, INSERT ON enquiry_project_shares, enquiry_project_share_items TO tatva_app;
GRANT SELECT ON enquiry_project_shares, enquiry_project_share_items TO tatva_worker, tatva_admin;
