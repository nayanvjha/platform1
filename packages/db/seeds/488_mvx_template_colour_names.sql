-- Seed 488 (MB-02, starter template review, 23 Dec 2026). Idempotent; runs in every environment.
-- Drawn with the export renderer, the 12 drafts of seed 272 had these faults: colours were called
-- "Contemporary Indian 1", which ran over the edge of the swatch and told a member nothing, and the
-- pooja title wrapped on to the first photo place. Colours now carry a short plain name (each hex is
-- unchanged) and that title is shorter. Only while a template is still a draft by the
-- library author and still has the old words, so staff changes and a reseed are never overwritten.
WITH names (hex, name) AS (
  VALUES
    ('#ffffff', 'White'),
    ('#d6b98f', 'Pale oak'),
    ('#6f8fa6', 'Dusty blue'),
    ('#e8b9a6', 'Soft blush'),
    ('#f3eee5', 'Ivory'),
    ('#a9825f', 'Teak'),
    ('#c5903f', 'Brass'),
    ('#3b5e58', 'Deep teal'),
    ('#fbfbfa', 'Soft white'),
    ('#b3b7bb', 'Light grey'),
    ('#6c7075', 'Mid grey'),
    ('#26292c', 'Charcoal'),
    ('#f6efe0', 'Cream'),
    ('#c2410c', 'Burnt orange'),
    ('#0f6b6b', 'Peacock'),
    ('#e0a526', 'Marigold'),
    ('#b9b3a9', 'Concrete'),
    ('#3e4246', 'Graphite'),
    ('#1c1c1c', 'Black'),
    ('#8c4f2f', 'Rust'),
    ('#b8862b', 'Mustard'),
    ('#7f8a3a', 'Olive'),
    ('#2d6f8e', 'Teal blue'),
    ('#5b3a22', 'Walnut'),
    ('#e9dfcf', 'Oat'),
    ('#b9a184', 'Light wood'),
    ('#55604a', 'Moss'),
    ('#2c2a25', 'Ink'),
    ('#f1efe6', 'Off white'),
    ('#a9b88f', 'Sage'),
    ('#4f7b4a', 'Leaf green'),
    ('#c8a47e', 'Cane'),
    ('#0f3d3a', 'Emerald'),
    ('#c9a24a', 'Gold'),
    ('#7a1f3d', 'Burgundy'),
    ('#111111', 'Jet black'),
    ('#efe7da', 'Linen'),
    ('#c8b8a2', 'Taupe'),
    ('#8f9ea8', 'Blue grey'),
    ('#5c4f45', 'Umber'),
    ('#8e1b1b', 'Sindoor red'),
    ('#c7922f', 'Turmeric'),
    ('#1e4d3b', 'Temple green'),
    ('#d46a1f', 'Saffron')
)
UPDATE canvas_elements e
   SET props = jsonb_set(e.props, '{name}', to_jsonb(n.name))
  FROM names n, canvas_documents d, canvas_templates t
 WHERE d.id = e.document_id AND d.kind = 'template'
   AND d.owner_user_id = '7a7e11b0-0000-4000-8000-000000000001'
   AND t.document_id = d.id AND t.status = 'draft'
   AND e.type = 'swatch' AND e.deleted_at IS NULL
   AND lower(e.props->>'hex') = n.hex
   AND e.props->>'name' ~ '^[A-Z][A-Za-z -]+ [1-5]$';

UPDATE canvas_elements e
   SET props = jsonb_set(e.props, '{text}', '"Traditional Indian pooja"'::jsonb)
  FROM canvas_templates t
 WHERE e.id = '078a3bfd-4364-5f18-8a59-f399bb9120ea'
   AND t.document_id = e.document_id AND t.status = 'draft'
   AND e.props->>'text' = 'Pooja corner, Traditional Indian';

-- On the four 9:16 pages the swatch was too low for its own label, so the words touched the edge.
UPDATE canvas_elements e
   SET y = e.y - 8, h = e.h + 16
  FROM canvas_elements page, canvas_documents d, canvas_templates t
 WHERE page.id = e.parent_id AND page.parent_id IS NULL AND page.h > 900
   AND d.id = e.document_id AND d.kind = 'template'
   AND d.owner_user_id = '7a7e11b0-0000-4000-8000-000000000001'
   AND t.document_id = d.id AND t.status = 'draft'
   AND e.type = 'swatch' AND e.deleted_at IS NULL AND round(e.h::numeric, 2) = 51.84;
