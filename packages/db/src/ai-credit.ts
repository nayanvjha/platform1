import {
  AI_CREDIT_ALERTS,
  AiCreditsSetting,
  CREDIT_ONLY,
  type AiCapability,
  type AiCreditRefusal,
} from '@tatva/contracts';
import type { Sql, TransactionSql } from 'postgres';

/** The setting as it stands now. A row that cannot be read stops the call: money is never guessed. */
export async function readAiCredits(sql: Sql): Promise<AiCreditsSetting> {
  const [row] = await sql<
    { value: unknown }[]
  >`SELECT value FROM settings WHERE key = 'ai.credits'`;
  if (!row) return { testers: [], accounts: {} };
  return AiCreditsSetting.parse(typeof row.value === 'string' ? JSON.parse(row.value) : row.value);
}

/** What was spent on an account from a moment on; a call without a cost counts at its most. */
const spentOn = (tx: Sql | TransactionSql, account: string, from: string, person: string | null) =>
  tx<{ all: string; done: string; person: string }[]>`
    SELECT coalesce(sum(coalesce(cost_paise, held_paise)), 0)::text AS "all",
           coalesce(sum(cost_paise), 0)::text AS done,
           coalesce(sum(coalesce(cost_paise, held_paise)) FILTER (WHERE user_id = ${person}::uuid), 0)::text AS person
      FROM ai_credit_calls WHERE account = ${account} AND created_at >= ${from}::timestamptz`;

/**
 * The credit of each AI provider account, for the API and the worker alike (`CreditDesk` of
 * @tatva/ai). The sum is read and the hold written under one lock for the account, so that two calls
 * at once, on any server, cannot both take the last rupee.
 */
export function creditDesk(sql: Sql, now: () => Date = () => new Date()) {
  return {
    async hold(call: {
      account: string;
      capability: AiCapability;
      model_id: string;
      most_paise: number;
      payer:
        { userId: string; runId?: string | undefined; project?: string | undefined } | undefined;
    }): Promise<{ id: string } | { refused: AiCreditRefusal } | null> {
      const { testers, accounts } = await readAiCredits(sql);
      const credit = accounts[call.account];
      if (!credit) return CREDIT_ONLY.has(call.capability) ? { refused: 'credit_off' } : null;
      const at = now().getTime();
      if (at < Date.parse(credit.from)) return { refused: 'credit_not_started' };
      if (at >= Date.parse(credit.until)) return { refused: 'credit_ended' };
      const { payer } = call;
      if (credit.who === 'testers' && !(payer && testers.includes(payer.userId)))
        return { refused: 'credit_tester' };
      const most = Math.ceil(call.most_paise * (1 + credit.tax_pct / 100));
      return sql.begin(async (tx) => {
        await tx`SELECT pg_advisory_xact_lock(hashtext(${`ai_credit:${call.account}`}))`;
        const [spent] = await spentOn(tx, call.account, credit.from, payer?.userId ?? null);
        if (Number(spent!.all) + most > credit.paise) {
          // Not only for now, while other calls hold their part: too little is left for one more.
          if (Number(spent!.done) + most > credit.paise)
            await tx`SELECT tatva_tell_staff_of_credit(${call.account}, ${credit.from}::timestamptz, 100)`;
          return { refused: 'credit_spent' as const };
        }
        if (
          payer &&
          credit.person_paise !== null &&
          Number(spent!.person) + most > credit.person_paise
        )
          return { refused: 'credit_person' as const };
        const [row] = await tx<{ id: string }[]>`
          INSERT INTO ai_credit_calls (account, capability, model_id, run_id, user_id, project, held_paise)
          VALUES (${call.account}, ${call.capability}::ai_capability, ${call.model_id},
                  ${payer?.runId ?? null}, ${payer?.userId ?? null}, ${payer?.project ?? null}, ${most})
          RETURNING id`;
        return { id: row!.id };
      });
    },

    async settle(
      id: string,
      account: string,
      f: { cost_paise: number; tokens_in: number; tokens_out: number; pictures: number },
    ): Promise<void> {
      const credit = (await readAiCredits(sql)).accounts[account];
      const cost = Math.ceil(f.cost_paise * (1 + (credit?.tax_pct ?? 0) / 100));
      await sql`
        UPDATE ai_credit_calls
           SET cost_paise = ${cost}, tokens_in = ${f.tokens_in}, tokens_out = ${f.tokens_out},
               pictures = ${f.pictures}, settled_at = now()
         WHERE id = ${id} AND settled_at IS NULL`;
      if (!credit?.paise) return;
      const [spent] = await spentOn(sql, account, credit.from, null);
      const pct = (100 * Number(spent!.all)) / credit.paise;
      for (const step of AI_CREDIT_ALERTS)
        if (pct >= step)
          await sql`SELECT tatva_tell_staff_of_credit(${account}, ${credit.from}::timestamptz, ${step}::int)`;
    },
  };
}
