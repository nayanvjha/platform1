-- 0217 professional reviews tied to a real job (HZ-05, TATVA-MVP-EXPERIENCE). Additive only.
--
-- * `professional_reviews`: one review per job (`projects`), written by that job's homeowner after
--   handover (the API checks the job, its status and the author on every write). Rating 1 to 5, an
--   optional title, a body of 20 to 1,000 characters, three optional ticks (on time, kept to budget,
--   clean site) shown only as counts. One public reply by the professional. Status `published`,
--   `held` (by staff, or at once when a dispute says it holds private data or abuse) or `removed`.
--   A homeowner who closes their account keeps the review, shown as "A homeowner" (FR-8): the row
--   holds no name, phone or address, only the author's id.
-- * `professional_review_edits`: every earlier version, append-only (staff see the history; the public
--   view shows "Edited" with the date).
-- * `review_requests`: a one-time link per job (token stored as a SHA-256 hash, 30 days, single use).
-- * `review_disputes`: a professional's dispute with a reason; staff decide (`decided_by_staff_id`).
-- * `professional_review_stats`: the stored aggregates per professional (count, average, the 1 to 5
--   distribution, tick counts), recomputed by the API in the same transaction as any publish, hold or
--   remove. A separate table, so `professionals` and every reader of it stay as they are.
--
-- Rollback (forward-only migrator): a later migration DROPs professional_review_stats, review_disputes,
-- review_requests, professional_review_edits, then professional_reviews.

CREATE TABLE professional_reviews (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  project_id      uuid        NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  author_user_id  uuid        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  rating          smallint    NOT NULL,
  title           text,
  body            text        NOT NULL,
  answers         jsonb       NOT NULL DEFAULT '{}'::jsonb,
  status          text        NOT NULL DEFAULT 'published',
  status_reason   text,
  reply_body      text,
  replied_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  edited_at       timestamptz,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT professional_reviews_project_uq UNIQUE (project_id),
  CONSTRAINT professional_reviews_rating_ck  CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT professional_reviews_title_ck   CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 80),
  CONSTRAINT professional_reviews_body_ck    CHECK (char_length(body) BETWEEN 20 AND 1000),
  CONSTRAINT professional_reviews_answers_ck CHECK (jsonb_typeof(answers) = 'object'),
  CONSTRAINT professional_reviews_status_ck  CHECK (status IN ('published', 'held', 'removed')),
  CONSTRAINT professional_reviews_reason_ck  CHECK (status_reason IS NULL OR status_reason IN
    ('not_their_job', 'abusive', 'private_data', 'factually_wrong', 'spam', 'staff_restored', 'other')),
  CONSTRAINT professional_reviews_reply_ck   CHECK ((reply_body IS NULL) = (replied_at IS NULL)
                                                    AND (reply_body IS NULL OR char_length(reply_body) BETWEEN 1 AND 500))
);
CREATE INDEX professional_reviews_public_idx ON professional_reviews (professional_id, created_at DESC, id DESC)
  WHERE status = 'published';
CREATE INDEX professional_reviews_author_idx ON professional_reviews (author_user_id);
CREATE INDEX professional_reviews_held_idx ON professional_reviews (updated_at) WHERE status = 'held';
CREATE TRIGGER professional_reviews_set_updated_at BEFORE UPDATE ON professional_reviews
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE professional_review_edits (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id        uuid        NOT NULL REFERENCES professional_reviews(id) ON DELETE CASCADE,
  previous_rating  smallint    NOT NULL,
  previous_title   text,
  previous_body    text        NOT NULL,
  previous_answers jsonb       NOT NULL DEFAULT '{}'::jsonb,
  edited_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX professional_review_edits_review_idx ON professional_review_edits (review_id, edited_at);

CREATE TABLE review_requests (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid        NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  token_hash text        NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT review_requests_token_uq UNIQUE (token_hash),
  CONSTRAINT review_requests_hash_ck  CHECK (token_hash ~ '^[0-9a-f]{64}$')
);
CREATE INDEX review_requests_project_idx ON review_requests (project_id, created_at DESC);

CREATE TABLE review_disputes (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id           uuid        NOT NULL REFERENCES professional_reviews(id) ON DELETE CASCADE,
  reason_code         text        NOT NULL,
  note                text,
  status              text        NOT NULL DEFAULT 'open',
  decision            text,
  decided_by_staff_id uuid        REFERENCES staff(id) ON DELETE RESTRICT,
  decided_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT review_disputes_reason_ck   CHECK (reason_code IN ('not_their_job', 'abusive', 'private_data',
                                                                'factually_wrong')),
  CONSTRAINT review_disputes_note_ck     CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 1000),
  CONSTRAINT review_disputes_status_ck   CHECK (status IN ('open', 'decided')),
  CONSTRAINT review_disputes_decision_ck CHECK ((status = 'open' AND decision IS NULL AND decided_at IS NULL)
                                                OR (status = 'decided' AND decision IN ('publish', 'hold', 'remove')
                                                    AND decided_by_staff_id IS NOT NULL AND decided_at IS NOT NULL))
);
-- At most one open dispute per review.
CREATE UNIQUE INDEX review_disputes_open_uq ON review_disputes (review_id) WHERE status = 'open';

CREATE TABLE professional_review_stats (
  professional_id uuid         PRIMARY KEY REFERENCES professionals(id) ON DELETE CASCADE,
  review_count    integer      NOT NULL DEFAULT 0,
  rating_avg      numeric(3,2),
  distribution    jsonb        NOT NULL DEFAULT '{"1":0,"2":0,"3":0,"4":0,"5":0}'::jsonb,
  answer_counts   jsonb        NOT NULL DEFAULT '{}'::jsonb,
  updated_at      timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT professional_review_stats_count_ck CHECK (review_count >= 0),
  CONSTRAINT professional_review_stats_avg_ck   CHECK ((review_count = 0) = (rating_avg IS NULL)
                                                       AND (rating_avg IS NULL OR rating_avg BETWEEN 1 AND 5))
);

GRANT SELECT, INSERT, UPDATE ON professional_reviews, review_requests, review_disputes, professional_review_stats
  TO tatva_app;
GRANT SELECT, INSERT ON professional_review_edits TO tatva_app;
GRANT SELECT ON professional_reviews, professional_review_edits, review_requests, review_disputes,
  professional_review_stats TO tatva_admin, tatva_worker;
-- The edit history is append-only for the API and staff.
REVOKE UPDATE, DELETE, TRUNCATE ON professional_review_edits FROM tatva_app, tatva_admin;
