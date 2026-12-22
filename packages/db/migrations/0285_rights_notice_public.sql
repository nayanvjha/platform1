-- 0285 rights notices from the public, counter-notices and appeals (PT-10 part 2, 21 Dec 2026).
-- Additive only. Nothing reads or writes these columns while `features.mvx_rights_notice` is off.
--
-- * `removal_requests` gains the claimant of a public notice (FR-5), the time the good-faith
--   statement was signed, the publisher's counter-notice (FR-6) and the appeal state (FR-7).
--   A public notice is a `rights_holder` case with `staff_id` NULL. It never holds content on
--   arrival: staff validate it first (P9, and a no-sign-in form must not take content down).
-- * `rights_notices_public`: the notice exactly as sent, kept as proof, with a hashed IP for the
--   5-an-hour rate control (FR-10). `removal_request_id` is NULL when the content reference did not
--   match a live item; staff still see the notice. The acknowledgement email is a queued row only:
--   the email channel is cut (MVP-D-119, D-RM-10), so `ack_state` stays `queued` until it opens.
-- * `moderation_appeals`: one appeal per removal or report decision, decided by a different staff
--   member (FR-7, AC-5). The different-member rule is enforced by the API and by the check below.
-- Clock lengths are settings (`moderation.rights_*_hours`), never stored here (AC-8).
--
-- Rollback (forward-only migrator): the columns are nullable and the tables unused when the
-- switch is off; a later migration may drop them.

ALTER TABLE removal_requests
  ADD COLUMN claimant_name       text,
  ADD COLUMN claimant_email      text,
  ADD COLUMN statement_signed_at timestamptz,
  ADD COLUMN counter_notice_at   timestamptz,
  ADD COLUMN counter_notice_text text,
  ADD COLUMN counter_notice_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN appeal_state        text,
  ADD CONSTRAINT removal_claimant_name_ck  CHECK (claimant_name IS NULL OR char_length(claimant_name) BETWEEN 1 AND 120),
  ADD CONSTRAINT removal_claimant_email_ck CHECK (claimant_email IS NULL OR char_length(claimant_email) BETWEEN 3 AND 254),
  ADD CONSTRAINT removal_counter_text_ck   CHECK (counter_notice_text IS NULL OR char_length(counter_notice_text) BETWEEN 1 AND 2000),
  -- The text may be empty with the time set: account deletion erases the words, not the fact.
  ADD CONSTRAINT removal_counter_pair_ck   CHECK (counter_notice_text IS NULL OR counter_notice_at IS NOT NULL),
  ADD CONSTRAINT removal_appeal_state_ck   CHECK (appeal_state IS NULL OR appeal_state IN ('requested', 'upheld', 'overturned'));

CREATE TABLE rights_notices_public (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  removal_request_id  uuid        REFERENCES removal_requests(id) ON DELETE RESTRICT,
  ip_hash             text        NOT NULL,
  claimant_name       text        NOT NULL,
  claimant_email      text        NOT NULL,
  work_description    text        NOT NULL,
  content_ref         text        NOT NULL,
  signature           text        NOT NULL,
  statement_signed_at timestamptz NOT NULL,
  ack_state           text        NOT NULL DEFAULT 'queued',
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rnp_ip_hash_ck   CHECK (ip_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT rnp_name_ck      CHECK (char_length(claimant_name) BETWEEN 1 AND 120),
  CONSTRAINT rnp_email_ck     CHECK (char_length(claimant_email) BETWEEN 3 AND 254),
  CONSTRAINT rnp_work_ck      CHECK (char_length(work_description) BETWEEN 1 AND 1000),
  CONSTRAINT rnp_ref_ck       CHECK (char_length(content_ref) BETWEEN 1 AND 500),
  CONSTRAINT rnp_signature_ck CHECK (char_length(signature) BETWEEN 1 AND 120),
  CONSTRAINT rnp_ack_state_ck CHECK (ack_state IN ('queued', 'sent'))
);
CREATE INDEX rights_notices_public_ip_idx      ON rights_notices_public (ip_hash, created_at);
CREATE INDEX rights_notices_public_request_idx ON rights_notices_public (removal_request_id);

CREATE TABLE moderation_appeals (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  removal_request_id  uuid        REFERENCES removal_requests(id) ON DELETE RESTRICT,
  report_id           uuid        REFERENCES reports(id) ON DELETE RESTRICT,
  requested_by        uuid        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason              text,
  original_staff_id   uuid        REFERENCES staff(id) ON DELETE RESTRICT,
  decided_by_staff_id uuid        REFERENCES staff(id) ON DELETE RESTRICT,
  outcome             text,
  decided_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appeal_one_subject_ck CHECK ((removal_request_id IS NULL) <> (report_id IS NULL)),
  -- NULL only after account deletion erased the person's words (the API requires a reason).
  CONSTRAINT appeal_reason_ck      CHECK (reason IS NULL OR char_length(reason) BETWEEN 1 AND 1000),
  CONSTRAINT appeal_outcome_ck     CHECK (outcome IS NULL OR outcome IN ('upheld', 'overturned')),
  CONSTRAINT appeal_decided_ck     CHECK ((outcome IS NULL) = (decided_at IS NULL) AND (outcome IS NULL) = (decided_by_staff_id IS NULL)),
  CONSTRAINT appeal_other_staff_ck CHECK (decided_by_staff_id IS NULL OR original_staff_id IS NULL
                                          OR decided_by_staff_id <> original_staff_id)
);
-- One appeal per removal and per report decision (FR-7).
CREATE UNIQUE INDEX moderation_appeals_removal_uq ON moderation_appeals (removal_request_id) WHERE removal_request_id IS NOT NULL;
CREATE UNIQUE INDEX moderation_appeals_report_uq  ON moderation_appeals (report_id) WHERE report_id IS NOT NULL;
CREATE INDEX moderation_appeals_open_idx ON moderation_appeals (created_at) WHERE outcome IS NULL;

GRANT SELECT, INSERT ON rights_notices_public TO tatva_admin;
GRANT SELECT ON rights_notices_public TO tatva_worker;
GRANT SELECT, INSERT, UPDATE ON moderation_appeals TO tatva_admin;
GRANT SELECT ON moderation_appeals TO tatva_worker;
-- J-10 (account deletion) erases what the person wrote and keeps the record of the decision.
GRANT UPDATE (counter_notice_text) ON removal_requests TO tatva_worker;
GRANT UPDATE (reason) ON moderation_appeals TO tatva_worker;
