-- 0365 (MB-09): whether a share link shows the owner's own photos. Links made before this keep what
-- they showed (default true); while mvx_moodboard_share is on a new link starts without them.
-- No personal data. Rollback: ALTER TABLE canvas_shares DROP COLUMN include_photos;
ALTER TABLE canvas_shares ADD COLUMN IF NOT EXISTS include_photos boolean NOT NULL DEFAULT true;
