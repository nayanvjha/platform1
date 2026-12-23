-- Seed 455 (MB-02, moodboard page shapes, 23 Dec 2026). Idempotent; runs in every environment.
-- The four landscape starter templates of seed 272 were 25 x 20 cm (5:4). The page shapes a member
-- chooses from are 4:3, A4 and 9:16, so these become 4:3: the page and what is on it are widened by
-- the same 16/15. Only while still a draft by the library author and still the old size, so a page
-- staff have changed or published is never touched, and a reseed changes nothing.
WITH pages AS (
  SELECT e.id, e.document_id
    FROM canvas_elements e
    JOIN canvas_documents d ON d.id = e.document_id AND d.kind = 'template'
    JOIN canvas_templates t ON t.document_id = d.id AND t.status = 'draft'
   WHERE d.owner_user_id = '7a7e11b0-0000-4000-8000-000000000001'
     AND e.type = 'frame' AND e.parent_id IS NULL AND e.deleted_at IS NULL
     AND e.props->'artboard'->>'preset' = 'cm_25x20'
), items AS (
  UPDATE canvas_elements c
     SET x = round((c.x * 16 / 15)::numeric, 2), w = round((c.w * 16 / 15)::numeric, 2)
    FROM pages p
   WHERE c.document_id = p.document_id AND c.parent_id = p.id
)
UPDATE canvas_elements f
   SET w = 755.92,
       props = jsonb_set(f.props, '{artboard}', '{"preset":"custom","width_mm":266.67,"height_mm":200}'::jsonb)
  FROM pages p
 WHERE f.id = p.id;
