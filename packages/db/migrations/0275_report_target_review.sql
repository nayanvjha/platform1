-- 0275 a review of a professional can be reported (HZ-05, TATVA-MVP-EXPERIENCE, 19 Dec 2026).
-- `report_target` and `moderation_target` gain `review` in their own file (0118 precedent). A report
-- on a review only raises severity for staff; the review is held, published or removed in the Reviews
-- queue (SCR-82), never from the report. Additive only; older api builds never read the new value.
--
-- Rollback: enum values cannot be removed by ALTER TYPE; they stay unused.

ALTER TYPE report_target     ADD VALUE IF NOT EXISTS 'review';
ALTER TYPE moderation_target ADD VALUE IF NOT EXISTS 'review';
