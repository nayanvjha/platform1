-- 0475 Sign in with Google (27 Dec 2026).
--
-- * `users.google_sub` is Google's own fixed id for the person (never the email address, which can
--   change hands). One Google account opens one Tatva account.
-- * A live account now needs a phone number or a Google id. Before, it always needed a phone.
-- * A deleted account keeps neither, so the same Google account can start again.
-- * Every existing row already meets the new rules: they all have a phone and no Google id.
--
-- Rollback (forward-only migrator): switch `features.google_signin` off. A later migration may drop
-- the column only once no live account depends on it.

ALTER TABLE users ADD COLUMN google_sub text;

ALTER TABLE users
  DROP CONSTRAINT users_phone_present_ck,
  ADD CONSTRAINT users_sign_in_present_ck
    CHECK (status = 'deleted' OR phone IS NOT NULL OR google_sub IS NOT NULL),
  ADD CONSTRAINT users_google_sub_ck
    CHECK (google_sub IS NULL OR google_sub ~ '^[0-9A-Za-z_-]{1,255}$'),
  ADD CONSTRAINT users_google_erased_ck
    CHECK (status <> 'deleted' OR google_sub IS NULL);

CREATE UNIQUE INDEX users_google_sub_uq ON users (google_sub) WHERE google_sub IS NOT NULL;
