-- 0405 (HZ-03, TATVA-MVP-EXPERIENCE). Additive only.
--
-- 0402 clears the old staff decision when the value of a claim changes. A refused claim sent again
-- with the same words, or a waiting one that gets the document staff asked for, kept the old
-- decision: it waited with "decided on" and a refusal reason. The member side may not write those
-- columns (0214, FR-2), so the database clears them here as well.
--
-- Staff decisions are untouched: they change neither the resubmit counter nor the evidence. Neither
-- is a file purge, which only empties the evidence.
-- Older api builds are unaffected. Rollback (forward-only migrator): a later migration drops it.

CREATE TRIGGER professional_claims_clear_on_resend
  BEFORE UPDATE ON professional_claims
  FOR EACH ROW WHEN (
    NEW.state IN ('submitted', 'self_declared') AND (
      (OLD.state = 'rejected' AND (NEW.resubmit_count <> OLD.resubmit_count
                                   OR NEW.resubmit_since IS DISTINCT FROM OLD.resubmit_since))
      OR (OLD.state = 'submitted' AND NEW.evidence_file_id IS NOT NULL
          AND NEW.evidence_file_id IS DISTINCT FROM OLD.evidence_file_id)))
  EXECUTE FUNCTION professional_claims_clear_decision();
