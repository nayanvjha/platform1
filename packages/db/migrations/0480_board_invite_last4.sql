-- 0480 the last four digits of the number a board's owner typed (PT-05, 29 Dec 2026), as home, plan
-- and firm invitations keep (0053, 0074, 0462), so the owner can tell two waiting invitations apart.
-- Shown to the owner only, and gone with the row when the invitation is answered or taken back.
-- Additive only: invitations made before this keep NULL and read "Invited person".
--
-- Rollback (forward-only migrator): a later migration DROPs the column. The earlier server ignores it.

ALTER TABLE board_number_invites
  ADD COLUMN invited_phone_last4 text,
  ADD CONSTRAINT board_number_invites_last4_ck
    CHECK (invited_phone_last4 IS NULL OR invited_phone_last4 ~ '^[0-9]{4}$');
