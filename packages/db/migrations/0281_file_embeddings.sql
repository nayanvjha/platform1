-- 0281 (PT-07 part 2, TATVA-MVP-EXPERIENCE, 20 Dec 2026): the image embedding index behind "Find this
-- look". One row per photo and model: the photo's file, the model that produced the vector, and a
-- 512 number vector (OpenCLIP ViT-B/32, decision D-PT07-T1).
--
-- Guarded on purpose. This migration never runs CREATE EXTENSION. It creates the table and its HNSW
-- index (cosine distance) only when the `vector` extension is already installed, and does nothing
-- otherwise, so a database without pgvector (production today) migrates cleanly. The extension is
-- enabled by hand per environment (staging first), then the same DDL is re-run by the staging
-- script. The API answers 503 `index_not_ready` while the table is missing (FR-8).
--
-- Additive only; older api and worker builds never read this table. Nothing writes to it until
-- D-VD-02 and D-SMC-11 are recorded and the switch `mvx_visual_search` is on.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
    RAISE NOTICE '0281: pgvector is not installed, file_embeddings not created';
    RETURN;
  END IF;

  EXECUTE $ddl$
    CREATE TABLE IF NOT EXISTS file_embeddings (
      file_id    uuid         NOT NULL REFERENCES files(id) ON DELETE CASCADE,
      model      text         NOT NULL,
      embedding  vector(512)  NOT NULL,
      created_at timestamptz  NOT NULL DEFAULT now(),
      PRIMARY KEY (file_id, model)
    )$ddl$;
  EXECUTE 'CREATE INDEX IF NOT EXISTS file_embeddings_hnsw_idx
             ON file_embeddings USING hnsw (embedding vector_cosine_ops)';
  EXECUTE 'GRANT SELECT ON file_embeddings TO tatva_app';
  EXECUTE 'GRANT SELECT, INSERT, DELETE ON file_embeddings TO tatva_worker';
END
$$;
