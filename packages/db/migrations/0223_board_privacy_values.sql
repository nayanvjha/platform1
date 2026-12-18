-- 0223 board privacy values (PT-05 part 2, TATVA-MVP-EXPERIENCE, 19 Dec 2026). `board_privacy` held
-- only 'private' (0015). PT-05 FR-6 adds three values, here alone, because a new enum value cannot be
-- used in the transaction that adds it (0224 and the API use them):
--   collaborative  invite only (the owner and the people they invited)
--   link           as collaborative, and anyone with a live 7-day link may join as a viewer
--   public         a listing; refused by the API until PT-08 checks the rights on every item
-- No read path shows `boards.privacy` to an installed phone (BoardDetail and BoardCard carry no
-- privacy), so the new values break no older reader. Forward-only: values stay, harmless when unused.

ALTER TYPE board_privacy ADD VALUE IF NOT EXISTS 'collaborative';
ALTER TYPE board_privacy ADD VALUE IF NOT EXISTS 'link';
ALTER TYPE board_privacy ADD VALUE IF NOT EXISTS 'public';
