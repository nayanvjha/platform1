import type { MilestoneOwner, MilestoneOwnerChoices, ProjectSide } from '@tatva/contracts';
import { sql, type SQL } from 'drizzle-orm';
import type { Runner } from '../conversations/conversation-views';
import { homeownerNameOf, proNameOf, sideOfProject, type ProjectRow } from './project-record.views';

/**
 * QA-05: who looks after a milestone. It is one of the job's two people, or somebody who is on the
 * home project the job hangs from now. Whether they still are is asked on every read, never copied,
 * so a person who left, was removed or closed their account is gone from the next answer.
 *
 * Who is on the homeowner's project is not the professional's to know from a job alone. The names
 * are given to the homeowner, and to a professional who is on that project too: the same people who
 * may read `GET /home-projects/{id}/people`.
 */

/** The live members of job `p`'s home project, other than the job's own two people. */
const PEOPLE = sql`
  JOIN home_projects hp ON hp.id = p.home_project_id AND hp.deleted_at IS NULL
  JOIN project_members pm ON pm.project_id = hp.id AND pm.status = 'active'
  JOIN users u ON u.id = pm.user_id AND u.status <> 'deleted'
  JOIN professionals jp ON jp.id = p.professional_id
   AND u.id <> p.homeowner_user_id AND u.id <> jp.user_id`;

const firstName = (name: string | null) => name?.trim().split(/\s+/)[0]?.slice(0, 120) || null;

/** The name of a side, or null once that person has left Tatva. */
function nameOfSide(row: ProjectRow, side: ProjectSide): string | null {
  if (side === 'homeowner') return row.ho_status === 'deleted' ? null : homeownerNameOf(row).name;
  return row.pro_deleted || row.pro_user_status === 'deleted' ? null : proNameOf(row);
}

async function mayReadPeople(runner: Runner, row: ProjectRow, me: string): Promise<boolean> {
  if (sideOfProject(row, me) === 'homeowner') return true;
  const found = (await runner.execute(sql`
    SELECT 1 AS ok FROM projects p
      JOIN home_projects hp ON hp.id = p.home_project_id AND hp.deleted_at IS NULL
      JOIN project_members m ON m.project_id = hp.id AND m.user_id = ${me} AND m.status = 'active'
     WHERE p.id = ${row.id}`)) as unknown as { ok: number }[];
  return found.length > 0;
}

/** The owner of each milestone of the job (or of `only`), null for nobody, as `me` may read it. */
export async function milestoneOwners(
  runner: Runner,
  row: ProjectRow,
  me: string,
  only?: string,
): Promise<Map<string, MilestoneOwner | null>> {
  const one: SQL = only ? sql`AND m.id = ${only}` : sql``;
  const rows = (await runner.execute(sql`
    SELECT m.id, m.owner_side, x.id AS member_id, x.name
      FROM project_milestones m
      LEFT JOIN LATERAL (
        SELECT pm.id, u.name FROM projects p ${PEOPLE}
         WHERE p.id = m.project_id AND pm.id = m.owner_member_id) x ON true
     WHERE m.project_id = ${row.id} ${one}`)) as unknown as {
    id: string;
    owner_side: ProjectSide | null;
    member_id: string | null;
    name: string | null;
  }[];
  const named = rows.some((r) => r.member_id) && (await mayReadPeople(runner, row, me));
  return new Map(
    rows.map((r) => {
      if (r.owner_side) {
        const name = nameOfSide(row, r.owner_side);
        return [r.id, name === null ? null : { ref: r.owner_side, name }];
      }
      if (!r.member_id) return [r.id, null];
      return [
        r.id,
        named ? { ref: r.member_id, name: firstName(r.name) } : { ref: null, name: null },
      ];
    }),
  );
}

/** Everyone `me` may choose: the job's people, then the people of its home project they may read. */
export async function ownerChoices(
  runner: Runner,
  row: ProjectRow,
  me: string,
): Promise<MilestoneOwnerChoices['data']> {
  const sides = (['homeowner', 'professional'] as const).flatMap((ref) => {
    const name = nameOfSide(row, ref);
    return name === null ? [] : [{ ref, name }];
  });
  if (!(await mayReadPeople(runner, row, me))) return sides;
  const people = (await runner.execute(sql`
    SELECT pm.id, u.name FROM projects p ${PEOPLE}
     WHERE p.id = ${row.id} ORDER BY pm.created_at, pm.id LIMIT 198`)) as unknown as {
    id: string;
    name: string | null;
  }[];
  // Somebody who has not given a name cannot be told apart, so they cannot be chosen.
  return [
    ...sides,
    ...people.flatMap((p) => {
      const name = firstName(p.name);
      return name === null ? [] : [{ ref: p.id, name }];
    }),
  ];
}
