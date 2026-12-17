-- 0202 the pictures a professional chose that staff have not looked at yet
-- (TATVA-DOCS/51-PROFESSIONAL-MARKETPLACE, finding F4). Additive only.
--
-- A profile photo or logo is used once it is approved. Where a person approves pictures that takes
-- hours, so the server has to remember which file was meant for which place: the app that chose it is
-- closed by then. The approval moves the file into `cover_file_id` or `logo_file_id` and clears these.
--
-- Rollback strategy (forward-only migrator): a later migration DROP COLUMN both.

ALTER TABLE professionals
  ADD COLUMN waiting_cover_file_id uuid REFERENCES files(id) ON DELETE SET NULL,
  ADD COLUMN waiting_logo_file_id  uuid REFERENCES files(id) ON DELETE SET NULL,
  ADD CONSTRAINT professionals_waiting_images_differ_ck
    CHECK (waiting_cover_file_id IS NULL OR waiting_logo_file_id IS NULL
           OR waiting_cover_file_id <> waiting_logo_file_id);

CREATE INDEX professionals_waiting_cover_idx ON professionals (waiting_cover_file_id)
  WHERE waiting_cover_file_id IS NOT NULL;
CREATE INDEX professionals_waiting_logo_idx ON professionals (waiting_logo_file_id)
  WHERE waiting_logo_file_id IS NOT NULL;
