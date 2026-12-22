-- 0303 leads pipeline, part 3 (HZ-10). Grants only.
--
-- The public card reads the 90 day median from `professional_metrics` while `mvx_pro_pipeline` is
-- on, and `professionals` keeps the all-time figure, so switching off restores it at once.
-- The worker records the stage moves the facts make (`lead_stage_events`, actor `system`).
--
-- Rollback (forward-only migrator): switch `mvx_pro_pipeline` off; the grants are then unused.

GRANT SELECT ON professional_metrics TO tatva_app;
GRANT INSERT ON lead_stage_events TO tatva_worker;
