-- 0284 a report can say "Shows my home or my details" (PT-10 FR-2, FR-4). `report_reason` and
-- `moderation_reason_code` gain `privacy` in their own file (0054, 0118 precedent): a privacy
-- report holds the content for review at once instead of waiting for the reporter threshold.
-- The API refuses the value while `features.mvx_moderation_v2` is off, so nothing changes until then.
-- The existing `copyright` value stays the "This is my work or my photo" reason.
--
-- The automated-hold check on `moderation_actions` (0011) lists the reasons an automated hold may
-- carry; it gains `privacy`. The new value is compared as text, because a value added by ADD VALUE
-- cannot be cast to the enum before this file's transaction commits.
--
-- Rollback: enum values cannot be removed by ALTER TYPE; the value stays unused.

ALTER TYPE report_reason          ADD VALUE IF NOT EXISTS 'privacy';
ALTER TYPE moderation_reason_code ADD VALUE IF NOT EXISTS 'privacy';

ALTER TABLE moderation_actions
  DROP CONSTRAINT modaction_automated_reason_ck,
  ADD CONSTRAINT modaction_automated_reason_ck CHECK (source = 'staff' OR reason_code::text IN
    ('unsafe_image', 'spam', 'abuse', 'fake', 'copyright', 'inappropriate', 'other', 'privacy'));
