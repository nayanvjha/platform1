import type { BoardActivity } from '@tatva/contracts';

type Line = BoardActivity['data'][number];

/** One stored row, newest first, before adds are joined. */
export interface ActivityRow extends Line {
  actor_user_id: string | null;
  section_name: string | null;
  ideas: boolean;
}

/** Adds further apart than this are two visits, so two lines. */
export const JOIN_WITHIN_MS = 60 * 60_000;

/**
 * PT-05 FR-8: "Asha added 3 ideas to Kitchen" is one line, not three. Neighbouring adds by one
 * person into one section, each within an hour of the next, are joined under the newest one's id and
 * time. Someone else's line between them keeps them apart, so the list still reads in order.
 */
export function joinAdds(rows: readonly ActivityRow[], max: number): ActivityRow[] {
  const out: ActivityRow[] = [];
  let oldest = 0;
  for (const row of rows) {
    const last = out.at(-1);
    const at = Date.parse(row.created_at);
    if (
      last &&
      last.kind === 'items_added' &&
      row.kind === 'items_added' &&
      row.actor_user_id !== null &&
      last.actor_user_id === row.actor_user_id &&
      last.section_name === row.section_name &&
      oldest - at <= JOIN_WITHIN_MS
    ) {
      last.count = (last.count ?? 1) + (row.count ?? 1);
      last.ideas = last.ideas && row.ideas;
      oldest = at;
      continue;
    }
    if (out.length === max) break;
    out.push({ ...row });
    oldest = at;
  }
  return out;
}
