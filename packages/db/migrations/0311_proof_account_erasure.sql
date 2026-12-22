-- 0311 (HZ-03 and HZ-05, lane B, TATVA-MVP-EXPERIENCE). Additive only.
--
-- * Account deletion (07 section 9) has to reach verification claims and reviews: the worker may
--   delete a professional's claims, clear their words on reviews and disputes, and delete the reviews
--   of a job whose two people are both gone (the job row cannot be deleted while a review points at
--   it). Edits and disputes of a deleted review cascade.
-- * HZ-03 section 11: a rejected claim can be resubmitted at most 3 times in 30 days.
--
-- Older api and worker builds are unaffected: the columns have defaults and nothing is removed.

ALTER TABLE professional_claims
  ADD COLUMN resubmit_count integer NOT NULL DEFAULT 0,
  ADD COLUMN resubmit_since timestamptz;

GRANT UPDATE (resubmit_count, resubmit_since) ON professional_claims TO tatva_app;
GRANT DELETE ON professional_claims TO tatva_worker;
GRANT DELETE ON professional_reviews TO tatva_worker;
GRANT UPDATE (reply_body, replied_at) ON professional_reviews TO tatva_worker;
GRANT UPDATE (note) ON review_disputes TO tatva_worker;
