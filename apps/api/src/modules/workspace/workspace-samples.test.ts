import {
  CreateWorkspaceProject,
  WORKSPACE_SAMPLE_ROOMS,
  WorkspaceSampleList,
  workspaceSampleList,
} from '@tatva/contracts';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** AI-01: the sample rooms answer pure data, and `source` on a new design is checked. */
const web = resolve(__dirname, '../../../../web/public');
const set = '00000000-0000-4000-8000-000000000001';

describe('AI-01 sample rooms', () => {
  it('lists the four rooms, each with a picture the web host really serves', () => {
    const { items } = WorkspaceSampleList.parse(workspaceSampleList());
    expect(items).toHaveLength(4);
    for (const s of items) expect(existsSync(`${web}${s.image_path}`)).toBe(true);
  });
});

describe('AI-01 `source` on a new design', () => {
  const ok = (source: unknown) =>
    CreateWorkspaceProject.safeParse({ source_photo_set_id: set, source }).success;

  it('takes an idea, a moodboard or a known sample, and nothing else', () => {
    expect(ok(undefined)).toBe(true);
    expect(ok({ kind: 'idea', id: set })).toBe(true);
    expect(ok({ kind: 'moodboard', id: set })).toBe(true);
    expect(ok({ kind: 'sample', id: WORKSPACE_SAMPLE_ROOMS[0].id })).toBe(true);
    expect(ok({ kind: 'sample', id: 'not-a-sample' })).toBe(false);
    expect(ok({ kind: 'idea', id: 'not-an-id' })).toBe(false);
    expect(ok({ kind: 'product', id: set })).toBe(false);
    expect(ok({ kind: 'idea', id: set, note: 'extra' })).toBe(false);
  });
});
