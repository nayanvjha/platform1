-- 0399 follows and private questions on a photo (PT-09, TATVA-MVP-EXPERIENCE, 23 Dec 2026).
-- Additive only; older api and worker builds never read these tables.
--
-- `follows`: a member follows a verified professional or a published board. Private to the follower:
-- no count is stored anywhere and no route returns one. `target_id` is professionals.id, or
-- publications.id for a board, so it has no foreign key; a professional's erasure deletes theirs.
--
-- `photo_questions`: one question by a member on one published photo. Only the asker, the
-- professional and staff can read it. `answer_publish_wished` is what the professional asked for;
-- `answer_published_at` is set only when `mvx_photo_answers_public` was on at that moment, so
-- switching it on later never publishes older answers. The two `*_hidden_at` columns are the
-- moderation holds. The lengths here are outer bounds; the working limits are one settings row
-- (`community.limits`). A deleted photo takes its questions with it.
--
-- `professional_question_stats`: 90-day answer figures, written by the worker.
--
-- The two report targets are appended here and used by no statement in this file.
--
-- Rollback (forward-only migrator): switch `mvx_community_follows` and `mvx_photo_questions` off; a
-- later migration drops the three tables. Enum values cannot be removed; they stay unused.

CREATE TABLE follows (
  follower_user_id uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_kind      text        NOT NULL,
  target_id        uuid        NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_user_id, target_kind, target_id),
  CONSTRAINT follows_kind_ck CHECK (target_kind IN ('professional', 'board'))
);
CREATE INDEX follows_target_idx ON follows (target_kind, target_id);

CREATE TABLE photo_questions (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  portfolio_image_id    uuid        NOT NULL REFERENCES portfolio_images(id) ON DELETE CASCADE,
  asker_user_id         uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  professional_id       uuid        NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  body                  text        NOT NULL,
  status                text        NOT NULL DEFAULT 'waiting',
  decline_reason        text,
  answer_body           text,
  answer_publish_wished boolean     NOT NULL DEFAULT false,
  answer_published_at   timestamptz,
  question_hidden_at    timestamptz,
  answer_hidden_at      timestamptz,
  asked_at              timestamptz NOT NULL DEFAULT now(),
  answered_at           timestamptz,
  closed_at             timestamptz,
  expires_at            timestamptz NOT NULL,
  CONSTRAINT photo_questions_status_ck CHECK (status IN ('waiting', 'answered', 'declined', 'expired')),
  CONSTRAINT photo_questions_body_ck   CHECK (char_length(body) BETWEEN 1 AND 1000),
  CONSTRAINT photo_questions_answer_len_ck CHECK (answer_body IS NULL OR char_length(answer_body) BETWEEN 1 AND 2000),
  CONSTRAINT photo_questions_answer_ck CHECK (
    (status = 'answered') = (answer_body IS NOT NULL AND answered_at IS NOT NULL)),
  CONSTRAINT photo_questions_closed_ck CHECK ((status = 'waiting') = (closed_at IS NULL)),
  CONSTRAINT photo_questions_decline_ck CHECK (
    (status = 'declined') = (decline_reason IS NOT NULL)
    AND (decline_reason IS NULL OR decline_reason IN ('not_my_work', 'cannot_share', 'too_specific', 'no_time'))),
  CONSTRAINT photo_questions_published_ck CHECK (
    answer_published_at IS NULL OR (status = 'answered' AND answer_publish_wished)),
  CONSTRAINT photo_questions_expiry_ck CHECK (expires_at > asked_at)
);
CREATE INDEX photo_questions_asker_idx ON photo_questions (asker_user_id, asked_at DESC, id DESC);
CREATE INDEX photo_questions_professional_idx ON photo_questions (professional_id, asked_at DESC, id DESC);
CREATE INDEX photo_questions_waiting_idx ON photo_questions (expires_at) WHERE status = 'waiting';
CREATE INDEX photo_questions_image_idx ON photo_questions (portfolio_image_id);

CREATE TABLE professional_question_stats (
  professional_id uuid        PRIMARY KEY REFERENCES professionals(id) ON DELETE CASCADE,
  sample          integer     NOT NULL,
  answered        integer     NOT NULL,
  computed_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT professional_question_stats_ck CHECK (answered BETWEEN 0 AND sample)
);

ALTER TYPE report_target     ADD VALUE IF NOT EXISTS 'photo_question';
ALTER TYPE report_target     ADD VALUE IF NOT EXISTS 'photo_answer';
ALTER TYPE moderation_target ADD VALUE IF NOT EXISTS 'photo_question';
ALTER TYPE moderation_target ADD VALUE IF NOT EXISTS 'photo_answer';

GRANT SELECT, INSERT, DELETE ON follows TO tatva_app;
GRANT SELECT, DELETE ON follows TO tatva_worker;

GRANT SELECT, INSERT, UPDATE ON photo_questions TO tatva_app;
-- Staff read a reported question, and hold or restore it; they never edit the words.
GRANT SELECT, UPDATE (question_hidden_at, answer_hidden_at) ON photo_questions TO tatva_admin;
GRANT SELECT, DELETE, UPDATE (status, closed_at) ON photo_questions TO tatva_worker;

GRANT SELECT ON professional_question_stats TO tatva_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON professional_question_stats TO tatva_worker;
