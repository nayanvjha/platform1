/**
 * AI-12 FR-10: a made picture (`o`, an `ai_run_outputs` row) whose version the member deleted is gone
 * from the results and the history too, unless a branch of it is still in the design.
 */
export const OUTPUT_NOT_DELETED = `(
  NOT EXISTS (SELECT 1 FROM redesign_versions gone
               WHERE gone.run_id = o.run_id AND gone.file_id = o.file_id AND gone.deleted_at IS NOT NULL)
  OR EXISTS (SELECT 1 FROM redesign_versions live
              WHERE live.run_id = o.run_id AND live.file_id = o.file_id AND live.deleted_at IS NULL))`;
