import { randomUUID } from 'node:crypto';
import {
  CONFIRMED_STAGE_MISSING,
  milestoneIssues,
  resolveMilestones,
  unstagedPaise,
  type EstimateMilestoneInput,
  type MilestoneBasis,
  type PricedMilestone,
} from '@tatva/contracts';
import { screenText } from '@tatva/core';
import { sql, type SQL } from 'drizzle-orm';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import type { Runner } from '../conversations/conversation-views';
import { loadEstimateMilestones } from './project-record.views';

/**
 * Scenario 2 W4.04 agreed milestones, the estimate side: the milestones a professional proposes in a
 * draft, frozen with their version once sent (0116 trigger), and copied into the agreed timeline in
 * the transaction that accepts the version. Called by `ProjectRecordService`; the milestone routes
 * live in `ProjectMilestonesService`.
 */

/** Today in India, `YYYY-MM-DD` (the date a phone in India shows). */
export const TODAY_IST = sql`to_char((now() AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD')`;

export function invalid(issues: { path: string; rule: string; stage?: string }[]): ApiError {
  return new ApiError('VALIDATION_FAILED', { issues });
}

/** BLOCKED_TEXT for a phone number, a link or payment details in a title or a condition. */
export function screenMilestone(m: { title: string; agreed_condition?: string }) {
  for (const t of [m.title, m.agreed_condition]) {
    if (t && screenText(t) !== null) throw new ApiError('BLOCKED_TEXT');
  }
}

/**
 * Replaces the draft's milestones. Rules checked here against the draft's total as just written;
 * `send` checks them again with the send date, since a fill can change the total afterwards.
 */
export async function writeDraftMilestones(
  tx: Tx,
  projectId: string,
  version: number,
  sent: readonly (EstimateMilestoneInput & { amount?: MilestoneBasis })[],
  totalPaise: number,
) {
  for (const m of sent) screenMilestone(m);
  const confirmed = await confirmedAmounts(tx, projectId);
  const inputs = sent.map((m) => {
    const agreed = m.milestone_key ? confirmed.get(m.milestone_key) : undefined;
    return agreed === undefined ? m : { ...m, agreed_amount_paise: agreed };
  });
  const issues = milestoneIssues(inputs, totalPaise);
  if (issues.length > 0) throw invalid(issues);
  await replaceStages(
    tx,
    projectId,
    version,
    inputs.map((m, i) => ({
      seq: i + 1,
      milestone_key: m.milestone_key ?? randomUUID(),
      title: m.title,
      planned_date: m.planned_date,
      agreed_condition: m.agreed_condition ?? '',
      agreed_amount_paise: m.agreed_amount_paise ?? null,
      basis: m.amount?.basis ?? null,
      percent: m.amount?.basis === 'percent' ? m.amount.percent : null,
    })),
  );
}

async function replaceStages(
  tx: Tx,
  projectId: string,
  version: number,
  records: readonly object[],
) {
  await tx.execute(sql`
    DELETE FROM project_estimate_milestones WHERE project_id = ${projectId} AND version = ${version}`);
  if (records.length === 0) return;
  await tx.execute(sql`
    INSERT INTO project_estimate_milestones (project_id, version, seq, milestone_key, title, planned_date,
                                             agreed_condition, agreed_amount_paise, basis, percent)
    SELECT ${projectId}, ${version}, x.seq, x.milestone_key, x.title, x.planned_date, x.agreed_condition,
           x.agreed_amount_paise, x.basis, x.percent
      FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS x(
             seq int, milestone_key uuid, title text, planned_date date, agreed_condition text,
             agreed_amount_paise bigint, basis text, percent numeric)`);
}

/**
 * INT-04 FR-8: stages given as a share of the total or a fixed amount, in paise by the engine's own
 * rule, so a schedule of 100% sums to the total exactly. Less than the total is allowed, as before.
 * A stage both people have confirmed keeps its agreed amount whatever is sent, because acceptance
 * keeps it too: the client is never shown a figure the job will not record.
 */
