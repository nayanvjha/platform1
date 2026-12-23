-- Seed 272 (MB-02, moodboard starting brief and starter templates, 19 Dec 2026). Idempotent; runs in
-- every environment. No personal data, no secrets, no pictures (so no rights rows are needed: every
-- place waits for the member's own photo). ON CONFLICT DO NOTHING, so a reseed never undoes a change.
-- Generated from a fixed list (12 Tatva-authored starter templates over 10 rooms and 12 styles, three
-- page sizes: 25 x 20 cm landscape, A4 portrait, 9:16 story). They land as drafts: staff publish them
-- in the console under smc_templates once the founder has signed off the content.
-- features.mvx_moodboard_brief: the starting brief on POST /canvas/documents. Stored off.
INSERT INTO settings (key, value, description) VALUES
  ('features.mvx_moodboard_brief', '{"enabled":false}',
   'MB-02: moodboard starting brief (label and swatches written by the server); off until the phone walk')
ON CONFLICT (key) DO NOTHING;

INSERT INTO canvas_documents (id, project_id, owner_user_id, title, kind)
  VALUES ('9b0ec566-0ac1-5886-8ac4-d55c6c205eba', NULL, '7a7e11b0-0000-4000-8000-000000000001', 'Living room, warm Japandi', 'template')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, props, created_by) VALUES
  ('59329be3-2b37-5651-a04f-d26328e55ac9', '9b0ec566-0ac1-5886-8ac4-d55c6c205eba', NULL, 'frame', 1, 0, 0, 708.66, 566.93, '{"name":"Page","clip":true,"fill":"white","artboard":{"preset":"cm_25x20","width_mm":250,"height_mm":200}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('e39cca4c-8b63-5ac9-8d9c-b06b0bb0e5c2', '9b0ec566-0ac1-5886-8ac4-d55c6c205eba', '59329be3-2b37-5651-a04f-d26328e55ac9', 'text', 2, 34.02, 34.02, 640.62, 47.63, '{"text":"Living room, warm Japandi","font":"display","size":"l","colour":"ink","align":"left"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('c14e8ccb-47f1-56ef-9a27-1a240ac665c0', '9b0ec566-0ac1-5886-8ac4-d55c6c205eba', '59329be3-2b37-5651-a04f-d26328e55ac9', 'frame', 3, 34.02, 102.06, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":0,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('9749c406-25ae-5489-9bf3-c94e2167e44b', '9b0ec566-0ac1-5886-8ac4-d55c6c205eba', '59329be3-2b37-5651-a04f-d26328e55ac9', 'frame', 4, 362.83, 102.06, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":1,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('15f947a8-cb23-58cd-a2ae-da61929783dd', '9b0ec566-0ac1-5886-8ac4-d55c6c205eba', '59329be3-2b37-5651-a04f-d26328e55ac9', 'frame', 5, 34.02, 281.76, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":2,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('061cf2a5-0704-5f8a-b664-c4cb66500d81', '9b0ec566-0ac1-5886-8ac4-d55c6c205eba', '59329be3-2b37-5651-a04f-d26328e55ac9', 'frame', 6, 362.83, 281.76, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":3,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('14cb808b-2514-5dc2-81e8-3a76cec84854', '9b0ec566-0ac1-5886-8ac4-d55c6c205eba', '59329be3-2b37-5651-a04f-d26328e55ac9', 'swatch', 7, 34.02, 478.48, 147.4, 54.43, '{"name":"Japandi 1","hex":"#e9dfcf"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('3490d7bd-41dc-528f-9482-dd08c981b141', '9b0ec566-0ac1-5886-8ac4-d55c6c205eba', '59329be3-2b37-5651-a04f-d26328e55ac9', 'swatch', 8, 198.43, 478.48, 147.4, 54.43, '{"name":"Japandi 2","hex":"#b9a184"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('315f68ad-d329-592d-864b-c4bce844bb25', '9b0ec566-0ac1-5886-8ac4-d55c6c205eba', '59329be3-2b37-5651-a04f-d26328e55ac9', 'swatch', 9, 362.83, 478.48, 147.4, 54.43, '{"name":"Japandi 3","hex":"#55604a"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('fdcf78d4-f11b-56ea-a90c-94037542c91f', '9b0ec566-0ac1-5886-8ac4-d55c6c205eba', '59329be3-2b37-5651-a04f-d26328e55ac9', 'swatch', 10, 527.24, 478.48, 147.4, 54.43, '{"name":"Japandi 4","hex":"#2c2a25"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_templates (document_id, status, category, style_slugs, room_types)
  VALUES ('9b0ec566-0ac1-5886-8ac4-d55c6c205eba', 'draft', 'living', ARRAY['japandi']::text[], ARRAY['living']::room_type[])
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO canvas_documents (id, project_id, owner_user_id, title, kind)
  VALUES ('26f88983-e9b2-5cdd-a2a0-6735d8f4ce86', NULL, '7a7e11b0-0000-4000-8000-000000000001', 'Living room, Contemporary Indian', 'template')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, props, created_by) VALUES
  ('ae702821-5c6e-56c6-8b69-4caa64a53117', '26f88983-e9b2-5cdd-a2a0-6735d8f4ce86', NULL, 'frame', 1, 0, 0, 595.28, 841.89, '{"name":"Page","clip":true,"fill":"white","artboard":{"preset":"a4","width_mm":210,"height_mm":297}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('f5ee74cb-471a-5cb9-9032-6fbab7560ea5', '26f88983-e9b2-5cdd-a2a0-6735d8f4ce86', 'ae702821-5c6e-56c6-8b69-4caa64a53117', 'text', 2, 35.72, 35.72, 523.84, 50.01, '{"text":"Living room, Contemporary Indian","font":"display","size":"l","colour":"ink","align":"left"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('ac31caa1-6946-5f93-adf4-e325237799e6', '26f88983-e9b2-5cdd-a2a0-6735d8f4ce86', 'ae702821-5c6e-56c6-8b69-4caa64a53117', 'frame', 3, 35.72, 107.16, 252.99, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":0,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('f1f2c090-9f6e-5e24-95ef-8d2449129ea6', '26f88983-e9b2-5cdd-a2a0-6735d8f4ce86', 'ae702821-5c6e-56c6-8b69-4caa64a53117', 'frame', 4, 306.57, 107.16, 252.99, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":1,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('295af177-3240-5a69-9a6f-930a20c7196a', '26f88983-e9b2-5cdd-a2a0-6735d8f4ce86', 'ae702821-5c6e-56c6-8b69-4caa64a53117', 'frame', 5, 35.72, 419.16, 252.99, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":2,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('7ee07f0d-5514-52f7-94af-3b336cfc8574', '26f88983-e9b2-5cdd-a2a0-6735d8f4ce86', 'ae702821-5c6e-56c6-8b69-4caa64a53117', 'frame', 6, 306.57, 419.16, 252.99, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":3,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('d3bb0f60-c89c-5cdd-8ec7-265fb37a7ea9', '26f88983-e9b2-5cdd-a2a0-6735d8f4ce86', 'ae702821-5c6e-56c6-8b69-4caa64a53117', 'swatch', 7, 35.72, 749.02, 117.56, 57.15, '{"name":"Contemporary Indian 1","hex":"#f3eee5"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('9157f722-eef4-5066-a127-1bfcd4fd1718', '26f88983-e9b2-5cdd-a2a0-6735d8f4ce86', 'ae702821-5c6e-56c6-8b69-4caa64a53117', 'swatch', 8, 171.14, 749.02, 117.56, 57.15, '{"name":"Contemporary Indian 2","hex":"#a9825f"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('9ca12788-3e92-5e52-862e-4f70e75fd984', '26f88983-e9b2-5cdd-a2a0-6735d8f4ce86', 'ae702821-5c6e-56c6-8b69-4caa64a53117', 'swatch', 9, 306.57, 749.02, 117.56, 57.15, '{"name":"Contemporary Indian 3","hex":"#c5903f"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('71922825-793b-5325-9373-c532766c540b', '26f88983-e9b2-5cdd-a2a0-6735d8f4ce86', 'ae702821-5c6e-56c6-8b69-4caa64a53117', 'swatch', 10, 442.0, 749.02, 117.56, 57.15, '{"name":"Contemporary Indian 4","hex":"#3b5e58"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_templates (document_id, status, category, style_slugs, room_types)
  VALUES ('26f88983-e9b2-5cdd-a2a0-6735d8f4ce86', 'draft', 'living', ARRAY['contemporary-indian']::text[], ARRAY['living']::room_type[])
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO canvas_documents (id, project_id, owner_user_id, title, kind)
  VALUES ('1c01ac90-b578-5872-80a9-52da1f368faf', NULL, '7a7e11b0-0000-4000-8000-000000000001', 'Master bedroom, quiet Scandinavian', 'template')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, props, created_by) VALUES
  ('69208cb8-3b5b-5944-be6c-f979de0a1d85', '1c01ac90-b578-5872-80a9-52da1f368faf', NULL, 'frame', 1, 0, 0, 595.28, 841.89, '{"name":"Page","clip":true,"fill":"white","artboard":{"preset":"a4","width_mm":210,"height_mm":297}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('3da5c93d-9577-5768-8ea2-dd870785d272', '1c01ac90-b578-5872-80a9-52da1f368faf', '69208cb8-3b5b-5944-be6c-f979de0a1d85', 'text', 2, 35.72, 35.72, 523.84, 50.01, '{"text":"Master bedroom, quiet Scandinavian","font":"display","size":"l","colour":"ink","align":"left"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('ce116248-9dbe-5451-a3ba-c8da8933d49c', '1c01ac90-b578-5872-80a9-52da1f368faf', '69208cb8-3b5b-5944-be6c-f979de0a1d85', 'frame', 3, 35.72, 107.16, 252.99, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":0,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('707668b6-fc0f-5fe6-9bee-0badd8525724', '1c01ac90-b578-5872-80a9-52da1f368faf', '69208cb8-3b5b-5944-be6c-f979de0a1d85', 'frame', 4, 306.57, 107.16, 252.99, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":1,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('1c6e4572-8ff7-526f-ac80-b6ddf14a813a', '1c01ac90-b578-5872-80a9-52da1f368faf', '69208cb8-3b5b-5944-be6c-f979de0a1d85', 'frame', 5, 35.72, 419.16, 523.84, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":2,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('e5789e82-13f3-5d4d-a2ba-9fbbbf50ef73', '1c01ac90-b578-5872-80a9-52da1f368faf', '69208cb8-3b5b-5944-be6c-f979de0a1d85', 'swatch', 6, 35.72, 749.02, 117.56, 57.15, '{"name":"Scandinavian 1","hex":"#ffffff"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('2c275e21-29ef-5d52-af79-43967374e9ee', '1c01ac90-b578-5872-80a9-52da1f368faf', '69208cb8-3b5b-5944-be6c-f979de0a1d85', 'swatch', 7, 171.14, 749.02, 117.56, 57.15, '{"name":"Scandinavian 2","hex":"#d6b98f"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('f841e0ee-6d58-563c-92c3-8f4db12713dc', '1c01ac90-b578-5872-80a9-52da1f368faf', '69208cb8-3b5b-5944-be6c-f979de0a1d85', 'swatch', 8, 306.57, 749.02, 117.56, 57.15, '{"name":"Scandinavian 3","hex":"#6f8fa6"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('dc36a9cf-2441-5bc9-a27a-d3e2f225e0ea', '1c01ac90-b578-5872-80a9-52da1f368faf', '69208cb8-3b5b-5944-be6c-f979de0a1d85', 'swatch', 9, 442.0, 749.02, 117.56, 57.15, '{"name":"Scandinavian 4","hex":"#e8b9a6"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_templates (document_id, status, category, style_slugs, room_types)
  VALUES ('1c01ac90-b578-5872-80a9-52da1f368faf', 'draft', 'bedroom', ARRAY['scandinavian']::text[], ARRAY['master_bedroom']::room_type[])
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO canvas_documents (id, project_id, owner_user_id, title, kind)
  VALUES ('34cd4034-ceb7-5d22-9cea-6d1aa00d368e', NULL, '7a7e11b0-0000-4000-8000-000000000001', 'Kids room, bright and playful', 'template')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, props, created_by) VALUES
  ('963dddc6-c72e-5cac-abc7-2bfc203a70bf', '34cd4034-ceb7-5d22-9cea-6d1aa00d368e', NULL, 'frame', 1, 0, 0, 540.0, 960.01, '{"name":"Page","clip":true,"fill":"white","artboard":{"preset":"r9x16","width_mm":190.5,"height_mm":338.67}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('0915e18a-37fb-508e-ae60-ad2e5db80cfb', '34cd4034-ceb7-5d22-9cea-6d1aa00d368e', '963dddc6-c72e-5cac-abc7-2bfc203a70bf', 'text', 2, 32.4, 32.4, 475.2, 45.36, '{"text":"Kids room, bright and playful","font":"display","size":"l","colour":"ink","align":"left"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('07aa43a3-edc6-5162-b2c9-2302ca263e0d', '34cd4034-ceb7-5d22-9cea-6d1aa00d368e', '963dddc6-c72e-5cac-abc7-2bfc203a70bf', 'frame', 3, 32.4, 97.2, 229.5, 364.98, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":0,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('c2476fa3-b8a0-5f03-8c86-f53047616aa6', '34cd4034-ceb7-5d22-9cea-6d1aa00d368e', '963dddc6-c72e-5cac-abc7-2bfc203a70bf', 'frame', 4, 278.1, 97.2, 229.5, 364.98, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":1,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('13dab809-2120-5226-8126-0f0c2a48dc90', '34cd4034-ceb7-5d22-9cea-6d1aa00d368e', '963dddc6-c72e-5cac-abc7-2bfc203a70bf', 'frame', 5, 32.4, 478.38, 475.2, 364.98, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":2,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('d5c4533f-cfe4-5837-b14c-2191e6dab1e3', '34cd4034-ceb7-5d22-9cea-6d1aa00d368e', '963dddc6-c72e-5cac-abc7-2bfc203a70bf', 'swatch', 6, 32.4, 875.77, 106.65, 51.84, '{"name":"Modern Indian 1","hex":"#f6efe0"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('d1036acd-c449-52d3-ba2a-09a033685078', '34cd4034-ceb7-5d22-9cea-6d1aa00d368e', '963dddc6-c72e-5cac-abc7-2bfc203a70bf', 'swatch', 7, 155.25, 875.77, 106.65, 51.84, '{"name":"Modern Indian 2","hex":"#c2410c"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('9b81d0fc-8773-54a9-ae36-c06399f11be7', '34cd4034-ceb7-5d22-9cea-6d1aa00d368e', '963dddc6-c72e-5cac-abc7-2bfc203a70bf', 'swatch', 8, 278.1, 875.77, 106.65, 51.84, '{"name":"Modern Indian 3","hex":"#0f6b6b"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('faf9e72c-d28b-513e-9382-361a32241a5a', '34cd4034-ceb7-5d22-9cea-6d1aa00d368e', '963dddc6-c72e-5cac-abc7-2bfc203a70bf', 'swatch', 9, 400.95, 875.77, 106.65, 51.84, '{"name":"Modern Indian 4","hex":"#e0a526"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_templates (document_id, status, category, style_slugs, room_types)
  VALUES ('34cd4034-ceb7-5d22-9cea-6d1aa00d368e', 'draft', 'bedroom', ARRAY['modern-indian']::text[], ARRAY['kids_bedroom']::room_type[])
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO canvas_documents (id, project_id, owner_user_id, title, kind)
  VALUES ('2860c1c2-4605-5eb4-a744-eca8fbfa22fa', NULL, '7a7e11b0-0000-4000-8000-000000000001', 'Modular kitchen, Minimal', 'template')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, props, created_by) VALUES
  ('f1b5f3b9-2ce0-5ca3-b82f-e6af3180e8b9', '2860c1c2-4605-5eb4-a744-eca8fbfa22fa', NULL, 'frame', 1, 0, 0, 708.66, 566.93, '{"name":"Page","clip":true,"fill":"white","artboard":{"preset":"cm_25x20","width_mm":250,"height_mm":200}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('86a0604c-cbe3-52c6-a02d-e4b657f7f00c', '2860c1c2-4605-5eb4-a744-eca8fbfa22fa', 'f1b5f3b9-2ce0-5ca3-b82f-e6af3180e8b9', 'text', 2, 34.02, 34.02, 640.62, 47.63, '{"text":"Modular kitchen, Minimal","font":"display","size":"l","colour":"ink","align":"left"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('6213d6f0-354b-5929-8201-6da71745c971', '2860c1c2-4605-5eb4-a744-eca8fbfa22fa', 'f1b5f3b9-2ce0-5ca3-b82f-e6af3180e8b9', 'frame', 3, 34.02, 102.06, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":0,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('0b276809-326e-5770-8577-ba5f77d24327', '2860c1c2-4605-5eb4-a744-eca8fbfa22fa', 'f1b5f3b9-2ce0-5ca3-b82f-e6af3180e8b9', 'frame', 4, 362.83, 102.06, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":1,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('1aaeba34-9cf8-584d-b920-ffbbe0b6ba03', '2860c1c2-4605-5eb4-a744-eca8fbfa22fa', 'f1b5f3b9-2ce0-5ca3-b82f-e6af3180e8b9', 'frame', 5, 34.02, 281.76, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":2,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('fefad85a-3ce2-5fd0-aadf-1164210d92c1', '2860c1c2-4605-5eb4-a744-eca8fbfa22fa', 'f1b5f3b9-2ce0-5ca3-b82f-e6af3180e8b9', 'frame', 6, 362.83, 281.76, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":3,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('1026ce12-47ed-5b8b-988f-95b929cfd0f3', '2860c1c2-4605-5eb4-a744-eca8fbfa22fa', 'f1b5f3b9-2ce0-5ca3-b82f-e6af3180e8b9', 'swatch', 7, 34.02, 478.48, 147.4, 54.43, '{"name":"Minimalist 1","hex":"#fbfbfa"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('df724f0a-45ca-52b7-a256-b4e6312055fd', '2860c1c2-4605-5eb4-a744-eca8fbfa22fa', 'f1b5f3b9-2ce0-5ca3-b82f-e6af3180e8b9', 'swatch', 8, 198.43, 478.48, 147.4, 54.43, '{"name":"Minimalist 2","hex":"#b3b7bb"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('80555dfd-d968-523b-8383-f979642ab0f5', '2860c1c2-4605-5eb4-a744-eca8fbfa22fa', 'f1b5f3b9-2ce0-5ca3-b82f-e6af3180e8b9', 'swatch', 9, 362.83, 478.48, 147.4, 54.43, '{"name":"Minimalist 3","hex":"#6c7075"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('5d6181db-4484-5ee5-8f54-d81fcbfed091', '2860c1c2-4605-5eb4-a744-eca8fbfa22fa', 'f1b5f3b9-2ce0-5ca3-b82f-e6af3180e8b9', 'swatch', 10, 527.24, 478.48, 147.4, 54.43, '{"name":"Minimalist 4","hex":"#26292c"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_templates (document_id, status, category, style_slugs, room_types)
  VALUES ('2860c1c2-4605-5eb4-a744-eca8fbfa22fa', 'draft', 'kitchen', ARRAY['minimal']::text[], ARRAY['kitchen']::room_type[])
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO canvas_documents (id, project_id, owner_user_id, title, kind)
  VALUES ('ffd5f3b8-7b00-5cd9-9244-6f83bd8cd564', NULL, '7a7e11b0-0000-4000-8000-000000000001', 'Pooja corner, Traditional Indian', 'template')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, props, created_by) VALUES
  ('f4713eaa-1b48-529e-9bed-908ba05aee23', 'ffd5f3b8-7b00-5cd9-9244-6f83bd8cd564', NULL, 'frame', 1, 0, 0, 540.0, 960.01, '{"name":"Page","clip":true,"fill":"white","artboard":{"preset":"r9x16","width_mm":190.5,"height_mm":338.67}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('078a3bfd-4364-5f18-8a59-f399bb9120ea', 'ffd5f3b8-7b00-5cd9-9244-6f83bd8cd564', 'f4713eaa-1b48-529e-9bed-908ba05aee23', 'text', 2, 32.4, 32.4, 475.2, 45.36, '{"text":"Pooja corner, Traditional Indian","font":"display","size":"l","colour":"ink","align":"left"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('ef5dad58-4c35-5cab-8186-d6e964cbc4ef', 'ffd5f3b8-7b00-5cd9-9244-6f83bd8cd564', 'f4713eaa-1b48-529e-9bed-908ba05aee23', 'frame', 3, 32.4, 97.2, 475.2, 364.98, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":0,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('4dc275c5-6da0-5b20-a2a5-f324a98b68fe', 'ffd5f3b8-7b00-5cd9-9244-6f83bd8cd564', 'f4713eaa-1b48-529e-9bed-908ba05aee23', 'frame', 4, 32.4, 478.38, 475.2, 364.98, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":1,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('74d70fff-896f-57aa-a31f-5cec15754f06', 'ffd5f3b8-7b00-5cd9-9244-6f83bd8cd564', 'f4713eaa-1b48-529e-9bed-908ba05aee23', 'swatch', 5, 32.4, 875.77, 106.65, 51.84, '{"name":"Traditional Indian 1","hex":"#8e1b1b"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('f516fa19-37d4-5983-86d3-b1de0e9e9f8d', 'ffd5f3b8-7b00-5cd9-9244-6f83bd8cd564', 'f4713eaa-1b48-529e-9bed-908ba05aee23', 'swatch', 6, 155.25, 875.77, 106.65, 51.84, '{"name":"Traditional Indian 2","hex":"#c7922f"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('6bf76d16-b41d-5441-bff2-b595d105f926', 'ffd5f3b8-7b00-5cd9-9244-6f83bd8cd564', 'f4713eaa-1b48-529e-9bed-908ba05aee23', 'swatch', 7, 278.1, 875.77, 106.65, 51.84, '{"name":"Traditional Indian 3","hex":"#1e4d3b"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('ff545dba-dfa6-5ec0-b61a-8c3ab67c12ad', 'ffd5f3b8-7b00-5cd9-9244-6f83bd8cd564', 'f4713eaa-1b48-529e-9bed-908ba05aee23', 'swatch', 8, 400.95, 875.77, 106.65, 51.84, '{"name":"Traditional Indian 4","hex":"#d46a1f"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_templates (document_id, status, category, style_slugs, room_types)
  VALUES ('ffd5f3b8-7b00-5cd9-9244-6f83bd8cd564', 'draft', 'living', ARRAY['traditional-indian']::text[], ARRAY['pooja']::room_type[])
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO canvas_documents (id, project_id, owner_user_id, title, kind)
  VALUES ('c8f252ef-5082-5bb7-b931-87d143cef079', NULL, '7a7e11b0-0000-4000-8000-000000000001', 'Balcony garden, Biophilic', 'template')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, props, created_by) VALUES
  ('8c01dbae-0de0-5604-b1a1-a32e0cb52fc9', 'c8f252ef-5082-5bb7-b931-87d143cef079', NULL, 'frame', 1, 0, 0, 540.0, 960.01, '{"name":"Page","clip":true,"fill":"white","artboard":{"preset":"r9x16","width_mm":190.5,"height_mm":338.67}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('5f174b91-4606-56e7-85ae-034233c2ece1', 'c8f252ef-5082-5bb7-b931-87d143cef079', '8c01dbae-0de0-5604-b1a1-a32e0cb52fc9', 'text', 2, 32.4, 32.4, 475.2, 45.36, '{"text":"Balcony garden, Biophilic","font":"display","size":"l","colour":"ink","align":"left"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('2f10f3ee-4621-5fb8-b0de-a136e0723e90', 'c8f252ef-5082-5bb7-b931-87d143cef079', '8c01dbae-0de0-5604-b1a1-a32e0cb52fc9', 'frame', 3, 32.4, 97.2, 229.5, 364.98, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":0,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('3d9eb3f1-a7d2-5f52-b1a9-54ee4e5e7463', 'c8f252ef-5082-5bb7-b931-87d143cef079', '8c01dbae-0de0-5604-b1a1-a32e0cb52fc9', 'frame', 4, 278.1, 97.2, 229.5, 364.98, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":1,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('9d293e2b-232c-5624-902c-3268e6dcbd1b', 'c8f252ef-5082-5bb7-b931-87d143cef079', '8c01dbae-0de0-5604-b1a1-a32e0cb52fc9', 'frame', 5, 32.4, 478.38, 475.2, 364.98, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":2,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('46c0bf6f-1bfc-5fc3-9fc5-64a70ad27a48', 'c8f252ef-5082-5bb7-b931-87d143cef079', '8c01dbae-0de0-5604-b1a1-a32e0cb52fc9', 'swatch', 6, 32.4, 875.77, 106.65, 51.84, '{"name":"Biophilic 1","hex":"#f1efe6"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('60897318-4e69-5af0-bdf7-8a8685fe1fac', 'c8f252ef-5082-5bb7-b931-87d143cef079', '8c01dbae-0de0-5604-b1a1-a32e0cb52fc9', 'swatch', 7, 155.25, 875.77, 106.65, 51.84, '{"name":"Biophilic 2","hex":"#a9b88f"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('1b966481-95b4-57c0-9085-e4376371e4db', 'c8f252ef-5082-5bb7-b931-87d143cef079', '8c01dbae-0de0-5604-b1a1-a32e0cb52fc9', 'swatch', 8, 278.1, 875.77, 106.65, 51.84, '{"name":"Biophilic 3","hex":"#4f7b4a"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('330607d5-2e43-53f9-ae72-3ed3955e586d', 'c8f252ef-5082-5bb7-b931-87d143cef079', '8c01dbae-0de0-5604-b1a1-a32e0cb52fc9', 'swatch', 9, 400.95, 875.77, 106.65, 51.84, '{"name":"Biophilic 4","hex":"#c8a47e"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_templates (document_id, status, category, style_slugs, room_types)
  VALUES ('c8f252ef-5082-5bb7-b931-87d143cef079', 'draft', 'living', ARRAY['biophilic']::text[], ARRAY['balcony']::room_type[])
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO canvas_documents (id, project_id, owner_user_id, title, kind)
  VALUES ('78869680-e2ea-5bb8-be60-1898f2cc403c', NULL, '7a7e11b0-0000-4000-8000-000000000001', 'Dining room, Mid-century', 'template')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, props, created_by) VALUES
  ('e7965626-396d-5bb9-b3bb-7b9214792316', '78869680-e2ea-5bb8-be60-1898f2cc403c', NULL, 'frame', 1, 0, 0, 708.66, 566.93, '{"name":"Page","clip":true,"fill":"white","artboard":{"preset":"cm_25x20","width_mm":250,"height_mm":200}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('9f99ca8e-f967-5ee7-acaf-bc822d1d2b4e', '78869680-e2ea-5bb8-be60-1898f2cc403c', 'e7965626-396d-5bb9-b3bb-7b9214792316', 'text', 2, 34.02, 34.02, 640.62, 47.63, '{"text":"Dining room, Mid-century","font":"display","size":"l","colour":"ink","align":"left"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('f0bd5645-fc7d-5310-a5da-8a44761e6fc1', '78869680-e2ea-5bb8-be60-1898f2cc403c', 'e7965626-396d-5bb9-b3bb-7b9214792316', 'frame', 3, 34.02, 102.06, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":0,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('6c45608e-890e-5755-9e40-a5ba092136f6', '78869680-e2ea-5bb8-be60-1898f2cc403c', 'e7965626-396d-5bb9-b3bb-7b9214792316', 'frame', 4, 362.83, 102.06, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":1,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('6ad58d2a-bb85-55ca-bc38-976e957b8a5a', '78869680-e2ea-5bb8-be60-1898f2cc403c', 'e7965626-396d-5bb9-b3bb-7b9214792316', 'frame', 5, 34.02, 281.76, 640.62, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":2,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('d766a358-0127-5827-a329-d3444dbd56a1', '78869680-e2ea-5bb8-be60-1898f2cc403c', 'e7965626-396d-5bb9-b3bb-7b9214792316', 'swatch', 6, 34.02, 478.48, 147.4, 54.43, '{"name":"Mid-century Modern 1","hex":"#b8862b"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('99d446ee-1663-5141-89c1-5fd3f7c1800a', '78869680-e2ea-5bb8-be60-1898f2cc403c', 'e7965626-396d-5bb9-b3bb-7b9214792316', 'swatch', 7, 198.43, 478.48, 147.4, 54.43, '{"name":"Mid-century Modern 2","hex":"#7f8a3a"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('6314fedb-97e7-5422-8a52-fa877b441765', '78869680-e2ea-5bb8-be60-1898f2cc403c', 'e7965626-396d-5bb9-b3bb-7b9214792316', 'swatch', 8, 362.83, 478.48, 147.4, 54.43, '{"name":"Mid-century Modern 3","hex":"#2d6f8e"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('131ca1f4-d9a2-547c-a94f-e496828219a2', '78869680-e2ea-5bb8-be60-1898f2cc403c', 'e7965626-396d-5bb9-b3bb-7b9214792316', 'swatch', 9, 527.24, 478.48, 147.4, 54.43, '{"name":"Mid-century Modern 4","hex":"#5b3a22"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_templates (document_id, status, category, style_slugs, room_types)
  VALUES ('78869680-e2ea-5bb8-be60-1898f2cc403c', 'draft', 'dining', ARRAY['mid-century-modern']::text[], ARRAY['dining']::room_type[])
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO canvas_documents (id, project_id, owner_user_id, title, kind)
  VALUES ('757a89c6-731f-5253-a981-b45a3b188f56', NULL, '7a7e11b0-0000-4000-8000-000000000001', 'Study and home office, Industrial', 'template')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, props, created_by) VALUES
  ('a9a1586d-2dff-5f4b-a4a6-d402aa0a122b', '757a89c6-731f-5253-a981-b45a3b188f56', NULL, 'frame', 1, 0, 0, 595.28, 841.89, '{"name":"Page","clip":true,"fill":"white","artboard":{"preset":"a4","width_mm":210,"height_mm":297}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('8564c533-df50-5eb8-b527-f55068b368c1', '757a89c6-731f-5253-a981-b45a3b188f56', 'a9a1586d-2dff-5f4b-a4a6-d402aa0a122b', 'text', 2, 35.72, 35.72, 523.84, 50.01, '{"text":"Study and home office, Industrial","font":"display","size":"l","colour":"ink","align":"left"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('631fe385-daa6-5b55-93c3-02edd9ae03b0', '757a89c6-731f-5253-a981-b45a3b188f56', 'a9a1586d-2dff-5f4b-a4a6-d402aa0a122b', 'frame', 3, 35.72, 107.16, 252.99, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":0,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('ac4de8d1-b20e-52e5-a6ea-b1eea4cefae6', '757a89c6-731f-5253-a981-b45a3b188f56', 'a9a1586d-2dff-5f4b-a4a6-d402aa0a122b', 'frame', 4, 306.57, 107.16, 252.99, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":1,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('bb02348c-04ac-54de-ad9b-f11492218c22', '757a89c6-731f-5253-a981-b45a3b188f56', 'a9a1586d-2dff-5f4b-a4a6-d402aa0a122b', 'frame', 5, 35.72, 419.16, 523.84, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":2,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('e6939501-93b1-51a9-9bc8-ad2828ea0f2f', '757a89c6-731f-5253-a981-b45a3b188f56', 'a9a1586d-2dff-5f4b-a4a6-d402aa0a122b', 'swatch', 6, 35.72, 749.02, 117.56, 57.15, '{"name":"Industrial 1","hex":"#b9b3a9"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('eca3efe6-e50b-5d98-ad13-ba549dda1b84', '757a89c6-731f-5253-a981-b45a3b188f56', 'a9a1586d-2dff-5f4b-a4a6-d402aa0a122b', 'swatch', 7, 171.14, 749.02, 117.56, 57.15, '{"name":"Industrial 2","hex":"#3e4246"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('d4f4a107-c96b-5e28-b26c-aab14e1de8e5', '757a89c6-731f-5253-a981-b45a3b188f56', 'a9a1586d-2dff-5f4b-a4a6-d402aa0a122b', 'swatch', 8, 306.57, 749.02, 117.56, 57.15, '{"name":"Industrial 3","hex":"#1c1c1c"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('79144c48-c531-58f0-a5cf-14603e875e3f', '757a89c6-731f-5253-a981-b45a3b188f56', 'a9a1586d-2dff-5f4b-a4a6-d402aa0a122b', 'swatch', 9, 442.0, 749.02, 117.56, 57.15, '{"name":"Industrial 4","hex":"#8c4f2f"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_templates (document_id, status, category, style_slugs, room_types)
  VALUES ('757a89c6-731f-5253-a981-b45a3b188f56', 'draft', 'home_office', ARRAY['industrial']::text[], ARRAY['study']::room_type[])
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO canvas_documents (id, project_id, owner_user_id, title, kind)
  VALUES ('ac055738-5830-5516-ae67-edea3e6697f6', NULL, '7a7e11b0-0000-4000-8000-000000000001', 'Bathroom, spa calm', 'template')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, props, created_by) VALUES
  ('9c1cc2c7-259f-5bba-8478-a27629d5c69b', 'ac055738-5830-5516-ae67-edea3e6697f6', NULL, 'frame', 1, 0, 0, 595.28, 841.89, '{"name":"Page","clip":true,"fill":"white","artboard":{"preset":"a4","width_mm":210,"height_mm":297}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('bcc1eaf7-f8f4-5b94-9a4f-d9f71ca362e6', 'ac055738-5830-5516-ae67-edea3e6697f6', '9c1cc2c7-259f-5bba-8478-a27629d5c69b', 'text', 2, 35.72, 35.72, 523.84, 50.01, '{"text":"Bathroom, spa calm","font":"display","size":"l","colour":"ink","align":"left"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('03cc2b27-6948-5e6c-9924-2f608be33521', 'ac055738-5830-5516-ae67-edea3e6697f6', '9c1cc2c7-259f-5bba-8478-a27629d5c69b', 'frame', 3, 35.72, 107.16, 252.99, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":0,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('a8b8877e-428f-5269-818e-a53d9a66fd1a', 'ac055738-5830-5516-ae67-edea3e6697f6', '9c1cc2c7-259f-5bba-8478-a27629d5c69b', 'frame', 4, 306.57, 107.16, 252.99, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":1,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('338f90d0-51ee-588b-b322-f4ac7bb08393', 'ac055738-5830-5516-ae67-edea3e6697f6', '9c1cc2c7-259f-5bba-8478-a27629d5c69b', 'frame', 5, 35.72, 419.16, 523.84, 294.14, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":2,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('6f9c0000-8731-543c-b858-24b4eedaae5e', 'ac055738-5830-5516-ae67-edea3e6697f6', '9c1cc2c7-259f-5bba-8478-a27629d5c69b', 'swatch', 6, 35.72, 749.02, 90.48, 57.15, '{"name":"Japandi 1","hex":"#e9dfcf"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('d9afc867-5923-523b-9a01-287840e090f5', 'ac055738-5830-5516-ae67-edea3e6697f6', '9c1cc2c7-259f-5bba-8478-a27629d5c69b', 'swatch', 7, 144.06, 749.02, 90.48, 57.15, '{"name":"Japandi 2","hex":"#b9a184"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('86b8973f-3c87-5a88-9f2b-e1944c56767f', 'ac055738-5830-5516-ae67-edea3e6697f6', '9c1cc2c7-259f-5bba-8478-a27629d5c69b', 'swatch', 8, 252.4, 749.02, 90.48, 57.15, '{"name":"Japandi 3","hex":"#55604a"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('4ab1a435-a299-566b-848b-918072695ab5', 'ac055738-5830-5516-ae67-edea3e6697f6', '9c1cc2c7-259f-5bba-8478-a27629d5c69b', 'swatch', 9, 360.74, 749.02, 90.48, 57.15, '{"name":"Japandi 4","hex":"#2c2a25"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('2515d9ee-8ec6-527c-827b-7f4365633c04', 'ac055738-5830-5516-ae67-edea3e6697f6', '9c1cc2c7-259f-5bba-8478-a27629d5c69b', 'swatch', 10, 469.08, 749.02, 90.48, 57.15, '{"name":"Japandi 5","hex":"#fbfbfa"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_templates (document_id, status, category, style_slugs, room_types)
  VALUES ('ac055738-5830-5516-ae67-edea3e6697f6', 'draft', 'bathroom', ARRAY['japandi', 'minimal']::text[], ARRAY['bathroom']::room_type[])
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO canvas_documents (id, project_id, owner_user_id, title, kind)
  VALUES ('e130a38f-5240-53c3-9fa8-828384481e06', NULL, '7a7e11b0-0000-4000-8000-000000000001', 'Foyer, Art Deco welcome', 'template')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, props, created_by) VALUES
  ('2948eb4b-680b-5dce-b926-259eabfa5921', 'e130a38f-5240-53c3-9fa8-828384481e06', NULL, 'frame', 1, 0, 0, 540.0, 960.01, '{"name":"Page","clip":true,"fill":"white","artboard":{"preset":"r9x16","width_mm":190.5,"height_mm":338.67}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('3711f7c6-71fd-5ff5-9a13-3ba002646236', 'e130a38f-5240-53c3-9fa8-828384481e06', '2948eb4b-680b-5dce-b926-259eabfa5921', 'text', 2, 32.4, 32.4, 475.2, 45.36, '{"text":"Foyer, Art Deco welcome","font":"display","size":"l","colour":"ink","align":"left"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('be4a488d-bd42-556f-831c-5c2cbac4bc99', 'e130a38f-5240-53c3-9fa8-828384481e06', '2948eb4b-680b-5dce-b926-259eabfa5921', 'frame', 3, 32.4, 97.2, 475.2, 364.98, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":0,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('cf2a54a0-a62c-5ccb-910a-d5372111149c', 'e130a38f-5240-53c3-9fa8-828384481e06', '2948eb4b-680b-5dce-b926-259eabfa5921', 'frame', 4, 32.4, 478.38, 475.2, 364.98, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":1,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('e8e696c6-c44a-5faa-bf58-cf6c548e75a4', 'e130a38f-5240-53c3-9fa8-828384481e06', '2948eb4b-680b-5dce-b926-259eabfa5921', 'swatch', 5, 32.4, 875.77, 106.65, 51.84, '{"name":"Art Deco 1","hex":"#0f3d3a"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('a47a801b-52b3-5ac0-91cd-76460dd9f93e', 'e130a38f-5240-53c3-9fa8-828384481e06', '2948eb4b-680b-5dce-b926-259eabfa5921', 'swatch', 6, 155.25, 875.77, 106.65, 51.84, '{"name":"Art Deco 2","hex":"#c9a24a"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('42e97b73-dc06-5aa5-89fa-42008080f996', 'e130a38f-5240-53c3-9fa8-828384481e06', '2948eb4b-680b-5dce-b926-259eabfa5921', 'swatch', 7, 278.1, 875.77, 106.65, 51.84, '{"name":"Art Deco 3","hex":"#7a1f3d"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('a9a63ec0-c141-5005-b116-59e404100d7a', 'e130a38f-5240-53c3-9fa8-828384481e06', '2948eb4b-680b-5dce-b926-259eabfa5921', 'swatch', 8, 400.95, 875.77, 106.65, 51.84, '{"name":"Art Deco 4","hex":"#111111"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_templates (document_id, status, category, style_slugs, room_types)
  VALUES ('e130a38f-5240-53c3-9fa8-828384481e06', 'draft', 'living', ARRAY['art-deco']::text[], ARRAY['foyer']::room_type[])
ON CONFLICT (document_id) DO NOTHING;

INSERT INTO canvas_documents (id, project_id, owner_user_id, title, kind)
  VALUES ('e8f972e8-9135-5344-aaca-760b943dd054', NULL, '7a7e11b0-0000-4000-8000-000000000001', 'Whole home, Transitional', 'template')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, props, created_by) VALUES
  ('9fbd4fea-f844-58af-9529-0e76c0d52f41', 'e8f972e8-9135-5344-aaca-760b943dd054', NULL, 'frame', 1, 0, 0, 708.66, 566.93, '{"name":"Page","clip":true,"fill":"white","artboard":{"preset":"cm_25x20","width_mm":250,"height_mm":200}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('5d6b271e-fe2f-5914-932c-71a1a4a1d4e1', 'e8f972e8-9135-5344-aaca-760b943dd054', '9fbd4fea-f844-58af-9529-0e76c0d52f41', 'text', 2, 34.02, 34.02, 640.62, 47.63, '{"text":"Whole home, Transitional","font":"display","size":"l","colour":"ink","align":"left"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('d520088b-f556-548a-afb4-cda03e9f8077', 'e8f972e8-9135-5344-aaca-760b943dd054', '9fbd4fea-f844-58af-9529-0e76c0d52f41', 'frame', 3, 34.02, 102.06, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":0,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('4b7f1ef7-d553-548f-acde-b7bb86dc446e', 'e8f972e8-9135-5344-aaca-760b943dd054', '9fbd4fea-f844-58af-9529-0e76c0d52f41', 'frame', 4, 362.83, 102.06, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":1,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('41eb2499-ee9a-5138-ba9b-20d0dcd4c339', 'e8f972e8-9135-5344-aaca-760b943dd054', '9fbd4fea-f844-58af-9529-0e76c0d52f41', 'frame', 5, 34.02, 281.76, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":2,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('04e23c67-8cc0-5cc1-b7ad-dd66dc7b20da', 'e8f972e8-9135-5344-aaca-760b943dd054', '9fbd4fea-f844-58af-9529-0e76c0d52f41', 'frame', 6, 362.83, 281.76, 311.81, 162.69, '{"name":"Add a photo","clip":true,"fill":"sand","slot":{"kind_hint":"image","order":3,"placeholder":true}}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('9a26897b-91b9-5b64-b639-cd092b61d7c0', 'e8f972e8-9135-5344-aaca-760b943dd054', '9fbd4fea-f844-58af-9529-0e76c0d52f41', 'swatch', 7, 34.02, 478.48, 147.4, 54.43, '{"name":"Transitional 1","hex":"#efe7da"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('a3d95c26-bbf2-5f03-886d-f80e8194b127', 'e8f972e8-9135-5344-aaca-760b943dd054', '9fbd4fea-f844-58af-9529-0e76c0d52f41', 'swatch', 8, 198.43, 478.48, 147.4, 54.43, '{"name":"Transitional 2","hex":"#c8b8a2"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('daf99db1-b6d6-5ef6-80c5-242f8973f250', 'e8f972e8-9135-5344-aaca-760b943dd054', '9fbd4fea-f844-58af-9529-0e76c0d52f41', 'swatch', 9, 362.83, 478.48, 147.4, 54.43, '{"name":"Transitional 3","hex":"#8f9ea8"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001'),
  ('f49b2cb2-cf1c-5d1f-ba14-02548ceae268', 'e8f972e8-9135-5344-aaca-760b943dd054', '9fbd4fea-f844-58af-9529-0e76c0d52f41', 'swatch', 10, 527.24, 478.48, 147.4, 54.43, '{"name":"Transitional 4","hex":"#5c4f45"}'::jsonb, '7a7e11b0-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;
INSERT INTO canvas_templates (document_id, status, category, style_slugs, room_types)
  VALUES ('e8f972e8-9135-5344-aaca-760b943dd054', 'draft', 'full_home', ARRAY['transitional']::text[], ARRAY['living', 'dining', 'master_bedroom']::room_type[])
ON CONFLICT (document_id) DO NOTHING;

