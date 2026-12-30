import { describe, expect, it } from 'vitest';
import { chatMadeVersions, designInUse, showsChatMade } from './workspace-shown';
import { whatStays } from './workspace-jobs';

type P = Parameters<typeof designInUse>[0];
const at = (m: number) => `2026-12-28T10:${String(m).padStart(2, '0')}:00.000Z`;
const run = (
  id: string,
  m: number,
  files: (string | null)[],
  kept: Record<number, string> = {},
) => ({
  run_id: id,
  created_at: at(m),
  concepts: files.map((file_id, i) => ({
    output_id: `${id}-${i}`,
    file_id,
    version_id: kept[i] ?? null,
  })),
});
const ver = (id: string, m: number, kind: string, file_id = `file-${id}`) => ({
  id,
  created_at: at(m),
  kind,
  file_id,
});
const design = (runs: unknown[], versions: unknown[], current: string) =>
  ({ runs, versions, current_version_id: current }) as unknown as P;

describe('the picture a design opens on', () => {
  it('is the edited version made after the looks', () => {
    const p = design(
      [run('r1', 1, ['a', 'b'])],
      [ver('v0', 0, 'original'), ver('v5', 5, 'ai_edit')],
      'v5',
    );
    expect(designInUse(p)).toEqual({ kind: 'version', versionId: 'v5' });
  });
  it('is the kept look itself, so its own actions stay', () => {
    const p = design([run('r1', 1, ['a', 'b'], { 1: 'v2' })], [ver('v2', 2, 'ai_redesign')], 'v2');
    expect(designInUse(p)).toEqual({ kind: 'concept', runId: 'r1', outputId: 'r1-1' });
  });
  it('is the newest look when looks were made after the version in use', () => {
    const p = design([run('r1', 1, ['a']), run('r2', 9, ['c'])], [ver('v5', 5, 'ai_edit')], 'v5');
    expect(designInUse(p)).toBeNull();
  });
  it('stays on the version in use while a newer run has no picture yet', () => {
    const p = design([run('r1', 1, ['a']), run('r2', 9, [null])], [ver('v5', 5, 'ai_edit')], 'v5');
    expect(designInUse(p)).toEqual({ kind: 'version', versionId: 'v5' });
  });
  it('is the newest look while the original photo is still in use', () => {
    expect(designInUse(design([run('r1', 1, ['a'])], [ver('v0', 0, 'original')], 'v0'))).toBeNull();
  });
});

describe('versions made from the chat', () => {
  it('lists finished changes asked for in the chat only, oldest first', () => {
    const edit = (id: string, m: number, status: string, result: string | null) => ({
      id,
      status,
      result_version_id: result,
      base_version_id: `base-${id}`,
      current_moved: id === 'e4',
      created_at: at(m),
    });
    const p = {
      turns: [
        { action: { edit_id: 'e2' } },
        { action: { edit_id: 'e1' } },
        { action: { edit_id: 'e3' } },
        { action: { edit_id: 'e4' } },
        { action: null },
      ],
      edits: [
        edit('e2', 2, 'done', 'v2'),
        edit('e1', 1, 'done', 'v1'),
        edit('e3', 3, 'running', null),
        edit('own', 4, 'done', 'v9'),
        edit('e4', 5, 'done', 'v4'),
      ],
    } as unknown as Parameters<typeof chatMadeVersions>[0];
    const made = chatMadeVersions(p);
    expect(made.map((x) => x.versionId)).toEqual(['v1', 'v2', 'v4']);
    const moved = made[2]!;
    // Refining a look that is on screen but is not the current version (30 Dec 2026).
    expect(showsChatMade(moved, moved.baseId)).toBe(true);
    expect(showsChatMade(moved, 'another')).toBe(false);
    expect(showsChatMade(made[0]!, 'another')).toBe(true);
  });
});

it('What stays lists the furniture only while it is kept', () => {
  expect(whatStays(true)).toContain('Furniture');
  expect(whatStays(false)).not.toContain('Furniture');
});
