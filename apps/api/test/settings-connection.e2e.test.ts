import type { DbHandle } from '@tatva/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ENV, type Env } from '../src/config/env';
import { DB, mainPoolSize } from '../src/infra/infra.module';
import { FeatureFlagsService } from '../src/modules/settings/feature-flags.service';
import { SettingsService } from '../src/modules/settings/settings.service';
import { createHarness, type Harness } from './harness';

/** Flags are read inside transactions: that read must not wait for the pool the caller is holding. */
let h: Harness;
beforeAll(async () => {
  h = await createHarness({ valkeyDb: 9 });
});
afterAll(async () => {
  await h?.close();
});

describe('settings connection', () => {
  it('answers a flag while every pool connection is inside a transaction', async () => {
    const size = mainPoolSize(h.app.get<Env>(ENV));
    const pool = h.app.get<DbHandle>(DB);
    const flags = h.app.get(FeatureFlagsService);
    h.app.get(SettingsService).invalidate();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let held = 0;
    let allHeld!: () => void;
    const full = new Promise<void>((r) => (allHeld = r));
    const holders = Array.from({ length: size }, () =>
      pool.db.transaction(async () => {
        held += 1;
        if (held === size) allHeld();
        await gate;
      }),
    );
    try {
      await full;
      const answer = await Promise.race([
        flags.isOn('project_management').then((on) => typeof on),
        new Promise((r) => setTimeout(() => r('still waiting'), 5_000)),
      ]);
      expect(answer).toBe('boolean');
    } finally {
      release();
      await Promise.all(holders);
    }
  }, 30_000);
});
