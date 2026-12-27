-- 0462 "Tell us what you need" when nobody fits a look (INT-03 FR-8, TATVA-MVP-EXPERIENCE,
-- 27 Dec 2026). Additive only; older api and worker builds never read this table.
--
-- One row per request a homeowner sends from "Professionals for this look" with no match: the trade
-- (a slug from `categories`, checked by the API), the looks, the budget band and the city they were shown, and an optional note. Staff read it in the console
-- and look for someone; no professional is ever told of it and nothing is sent to one.
--
-- * No phone number: staff open the member through the existing person record, which is audited. The
--   API refuses contact details in `note`.
-- * `style_ids` are ids from `styles`, checked by the API when the row is written.
-- * Kept until the account is deleted: the deletion job (J-10) removes the rows, because the user row
--   itself is kept and anonymised, so the foreign key never cascades there.
--
-- Rollback (forward-only migrator): switch `mvx_look_search` off; a later migration drops the table.

CREATE TABLE look_requests (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  style_ids   uuid[]      NOT NULL DEFAULT '{}',
  trade       text,
  budget_band text,
  city        text,
  note        text,
  status      text        NOT NULL DEFAULT 'new',
  handled_by  uuid        REFERENCES staff(id),
  handled_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT look_requests_styles_ck  CHECK (cardinality(style_ids) <= 5),
  CONSTRAINT look_requests_trade_ck   CHECK (trade ~ '^[a-z]+(-[a-z]+)*$' AND char_length(trade) <= 80),
  CONSTRAINT look_requests_band_ck    CHECK (budget_band IN ('under_5l','5_to_15l','15_to_40l','40l_plus')),
  CONSTRAINT look_requests_city_ck    CHECK (city ~ '^[a-z]+(-[a-z]+)*$' AND char_length(city) <= 80),
  CONSTRAINT look_requests_note_ck    CHECK (char_length(note) BETWEEN 1 AND 300),
  CONSTRAINT look_requests_status_ck  CHECK (status IN ('new','contacted','closed')),
  CONSTRAINT look_requests_handled_ck CHECK ((handled_by IS NULL) = (status = 'new')
                                             AND (handled_at IS NULL) = (status = 'new'))
);
CREATE INDEX look_requests_status_idx ON look_requests (status, created_at);
CREATE INDEX look_requests_user_idx ON look_requests (user_id);

GRANT SELECT, INSERT ON look_requests TO tatva_app;
GRANT SELECT, UPDATE (status, handled_by, handled_at) ON look_requests TO tatva_admin;
GRANT SELECT, DELETE ON look_requests TO tatva_worker;
