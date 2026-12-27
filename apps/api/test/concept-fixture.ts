import { STYLE_SPECS } from '@tatva/contracts';
import type { Sql } from 'postgres';

export const FIXTURE_STYLE = STYLE_SPECS.find((s) => s.slug === 'japandi')!;
/** The member's own typed words: nothing a household member or a link holder reads may hold them. */
export const PRIVATE_WORDS = 'TEST FIXTURE my own private words';

/** Gives a version the run and the settings a finished design leaves behind. */
export async function settingsFor(sql: Sql, versionId: string, userId: string): Promise<void> {
  const spec = {
    spec_version: 1,
    room_type: 'living',
    style_id: null,
    preservation: 'strict',
    prompt_text: PRIVATE_WORDS,
    lighting: { time_of_day: 'evening', fixtures: 'auto' },
    colour_mood: 'warm_neutrals',
    furnishing: 'auto',
    plants: 'auto',
    accessories: 'auto',
    materials: { floor: null, walls: 'paint' },
    camera: { mode: 'auto' },
    references: [],
    concepts: 1,
    directions: [],
    seed: null,
    nonce: 'n'.repeat(32),
    style_slug: FIXTURE_STYLE.slug,
  };
  const [v] = await sql<{ project_id: string; file_id: string }[]>`
    SELECT project_id, file_id FROM redesign_versions WHERE id = ${versionId}`;
  const [s] = await sql<{ id: string }[]>`
    INSERT INTO workspace_specs (project_id, user_id, spec, compiler_version, prompt_version)
    VALUES (${v!.project_id}, ${userId}, ${JSON.stringify(spec)}::text::jsonb, '2', 'c2') RETURNING id`;
  const [run] = await sql<{ id: string }[]>`
    INSERT INTO ai_runs (user_id, capability, status, prompt_version, input_hash, consent_version,
                         data_left_india, spec_id)
    VALUES (${userId}, 'room_redesign', 'done', 'c2', ${'c'.repeat(64)}, 'v1', false, ${s!.id})
    RETURNING id`;
  await sql`INSERT INTO ai_run_outputs (run_id, variant_index, file_id)
            VALUES (${run!.id}, 0, ${v!.file_id})`;
  await sql`UPDATE redesign_versions SET run_id = ${run!.id} WHERE id = ${versionId}`;
}
