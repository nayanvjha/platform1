-- 0477 Tatva AI on a person's own room. The AI capability `room_talk`: one run for one
-- message, which keeps what it cost and never the words. A value added with ALTER TYPE ... ADD VALUE
-- cannot be used in the transaction that adds it, so nothing in this file uses it. Additive and
-- forward-only.

ALTER TYPE ai_capability ADD VALUE IF NOT EXISTS 'room_talk';
