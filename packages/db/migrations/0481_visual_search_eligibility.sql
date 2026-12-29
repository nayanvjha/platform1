-- 0481 (PT-07 part 3, 29 Dec 2026): which pictures "Find this look" may index or return, and the
-- removal of a vector when its picture stops being one of them (AC-6).
--
-- `visual_search_eligible` is the one rule, read by the API and the worker: a library design that
-- `library_designs_eligible` shows a member today, under a licence with allowed_ai_features, in an
-- active Studio category, with a display derivative. Professionals' portfolio photos are not in it.
-- The view only says what could be used: nothing is indexed, library pictures included, until counsel
-- records D-SMC-11 and the founder records D-VD-02.
--
-- The triggers delete a picture's vector in the same transaction that removes, withdraws,
-- un-licenses or blocks it. They do nothing while `file_embeddings` does not exist (a database
-- without pgvector, 0281), so no library or file write can fail on their account. A licence or
-- asset that lapses only because its date passes fires no trigger: every read joins the view, and
-- the worker's backfill prunes what the view no longer shows.
--
-- Additive only; older builds never read the view.

CREATE VIEW visual_search_eligible AS
SELECT le.design_id, le.file_id, le.room_type, f.variants ->> 'display' AS display_key
  FROM library_designs_eligible le
  JOIN content_licences l ON l.id = le.licence_id AND l.allowed_ai_features
  JOIN studio_categories c ON c.id = le.category_id AND c.status = 'active'
  JOIN files f ON f.id = le.file_id AND f.variants ? 'display';

GRANT SELECT ON visual_search_eligible TO tatva_app, tatva_worker;

-- SECURITY DEFINER: the roles that change these rows have no DELETE on file_embeddings.
CREATE FUNCTION visual_search_forget(p_file uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF p_file IS NULL OR to_regclass('public.file_embeddings') IS NULL THEN
    RETURN;
  END IF;
  EXECUTE 'DELETE FROM public.file_embeddings fe
            WHERE fe.file_id = $1
              AND NOT EXISTS (SELECT 1 FROM public.visual_search_eligible v WHERE v.file_id = $1)'
    USING p_file;
END $$;
REVOKE ALL ON FUNCTION visual_search_forget(uuid) FROM PUBLIC;

CREATE FUNCTION visual_search_source_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'files' THEN
    PERFORM visual_search_forget(OLD.id);
  ELSIF TG_TABLE_NAME = 'content_licences' THEN
    PERFORM visual_search_forget(a.file_id) FROM library_assets a WHERE a.licence_id = OLD.id;
  ELSE
    -- library_assets and studio_designs both carry file_id.
    PERFORM visual_search_forget(OLD.file_id);
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER library_assets_visual_search AFTER UPDATE OR DELETE ON library_assets
  FOR EACH ROW EXECUTE FUNCTION visual_search_source_changed();
CREATE TRIGGER studio_designs_visual_search
  AFTER UPDATE OF status, file_id, category_id, published_at OR DELETE ON studio_designs
  FOR EACH ROW EXECUTE FUNCTION visual_search_source_changed();
CREATE TRIGGER content_licences_visual_search AFTER UPDATE OF expires_at ON content_licences
  FOR EACH ROW EXECUTE FUNCTION visual_search_source_changed();
CREATE TRIGGER files_visual_search
  AFTER UPDATE OF deleted_at, scan_status, moderation_status, variants ON files
  FOR EACH ROW WHEN (OLD.purpose = 'library_asset')
  EXECUTE FUNCTION visual_search_source_changed();
