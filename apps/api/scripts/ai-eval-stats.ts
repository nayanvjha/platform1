// AI-11 (FR-5): writes the statistics file the model decision report reads, from what is stored: the
// runs of one comparison round (`ai_eval_runs`) and the single-picture ratings of the staff
// (`ai_eval_image_ratings`). It reads the database, writes one local file and calls no provider.
//
// usage: DATABASE_URL=... pnpm --filter @tatva/api ai:eval:stats --group <round> [--out stats.json]
// then:  pnpm --filter @tatva/api ai:eval:report stats.json
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { candidateStats, type EvalImageRatingRecord, type EvalRunRecord } from '@tatva/ai';
import { AiEvalStatsFile } from '@tatva/contracts';

type Sql = <T>(strings: TemplateStringsArray, ...values: unknown[]) => Promise<T>;

/** The figures of every candidate of a round, or null when the round has no runs. */
export async function roundStats(sql: Sql, group: string): Promise<AiEvalStatsFile | null> {
  const runs = await sql<EvalRunRecord[]>`
    SELECT id, provider, model_id, results, summary
      FROM ai_eval_runs
     WHERE set_version LIKE 'room-image/%' AND jsonb_typeof(summary) = 'object'
       AND summary->>'group' = ${group}
     ORDER BY created_at, id`;
  if (runs.length === 0) return null;
  const ratings = await sql<EvalImageRatingRecord[]>`
    SELECT r.output_ref, r.rater_staff_id, r.quality, r.style_right, r.flags
      FROM ai_eval_image_ratings r
      JOIN ai_eval_runs e ON e.id = r.eval_run_id
     WHERE jsonb_typeof(e.summary) = 'object' AND e.summary->>'group' = ${group}
     ORDER BY r.created_at, r.id`;
  return AiEvalStatsFile.parse({ group, candidates: candidateStats(runs, ratings) });
}

function arg(argv: readonly string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
}

const isMain = process.argv[1]?.endsWith('ai-eval-stats.ts');
if (isMain) {
  const group = arg(process.argv, 'group');
  const url = process.env.DATABASE_URL;
  if (!group || !url) {
    process.stderr.write(
      'usage: DATABASE_URL=... ai-eval-stats.ts --group <round> [--out stats.json]\n',
    );
    process.exit(2);
  }
  const { createDb } = await import('@tatva/db');
  const db = createDb({ url, max: 1, applicationName: 'tatva-ai-eval-stats' });
  try {
    const stats = await roundStats(db.sql as unknown as Sql, group);
    if (!stats) {
      process.stderr.write(`No stored runs in the round ${group}\n`);
      process.exitCode = 1;
    } else {
      const out = resolve(arg(process.argv, 'out') ?? 'stats.json');
      writeFileSync(out, `${JSON.stringify(stats, null, 2)}\n`);
      process.stdout.write(`Wrote ${out} (${stats.candidates.length} candidates)\n`);
    }
  } finally {
    await db.close();
  }
}
