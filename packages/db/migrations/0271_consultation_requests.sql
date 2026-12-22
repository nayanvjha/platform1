-- 0271 consultation requests (HZ-09, TATVA-MVP-EXPERIENCE, 19 Dec 2026). Additive only; older api
-- and worker builds never read this table.
--
-- A structured request that rides on the first message of a conversation: the room, size, budget
-- band, timeline, place, mode and up to three time windows the homeowner picked. The message itself
-- stays a plain text message (older apps show it as text); this row is the same facts in a shape
-- the professional's app and the pipeline (HZ-10) can read. `home_project_id` is the homeowner's own
-- link and is never returned to the professional. NOTE: MVP-D-119 cut paid or scheduled
-- "consultations" (the `conversation_origin` value stays unused); this is the free structured
-- enquiry, a different thing under a name the founder's prompt uses.
--
-- `home_projects.request_brief`: the room, size, budget band, timeline and place the homeowner chose to
-- keep on their project ("Update my project too", FR-2). Its own column, not a key on `brief`:
-- installed apps parse `brief` strictly and would refuse the whole project. UX-05 and UX-06 fill
-- and read the same column (`room_focus` and `budget_band` are UX-05's names). It goes with the project.
--
-- Rollback (forward-only migrator): switch `mvx_consultation` off; a later migration drops the table
-- and the column.

CREATE TABLE consultation_requests (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id    uuid        NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  message_id         uuid        NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  requested_by_user_id uuid      NOT NULL REFERENCES users(id),
  home_project_id    uuid        REFERENCES home_projects(id) ON DELETE SET NULL,
  room_type          text        NOT NULL,
  area_sqft          integer,
  budget_band        text        NOT NULL,
  timeline           text        NOT NULL,
  locality_id        uuid        REFERENCES localities(id),
  pincode            text,
  mode               text        NOT NULL,
  windows            jsonb       NOT NULL DEFAULT '[]'::jsonb,
  note               text,
  status             text        NOT NULL DEFAULT 'requested',
  accepted_window    jsonb,
  -- The window last proposed: the same proposal sent twice posts one message.
  proposed_window    jsonb,
  responded_at       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT consultation_requests_message_uk UNIQUE (message_id),
  CONSTRAINT consultation_requests_room_ck CHECK (room_type IN
    ('living','bedroom','master_bedroom','kids_bedroom','kitchen','dining','bathroom','balcony','study','pooja','foyer','utility','other')),
  CONSTRAINT consultation_requests_area_ck CHECK (area_sqft IS NULL OR area_sqft BETWEEN 20 AND 100000),
  CONSTRAINT consultation_requests_band_ck CHECK (budget_band IN ('under_5l','5_to_15l','15_to_40l','40l_plus')),
  CONSTRAINT consultation_requests_timeline_ck CHECK (timeline IN ('within_1_month','1_to_3_months','3_to_6_months','exploring')),
  CONSTRAINT consultation_requests_pincode_ck CHECK (pincode IS NULL OR pincode ~ '^[1-9][0-9]{5}$'),
  CONSTRAINT consultation_requests_mode_ck CHECK (mode IN ('site_visit','video_call','message_first')),
  CONSTRAINT consultation_requests_windows_ck CHECK (jsonb_typeof(windows) = 'array' AND jsonb_array_length(windows) <= 3),
  CONSTRAINT consultation_requests_note_ck CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 500),
  CONSTRAINT consultation_requests_status_ck CHECK (status IN ('requested','accepted','proposed','declined'))
);
CREATE INDEX consultation_requests_conversation_idx ON consultation_requests (conversation_id);
CREATE INDEX consultation_requests_requester_idx ON consultation_requests (requested_by_user_id, created_at);

ALTER TABLE home_projects ADD COLUMN request_brief jsonb;
ALTER TABLE home_projects ADD CONSTRAINT home_projects_request_brief_ck CHECK (
  request_brief IS NULL OR (jsonb_typeof(request_brief) = 'object' AND pg_column_size(request_brief) <= 4096));

GRANT SELECT, INSERT, UPDATE ON consultation_requests TO tatva_app;
GRANT SELECT ON consultation_requests TO tatva_admin;
-- The account-deletion job (J-10) runs as tatva_worker and removes an erased member's requests.
GRANT SELECT, DELETE ON consultation_requests TO tatva_worker;
