-- 0212 Search by sentence (SMC-10, TATVA-DOCS/50-STUDIO-MOODBOARD-COMMUNITY). The AI capability
-- `search_parse`: Tatva AI proposes rooms, styles, colours and materials, from lists the server
-- sends, for the words of a search sentence the word lists did not recognise; code keeps or refuses
-- each one. Seed 223 adds its switch (off), limit, route (the fake adapter, region local) and prompt
-- row. A value added with ALTER TYPE ... ADD VALUE cannot be used in the transaction that adds it, so
-- nothing in this file uses it. Additive and forward-only.

ALTER TYPE ai_capability ADD VALUE IF NOT EXISTS 'search_parse';
