-- 0478 Every call to an AI provider account that has a credit. Additive.
--
-- * One row a call. It is written before the call with the most that call can cost, and gets the real
--   cost afterwards. A call whose cost never came back keeps the full amount, so what is counted is
--   never below what was spent.
-- * Numbers and ids only: never a request, an answer or a picture.
-- * No firm's work is paid from a credit (it is refused before this), so there is no firm here. The
--   row stays when a person or a run goes, without them: the money was spent.
--
-- Rollback (forward-only migrator): a later migration drops the function and the table.

CREATE TABLE ai_credit_calls (
  id          uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  account     text          NOT NULL,
  capability  ai_capability NOT NULL,
  model_id    text          NOT NULL,
  run_id      uuid          REFERENCES ai_runs(id) ON DELETE SET NULL,
  user_id     uuid          REFERENCES users(id) ON DELETE SET NULL,
  project     text,
  pictures    smallint      NOT NULL DEFAULT 0,
  held_paise  integer       NOT NULL,
  cost_paise  integer,
  tokens_in   integer       NOT NULL DEFAULT 0,
  tokens_out  integer       NOT NULL DEFAULT 0,
  created_at  timestamptz   NOT NULL DEFAULT now(),
  settled_at  timestamptz,
  CONSTRAINT ai_credit_calls_money_ck   CHECK (held_paise >= 0 AND cost_paise >= 0),
  CONSTRAINT ai_credit_calls_settled_ck CHECK ((cost_paise IS NULL) = (settled_at IS NULL)),
  CONSTRAINT ai_credit_calls_project_ck CHECK (char_length(project) <= 80)
);
CREATE INDEX ai_credit_calls_account_idx ON ai_credit_calls (account, created_at);
CREATE INDEX ai_credit_calls_user_idx ON ai_credit_calls (user_id);
CREATE INDEX ai_credit_calls_run_idx ON ai_credit_calls (run_id);

GRANT SELECT, INSERT, UPDATE ON ai_credit_calls TO tatva_app, tatva_ai, tatva_worker;
GRANT SELECT ON ai_credit_calls TO tatva_admin;

-- The AI login may not write a notice, so telling staff is a function of its own. Once for each
-- account, start and share.
CREATE FUNCTION tatva_tell_staff_of_credit(account text, since timestamptz, pct integer) RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO notifications (staff_id, event_code, event_group, priority, title, body, deep_link, dedupe_key)
  SELECT s.id, 'NTF-63', 'ops',
         (CASE WHEN pct >= 90 THEN 'high' ELSE 'normal' END)::notification_priority,
         CASE WHEN pct >= 100 THEN 'Tatva AI credit is used up' ELSE format('%s%% of a Tatva AI credit is used', pct) END,
         CASE WHEN pct >= 100
              THEN format('The credit on %s has too little left for another call. The built-in tools answer instead, and nothing more is spent.', account)
              ELSE format('The credit on %s has passed %s%%. It is not topped up.', account, pct) END,
         '/ai/budgets', format('ai_credit:%s:%s:%s', account, extract(epoch FROM since)::bigint, pct)
    FROM staff s
   WHERE s.status = 'active' AND s.role IN ('ops', 'super_admin')
  ON CONFLICT DO NOTHING
$$;
REVOKE ALL ON FUNCTION tatva_tell_staff_of_credit(text, timestamptz, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION tatva_tell_staff_of_credit(text, timestamptz, integer) TO tatva_app, tatva_ai, tatva_worker;