export async function writePricedMilestones(
  tx: Tx,
  projectId: string,
  version: number,
  sent: readonly PricedMilestone[],
  totalPaise: number,
) {
  const confirmed = await confirmedAmounts(tx, projectId);
  const inputs = sent.map((m) => {
    const agreed = m.milestone_key ? confirmed.get(m.milestone_key) : undefined;
    return agreed === undefined
      ? m
      : { ...m, amount: { basis: 'fixed' as const, amount_paise: agreed } };
  });
  const { amounts_paise, issues } = resolveMilestones(
    inputs.map((m) => m.amount),
    totalPaise,
  );
  const wrong = issues.filter((i) => i !== 'sum_under_payable');
  if (wrong.length > 0) throw invalid(wrong.map((rule) => ({ path: '$.milestones', rule })));
  await writeDraftMilestones(
    tx,
    projectId,
    version,
    inputs.map((m, i) => ({ ...m, agreed_amount_paise: amounts_paise[i]! })),
    totalPaise,
  );
}

/** A stage both people have confirmed. It is fixed: it stays in every later version as agreed. */
export interface ConfirmedStage {
  milestone_key: string;
  title: string;
  agreed_condition: string;
  planned_date: string;
  amount_paise: string | null;
}
export const confirmedStages = async (tx: AnyRunner, projectId: string) =>
  (await tx.execute(sql`
    SELECT milestone_key, title, agreed_condition, to_char(due_date, 'YYYY-MM-DD') AS planned_date,
           agreed_amount_paise AS amount_paise
      FROM project_milestones
     WHERE project_id = ${projectId} AND status = 'confirmed' ORDER BY seq`)) as ConfirmedStage[];

/** The stages with every confirmed one they leave out put back, in the order of their dates. */
export function withConfirmed<T extends { milestone_key: string; planned_date: string }>(
  stages: readonly T[],
  confirmed: readonly ConfirmedStage[],
  make: (c: ConfirmedStage) => T,
): T[] {
  const all = [...stages];
  for (const c of confirmed) {
    if (all.some((m) => m.milestone_key === c.milestone_key)) continue;
    const at = all.findIndex((m) => m.planned_date > c.planned_date);
    all.splice(at < 0 ? all.length : at, 0, make(c));
  }
  return all;
}

/** The agreed amount of each stage both people have confirmed, by its key. */
export async function confirmedAmounts(
  tx: AnyRunner,
  projectId: string,
): Promise<Map<string, number>> {
  const rows = (await tx.execute(sql`
    SELECT milestone_key, agreed_amount_paise AS paise FROM project_milestones
     WHERE project_id = ${projectId} AND status = 'confirmed'
       AND agreed_amount_paise IS NOT NULL`)) as { milestone_key: string; paise: string }[];
  return new Map(rows.map((r) => [r.milestone_key, Number(r.paise)]));
}

/**
 * INT-06 AC-2: what each stage comes to when the job is agreed at `totalPaise` (the chosen fee
 * option's own total). A percentage follows the total; an amount typed as a figure stays.
 */
export function stageAmounts(
  stages: readonly { basis: string | null; percent: string | null; amount_paise: string | null }[],
  totalPaise: number,
) {
  return resolveMilestones(
    stages.map((m) =>
      m.basis === 'percent'
        ? { basis: 'percent' as const, percent: Number(m.percent) }
        : { basis: 'fixed' as const, amount_paise: Number(m.amount_paise) },
    ),
    totalPaise,
  );
}

/** Any open transaction, whichever module opened it. */
type AnyRunner = { execute(query: SQL): PromiseLike<unknown> };

