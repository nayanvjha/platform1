-- 0143 portfolio consents (P2.6 design parity, screens 092 and 093). A professional asks the homeowner of
-- one of their jobs whether a portfolio project made from that job may be shown; the homeowner agrees,
-- declines, or later withdraws, which hides the project. Behind `features.portfolio_consent` (seed 143,
-- off everywhere until counsel reads the wording). Additive only.
--
-- Why not the `consents` table (0002): that ledger is per member and per legal notice (privacy, terms,
-- Tatva AI processing), folded per notice by `GET /me/consents`, and any held purpose can be withdrawn
-- through `POST /me/consents`. A per-project, per-professional permission does not fit it: two requests
-- from two professionals would share one fold, the generic withdraw would leave the project published,
-- and installed builds would meet a notice kind they do not know. So the proof here follows the same
-- rule as `consents` instead: an append-only event table with UPDATE, DELETE and TRUNCATE revoked from
-- every application role, kept on account deletion (07 section 9.1 KEEP).
--
-- * `portfolio_consents`: one request and its current state. `image_ids` and `content_sha256` freeze
--   what was asked (the photos, title, description, room and year); a later edit to the portfolio
--   project makes the request stale, and publishing needs a fresh ask (which cancels a stale
--   agreement as `superseded`). While an agreement stands, edits that change what was agreed to a
--   published project are refused. No name, phone or address of
--   the homeowner is stored or shown. `wording_version` names the agreement text the app showed.
-- * `portfolio_consent_events`: the proof, one row per act (asked, agreed, declined, withdrawn,
--   cancelled), with the wording version and the content hash at that moment.
--
-- Rollback (forward-only migrator): a later migration DROPs portfolio_consent_events, then
-- portfolio_consents.

CREATE TABLE portfolio_consents (
  id                   uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  portfolio_project_id uuid        REFERENCES portfolio_projects(id) ON DELETE SET NULL,
  project_id           uuid        REFERENCES projects(id) ON DELETE SET NULL,
  professional_id      uuid        NOT NULL REFERENCES professionals(id) ON DELETE RESTRICT,
  homeowner_user_id    uuid        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status               text        NOT NULL DEFAULT 'pending',
  wording_version      text        NOT NULL,
  image_ids            uuid[]      NOT NULL,
  content_sha256       text        NOT NULL,
  requested_at         timestamptz NOT NULL DEFAULT now(),
  granted_at           timestamptz,
  declined_at          timestamptz,
  revoked_at           timestamptz,
  revoke_reason        text,
  cancelled_at         timestamptz,
  cancel_reason        text,
  CONSTRAINT portfolio_consents_status_ck   CHECK (status IN ('pending', 'granted', 'declined', 'revoked',
                                                               'cancelled')),
  CONSTRAINT portfolio_consents_wording_ck  CHECK (char_length(wording_version) BETWEEN 1 AND 64),
  CONSTRAINT portfolio_consents_images_ck   CHECK (cardinality(image_ids) BETWEEN 1 AND 20),
  CONSTRAINT portfolio_consents_hash_ck     CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT portfolio_consents_granted_ck  CHECK (status NOT IN ('granted', 'revoked') OR granted_at IS NOT NULL),
  CONSTRAINT portfolio_consents_declined_ck CHECK (status <> 'declined' OR declined_at IS NOT NULL),
  CONSTRAINT portfolio_consents_revoked_ck  CHECK (status <> 'revoked'
                                                   OR (revoked_at IS NOT NULL AND revoke_reason IS NOT NULL)),
  CONSTRAINT portfolio_consents_cancel_ck   CHECK (status <> 'cancelled'
                                                   OR (cancelled_at IS NOT NULL AND cancel_reason IS NOT NULL)),
  CONSTRAINT portfolio_consents_revoke_reason_ck CHECK (revoke_reason IS NULL
                                                        OR revoke_reason IN ('homeowner', 'account_closed')),
  CONSTRAINT portfolio_consents_cancel_reason_ck CHECK (cancel_reason IS NULL
                                                        OR cancel_reason IN ('professional', 'superseded', 'account_closed'))
);
-- At most one open request (asked or agreed) per portfolio project.
CREATE UNIQUE INDEX portfolio_consents_open_uq ON portfolio_consents (portfolio_project_id)
  WHERE portfolio_project_id IS NOT NULL AND status IN ('pending', 'granted');
CREATE INDEX portfolio_consents_homeowner_idx ON portfolio_consents (homeowner_user_id, requested_at DESC);
CREATE INDEX portfolio_consents_portfolio_idx ON portfolio_consents (portfolio_project_id, requested_at DESC)
  WHERE portfolio_project_id IS NOT NULL;
CREATE INDEX portfolio_consents_professional_idx ON portfolio_consents (professional_id);
CREATE INDEX portfolio_consents_project_idx ON portfolio_consents (project_id) WHERE project_id IS NOT NULL;

CREATE TABLE portfolio_consent_events (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_id      uuid        NOT NULL REFERENCES portfolio_consents(id) ON DELETE RESTRICT,
  action          text        NOT NULL,
  actor_user_id   uuid        REFERENCES users(id) ON DELETE RESTRICT,
  wording_version text        NOT NULL,
  content_sha256  text        NOT NULL,
  channel         text        NOT NULL DEFAULT 'app',
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT portfolio_consent_events_action_ck  CHECK (action IN ('requested', 'given', 'declined', 'withdrawn',
                                                                   'cancelled')),
  CONSTRAINT portfolio_consent_events_wording_ck CHECK (char_length(wording_version) BETWEEN 1 AND 64),
  CONSTRAINT portfolio_consent_events_hash_ck    CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT portfolio_consent_events_channel_ck CHECK (channel IN ('app', 'system'))
);
CREATE INDEX portfolio_consent_events_consent_idx ON portfolio_consent_events (consent_id, created_at);
CREATE INDEX portfolio_consent_events_actor_idx ON portfolio_consent_events (actor_user_id)
  WHERE actor_user_id IS NOT NULL;

-- The request row changes state but is never deleted; the proof is append-only for every application
-- role, as `consents` (0002).
GRANT SELECT, INSERT, UPDATE ON portfolio_consents TO tatva_app, tatva_worker;
GRANT SELECT ON portfolio_consents, portfolio_consent_events TO tatva_admin;
GRANT SELECT, INSERT ON portfolio_consent_events TO tatva_app, tatva_worker;
REVOKE DELETE, TRUNCATE ON portfolio_consents FROM tatva_app, tatva_admin, tatva_worker;
REVOKE UPDATE, DELETE, TRUNCATE ON portfolio_consent_events FROM tatva_app, tatva_admin, tatva_worker;
