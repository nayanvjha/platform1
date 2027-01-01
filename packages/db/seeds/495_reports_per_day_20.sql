-- Seed 495 (PT-10 FR-10): a member may send 20 reports a day. Seed 001 wrote 10 before the limit was
-- decided and never overwrites a stored setting, so this moves the old default on. A setting staff
-- have saved keeps their number, whatever it is, however often the seeds run.
-- Undo: set `reports_per_day` back in the console (Settings, `limits.safety`).
UPDATE settings
   SET value = jsonb_set(value, '{reports_per_day}', '20')
 WHERE key = 'limits.safety'
   AND value->>'reports_per_day' = '10'
   AND updated_by_staff_id IS NULL;