const storedStages = async (tx: AnyRunner, projectId: string, version: number) =>
  (await tx.execute(sql`
    SELECT milestone_key, basis, percent, agreed_amount_paise AS amount_paise
      FROM project_estimate_milestones
     WHERE project_id = ${projectId} AND version = ${version} AND agreed_amount_paise IS NOT NULL
     ORDER BY seq`)) as {
    milestone_key: string;
    basis: string | null;
    percent: string | null;
    amount_paise: string;
  }[];

/**
 * The stages of a version against the amount agreed: whether they come to more, and what is in none
 * of them. Neither is ever scaled or capped. A confirmed stage the version leaves out is counted:
 * acceptance keeps it, so it is part of what the job comes to.
 */
export async function stagesAgainst(
  tx: AnyRunner,
  projectId: string,
  version: number,
  agreedPaise: number,
): Promise<{ over: boolean; unstaged_paise: number }> {
  const stages = await storedStages(tx, projectId, version);
  const listed = new Set(stages.map((m) => m.milestone_key));
  for (const [milestone_key, paise] of await confirmedAmounts(tx, projectId))
    if (!listed.has(milestone_key))
      stages.push({ milestone_key, basis: 'fixed', percent: null, amount_paise: String(paise) });
  const { amounts_paise, issues } = stageAmounts(stages, agreedPaise);
  return {
    over: issues.includes('sum_over_payable'),
    unstaged_paise: unstagedPaise(agreedPaise, amounts_paise),
  };
}

/** At send: the fee options that cannot carry the stages, so the client could not accept them. */
export async function optionsTooSmall(
  tx: AnyRunner,
  projectId: string,
  version: number,
): Promise<string[]> {
  const stages = await storedStages(tx, projectId, version);
  if (stages.length === 0) return [];
  // FD-2026-12-23-C: the client agrees to the priced work plus the chosen fee.
  const options = (await tx.execute(sql`
    SELECT o.title, e.total_paise + o.total_paise AS total_paise
      FROM project_estimate_fee_options o
      JOIN project_estimates e ON e.project_id = o.project_id AND e.version = o.version
     WHERE o.project_id = ${projectId} AND o.version = ${version} ORDER BY o.seq`)) as {
    title: string;
    total_paise: string;
  }[];
  return options
    .filter((o) => stageAmounts(stages, Number(o.total_paise)).issues.includes('sum_over_payable'))
    .map((o) => o.title);
}

/**
 * INT-06 FR-1: the agreed stages take their share of the amount agreed with the chosen option (the
 * work plus its fee), in the acceptance transaction.
 * The sent version keeps its own rows (they are frozen); a confirmed stage keeps its amount.
 */
export async function applyOptionAmounts(
  tx: AnyRunner,
  projectId: string,
  version: number,
  agreedPaise: number,
): Promise<void> {
  const stages = await storedStages(tx, projectId, version);
  if (stages.length === 0) return;
  const { amounts_paise } = stageAmounts(stages, agreedPaise);
  const records = stages.map((m, i) => ({ key: m.milestone_key, paise: amounts_paise[i]! }));
  await tx.execute(sql`
    UPDATE project_milestones m SET agreed_amount_paise = x.paise
      FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS x(key uuid, paise bigint)
     WHERE m.project_id = ${projectId} AND m.milestone_key = x.key
       AND m.estimate_version = ${version} AND m.status NOT IN ('confirmed', 'withdrawn')`);
}

/**
 * Percentage stages of a draft follow its total whenever that changes. Amounts typed as a figure
 * stay as they are, and a sent version is never touched. A schedule that no longer fits is reported
 * at send (`assertSendable`).
 */
