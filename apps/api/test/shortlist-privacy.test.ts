import { SHORTLIST_AGGREGATE_MIN } from '@tatva/contracts';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * HZ-08 FR-8, AC-5: "saved by N homeowners" is hidden for N below five. No such count exists yet,
 * so it is hidden for every N; whoever adds one has to come here and apply the minimum.
 */
const SRC = join(__dirname, '../src');
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : [],
  );
/** Each SQL statement that reads the shortlist. */
const reads = (source: string) =>
  (source.match(/`[^`]*`/g) ?? []).filter((s) => /(FROM|JOIN) project_shortlist\b/.test(s));
const oneProject = /home_project_id = /;

describe('who shortlisted a professional stays private', () => {
  it('keeps the minimum at five', () => {
    expect(SHORTLIST_AGGREGATE_MIN).toBe(5);
  });

  it('reads the shortlist one project at a time, never as a count for a professional', () => {
    const across: string[] = [];
    let seen = 0;
    for (const f of files(SRC))
      for (const sql of reads(readFileSync(f, 'utf8'))) {
        seen += 1;
        if (!oneProject.test(sql)) across.push(`${relative(SRC, f)}: ${sql.slice(0, 120)}`);
      }
    expect(seen).toBeGreaterThan(0);
    expect(across).toEqual([]);
    // The check itself notices a count across projects.
    const leak = reads('sql`SELECT count(*) FROM project_shortlist WHERE professional_id = 1`');
    expect(leak.filter((s) => !oneProject.test(s))).toHaveLength(1);
  });

  it('names no such count in any answer of the API', () => {
    const doc = readFileSync(
      join(__dirname, '../../../packages/contracts/openapi/tatva-api.generated.json'),
      'utf8',
    );
    expect(doc).not.toMatch(/"(saved_by|shortlisted_by|saved_by_count|shortlist_count)\w*"\s*:/);
  });
});
