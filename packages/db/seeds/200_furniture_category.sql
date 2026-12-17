-- D-PM-11: the Furniture trade opens (founder, 16 Dec 2026; closes MVP-D-062). Seeds run on every
-- deploy, so this is a first-time switch: `published_at` is set once and staff keep it when they turn a
-- trade off, so a later run never turns it back on.
UPDATE categories
   SET status = 'active', published_at = now(), version = version + 1
 WHERE slug = 'furniture' AND published_at IS NULL;