export async function resolveDraftMilestones(
  tx: Runner,
  projectId: string,
  version: number,
): Promise<void> {
  const rows = (await tx.execute(sql`
    SELECT m.milestone_key, m.basis, m.percent, m.agreed_amount_paise, e.total_paise
      FROM project_estimate_milestones m
      JOIN project_estimates e ON e.project_id = m.project_id AND e.version = m.version
     WHERE m.project_id = ${projectId} AND m.version = ${version} AND e.status = 'draft'
       AND m.agreed_amount_paise IS NOT NULL
     ORDER BY m.seq`)) as unknown as {
    milestone_key: string;
    basis: string | null;
    percent: string | null;
    agreed_amount_paise: string;
    total_paise: string;
  }[];
  const first = rows[0];
  if (!first || !rows.some((m) => m.basis === 'percent')) return;
  const { amounts_paise } = resolveMilestones(
    rows.map((m) =>
      m.basis === 'percent'
        ? { basis: 'percent', percent: Number(m.percent) }
        : { basis: 'fixed', amount_paise: Number(m.agreed_amount_paise) },
    ),
    Number(first.total_paise),
  );
  const records = rows.map((m, i) => ({ key: m.milestone_key, paise: amounts_paise[i]! }));
  await tx.execute(sql`
    UPDATE project_estimate_milestones m SET agreed_amount_paise = x.paise
      FROM jsonb_to_recordset(${JSON.stringify(records)}::jsonb) AS x(key uuid, paise bigint)
     WHERE m.project_id = ${projectId} AND m.version = ${version} AND m.milestone_key = x.key
       AND m.basis = 'percent'`);
}

/**
 * A new draft starts from the base version's milestones, as it does from its lines, but an agreed
 * milestone carries its current date (a moved date stays moved when the change is accepted). A stage
 * already confirmed keeps its amount: a new total never changes it.
 */
export async function copyMilestones(tx: Tx, projectId: string, from: number, to: number) {
  await tx.execute(sql`
    INSERT INTO project_estimate_milestones (project_id, version, seq, milestone_key, title, planned_date,
                                             agreed_condition, agreed_amount_paise, basis, percent)
    SELECT e.project_id, ${to}, e.seq, e.milestone_key, e.title, coalesce(m.due_date, e.planned_date),
           e.agreed_condition,
           CASE WHEN m.status = 'confirmed' THEN m.agreed_amount_paise ELSE e.agreed_amount_paise END,
           CASE WHEN m.status = 'confirmed' AND e.basis = 'percent' THEN 'fixed' ELSE e.basis END,
           CASE WHEN m.status = 'confirmed' THEN NULL ELSE e.percent END
      FROM project_estimate_milestones e
      LEFT JOIN project_milestones m
        ON m.project_id = e.project_id AND m.milestone_key = e.milestone_key AND m.status <> 'withdrawn'
     WHERE e.project_id = ${projectId} AND e.version = ${from}`);
  await restoreConfirmed(tx, projectId, to);
}

/** A draft made from a version that left out a confirmed stage gets it back. */
async function restoreConfirmed(tx: Tx, projectId: string, version: number) {
  const confirmed = await confirmedStages(tx, projectId);
  if (confirmed.length === 0) return;
  const rows = (await tx.execute(sql`
    SELECT milestone_key, title, to_char(planned_date, 'YYYY-MM-DD') AS planned_date, agreed_condition,
           agreed_amount_paise, basis, percent
      FROM project_estimate_milestones
     WHERE project_id = ${projectId} AND version = ${version} ORDER BY seq`)) as unknown as {
    milestone_key: string;
    title: string;
    planned_date: string;
    agreed_condition: string;
    agreed_amount_paise: string | null;
    basis: string | null;
    percent: string | null;
  }[];
  const all = withConfirmed(rows, confirmed, (c) => ({
    milestone_key: c.milestone_key,
    title: c.title,
    planned_date: c.planned_date,
    agreed_condition: c.agreed_condition,
    agreed_amount_paise: c.amount_paise,
    basis: c.amount_paise === null ? null : 'fixed',
    percent: null,
  }));
  if (all.length === rows.length) return;
  await replaceStages(
    tx,
    projectId,
    version,
    all.map((m, i) => ({ seq: i + 1, ...m })),
  );
}

