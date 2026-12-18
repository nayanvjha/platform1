import { WorkspacePresets } from '@tatva/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './harness';

/**
 * AI-03 (section 8): `GET /workspace/presets`, public pure data: the 13 room presets, the styles
 * tested so far from `ai.styles_tested` (empty while unset) and the items never generated. 404
 * while the workspace switch is off, like the styles list.
 */
let h: Harness;
const server = () => h.app.getHttpServer();
const setting = (key: string, value: unknown) =>
  h.db
    .sql`INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify(value)}::jsonb, 'test')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const unset = (key: string) => h.db.sql`DELETE FROM settings WHERE key = ${key}`;
const get = () => request(server()).get('/api/v1/workspace/presets');

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 12 });
  await setting('features.flags', {
    overrides: { ai: true, room_upload: true, ai_workspace: true },
  });
  await unset('ai.styles_tested');
});

afterAll(async () => {
  if (h) {
    await setting('features.flags', { overrides: {} });
    await unset('ai.styles_tested');
  }
  await h?.close();
});

describe('AI-03 GET /workspace/presets', () => {
  it('answers the 13 presets with no style tested while the setting is unset', async () => {
    const res = await get().expect(200);
    const body = WorkspacePresets.parse(res.body);
    expect(body.presets).toHaveLength(13);
    expect(body.tested_styles).toEqual([]);
    expect(body.tested_at).toBeNull();
    expect(body.never_generated).toEqual(['people', 'pets']);
    expect(body.presets.find((p) => p.room_type === 'pooja')?.protected).toEqual([
      'mandir',
      'idols',
      'sacred_symbols',
    ]);
  });

  it('carries the tested styles once AI-11 records them', async () => {
    await setting('ai.styles_tested', {
      slugs: ['japandi', 'modern-indian'],
      tested_at: '2026-12-18',
    });
    const body = WorkspacePresets.parse((await get().expect(200)).body);
    expect(body.tested_styles).toEqual(['japandi', 'modern-indian']);
    expect(body.tested_at).toBe('2026-12-18');
    await unset('ai.styles_tested');
  });

  it('is 404 while the workspace switch is off', async () => {
    await setting('features.flags', { overrides: { ai_workspace: false } });
    await get().expect(404);
    await setting('features.flags', {
      overrides: { ai: true, room_upload: true, ai_workspace: true },
    });
  });
});
