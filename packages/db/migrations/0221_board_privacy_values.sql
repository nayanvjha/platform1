-- 0221 board privacy values (PT-05 part 2, 19 Dec 2026). `collaborative` (invite only), `link` (anyone
-- with a live invite link may join as a viewer) and `public` (a listing; refused by the API until
-- PT-08's rights checks exist). Added in their own migration: a new enum value cannot be used in the
-- transaction that adds it. `private` stays the default. Additive; the values stay harmless if unused.
ALTER TYPE board_privacy ADD VALUE IF NOT EXISTS 'collaborative';
ALTER TYPE board_privacy ADD VALUE IF NOT EXISTS 'link';
ALTER TYPE board_privacy ADD VALUE IF NOT EXISTS 'public';