/** The dates an agreed milestone already has: its current date and its date in the accepted version. */
async function agreedDates(tx: Tx, projectId: string): Promise<Map<string, Set<string>>> {
  const rows = (await tx.execute(sql`
    SELECT m.milestone_key, to_char(m.due_date, 'YYYY-MM-DD') AS due_date,
           to_char(e.planned_date, 'YYYY-MM-DD') AS accepted_date
      FROM project_milestones m
      JOIN projects p ON p.id = m.project_id
      LEFT JOIN project_estimate_milestones e
        ON e.project_id = m.project_id AND e.version = p.accepted_estimate_version
       AND e.milestone_key = m.milestone_key
     WHERE m.project_id = ${projectId} AND m.status <> 'withdrawn'`)) as unknown as {
    milestone_key: string;
    due_date: string;
    accepted_date: string | null;
  }[];
  return new Map(
    rows.map((r) => [
      r.milestone_key,
      new Set([r.due_date, ...(r.accepted_date ? [r.accepted_date] : [])]),
    ]),
  );
}

/**
 * At send: every confirmed stage is still there, the sum and order rules against the final total,
 * and no date before today (India).
 */
export async function assertSendable(
  tx: Tx,
  projectId: string,
  version: number,
  totalPaise: number,
) {
  const ms = await loadEstimateMilestones(tx, projectId, version);
  const gone = (await confirmedStages(tx, projectId)).filter(
    (c) => !ms.some((m) => m.milestone_key === c.milestone_key),
  );
  if (gone.length > 0)
    throw invalid(
      gone.map((c) => ({ path: '$.milestones', rule: CONFIRMED_STAGE_MISSING, stage: c.title })),
    );
  if (ms.length === 0) return;
  const [t] = (await tx.execute(sql`SELECT ${TODAY_IST} AS today`)) as unknown as {
    today: string;
  }[];
  // A change version that leaves an agreed milestone's date as it was (its current date, or the
  // date in the accepted version) does not re-date it, so only a new milestone, or one whose date
  // this version changes, must be today or later (D-S2-4005).
  const kept = await agreedDates(tx, projectId);
  const issues = milestoneIssues(ms, totalPaise);
  const i = ms.findIndex(
    (m) => m.planned_date < t!.today && !kept.get(m.milestone_key)?.has(m.planned_date),
  );
  if (i >= 0) issues.push({ path: `$.milestones[${i}].planned_date`, rule: 'date_before_send' });
  if (issues.length > 0) throw invalid(issues);
}

interface Live {
  id: string;
  milestone_key: string;
  status: string;
  due_date: string;
}

/**
 * The accept transaction (D-S2-4001): the accepted version's milestones become the agreed timeline.
 * First accept: one row each, planned_date = due_date. A later accepted version is matched by
 * milestone_key: a kept milestone takes the new title, condition, amount and order, and when its
 * proposed date differs from its current date the current date moves with a history row whose reason
 * is the version's change reason (planned_date never moves); a new one is added; one the version
 * removed is withdrawn. A confirmed milestone never changes and is never withdrawn.
 */
