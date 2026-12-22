-- 0305 the professional's GSTIN on their quote details (INT-04). Additive only.
-- Also: the 0142 freeze lets the deletion job empty (never change) the printed business details of
-- an erased professional's sent versions, so account erasure can remove the professional's address, phone, email and GSTIN.
--
-- A quote may charge GST only for a registered supplier, and a GST quote prints the number; 0142
-- kept the state code alone, which cannot say whether the supplier is registered. Format is checked
-- in code and here; correctness of the number and of tax rates stays the professional's.
-- Erased with the profile row (deletion job). Rollback: a later migration drops the column and
-- restores the 0142 body of the function.

ALTER TABLE pro_quote_profiles
  ADD COLUMN gstin text,
  ADD CONSTRAINT pro_quote_profiles_gstin_ck CHECK (
    gstin IS NULL OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');

CREATE OR REPLACE FUNCTION project_estimates_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' AND EXISTS (SELECT 1 FROM projects p WHERE p.id = OLD.project_id) THEN
      RAISE EXCEPTION 'project_estimates_frozen: a sent estimate is never deleted'
        USING ERRCODE = 'check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'draft' AND (
       NEW.project_id IS DISTINCT FROM OLD.project_id OR NEW.version IS DISTINCT FROM OLD.version
    OR NEW.payment_terms IS DISTINCT FROM OLD.payment_terms OR NEW.change_reason IS DISTINCT FROM OLD.change_reason
    OR NEW.gst_mode IS DISTINCT FROM OLD.gst_mode OR NEW.gst_rate_percent IS DISTINCT FROM OLD.gst_rate_percent
    OR NEW.subtotal_paise IS DISTINCT FROM OLD.subtotal_paise OR NEW.gst_paise IS DISTINCT FROM OLD.gst_paise
    OR NEW.total_paise IS DISTINCT FROM OLD.total_paise
    OR (NEW.pricing_version, NEW.supplier_state_code, NEW.place_of_supply_state_code, NEW.document_discount,
        NEW.discount_paise, NEW.round_to_rupee, NEW.round_off_paise, NEW.cgst_paise, NEW.sgst_paise,
        NEW.igst_paise, NEW.quote_number, NEW.valid_until)
       IS DISTINCT FROM
       (OLD.pricing_version, OLD.supplier_state_code, OLD.place_of_supply_state_code, OLD.document_discount,
        OLD.discount_paise, OLD.round_to_rupee, OLD.round_off_paise, OLD.cgst_paise, OLD.sgst_paise,
        OLD.igst_paise, OLD.quote_number, OLD.valid_until)
    -- Account erasure may empty the printed business details, and nothing else: only the deletion
    -- job's role, only once the professional is erased. They can never be rewritten or refilled.
    OR (NEW.business_snapshot IS DISTINCT FROM OLD.business_snapshot AND NOT (
          NEW.business_snapshot IS NULL
      AND pg_has_role(current_user, 'tatva_worker', 'MEMBER')
      AND EXISTS (SELECT 1 FROM projects p JOIN professionals pr ON pr.id = p.professional_id
                   WHERE p.id = OLD.project_id AND pr.deleted_at IS NOT NULL)))) THEN
    RAISE EXCEPTION 'project_estimates_frozen: a sent estimate is never edited'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