export async function applyAcceptedMilestones(
  tx: Tx,
  projectId: string,
  version: number,
  actorUserId: string,
  changeReason: string | null,
  previousVersion: number | null,
): Promise<void> {
  const proposed = await loadEstimateMilestones(tx, projectId, version);
  const before = new Map(
    previousVersion === null
      ? []
      : (await loadEstimateMilestones(tx, projectId, previousVersion)).map((m) => [
          m.milestone_key,
          m.planned_date,
        ]),
  );
  const live = (await tx.execute(sql`
    SELECT id, milestone_key, status, to_char(due_date, 'YYYY-MM-DD') AS due_date
      FROM project_milestones WHERE project_id = ${projectId} AND status <> 'withdrawn'
     FOR UPDATE`)) as unknown as Live[];
  if (proposed.length === 0 && live.length === 0) return;
  const byKey = new Map(live.map((m) => [m.milestone_key, m]));
  const keys = new Set(proposed.map((m) => m.milestone_key));
  // Free the order first: live rows move to 1001+ so the new order never collides on the way.
  await tx.execute(sql`
    UPDATE project_milestones SET seq = seq + 1000
     WHERE project_id = ${projectId} AND status NOT IN ('withdrawn', 'confirmed')`);
  for (const m of live) {
    if (keys.has(m.milestone_key) || m.status === 'confirmed') continue;
    await tx.execute(sql`
      UPDATE project_milestones SET status = 'withdrawn', withdrawn_at = now() WHERE id = ${m.id}`);
  }
  // Confirmed rows keep their seq; new and kept rows take the next free places in proposed order.
  const [top] = (await tx.execute(sql`
    SELECT coalesce(max(seq), 0) AS s FROM project_milestones
     WHERE project_id = ${projectId} AND status = 'confirmed'`)) as unknown as { s: number }[];
  let seq = Number(top!.s);
  for (const p of proposed) {
    const was = byKey.get(p.milestone_key);
    if (was?.status === 'confirmed') continue;
    seq += 1;
    if (!was) {
      // A key withdrawn by an earlier version comes back as its old row.
      const [back] = (await tx.execute(sql`
        SELECT id FROM project_milestones
         WHERE project_id = ${projectId} AND milestone_key = ${p.milestone_key}`)) as unknown as {
        id: string;
      }[];
      if (back) {
        await tx.execute(sql`
          UPDATE project_milestones
             SET status = 'planned', withdrawn_at = NULL, started_at = NULL, submitted_at = NULL,
                 seq = ${seq}, title = ${p.title}, agreed_condition = ${p.agreed_condition},
                 agreed_amount_paise = ${p.agreed_amount_paise}, estimate_version = ${version}
           WHERE id = ${back.id}`);
        await moveTo(tx, back.id, p.planned_date, actorUserId, changeReason);
        continue;
      }
      await tx.execute(sql`
        INSERT INTO project_milestones (project_id, milestone_key, seq, title, agreed_condition,
                                        agreed_amount_paise, planned_date, due_date, estimate_version)
        VALUES (${projectId}, ${p.milestone_key}, ${seq}, ${p.title}, ${p.agreed_condition},
                ${p.agreed_amount_paise}, ${p.planned_date}, ${p.planned_date}, ${version})`);
      continue;
    }
    await tx.execute(sql`
      UPDATE project_milestones
         SET seq = ${seq}, title = ${p.title}, agreed_condition = ${p.agreed_condition},
             agreed_amount_paise = ${p.agreed_amount_paise}, estimate_version = ${version}
       WHERE id = ${was.id}`);
    // The date moves only when this version changed it; a version that carries the date it was
    // accepted with keeps any move made since (D-S2-4005).
    if (before.get(p.milestone_key) !== p.planned_date) {
      await moveTo(tx, was.id, p.planned_date, actorUserId, changeReason);
    }
  }
}

/** Moves a milestone's current date when it differs, with its history row. */
async function moveTo(
  tx: Tx,
  milestoneId: string,
  to: string,
  actorUserId: string,
  reason: string | null,
) {
  const [m] = (await tx.execute(sql`
    SELECT to_char(due_date, 'YYYY-MM-DD') AS due_date FROM project_milestones
     WHERE id = ${milestoneId}`)) as unknown as { due_date: string }[];
  if (!m || m.due_date === to) return;
  await tx.execute(sql`
    INSERT INTO project_milestone_date_changes (milestone_id, from_date, to_date, reason, changed_by_user_id)
    VALUES (${milestoneId}, ${m.due_date}, ${to}, ${reason ?? 'Changed in the accepted quote'},
            ${actorUserId})`);
  await tx.execute(sql`UPDATE project_milestones SET due_date = ${to} WHERE id = ${milestoneId}`);
}

export type MilestoneRunner = Runner;
