import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DbHandle } from '@tatva/db';
import type { SettingsService } from '../settings/settings.service';
import {
  DiscoveryRevisionService,
  REVISION_MEMO_MS,
  REVISION_TIMEOUT_HOLD_S,
} from './revision.service';

const settings = {
  get: () => Promise.resolve({ statement_ms: 2000 }),
} as unknown as SettingsService;
const flush = () => vi.advanceTimersByTimeAsync(0);
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function service() {
  const reads: { done: (v: string) => void; fail: (e: Error) => void }[] = [];
  const begin = vi.fn(() => new Promise((done, fail) => reads.push({ done, fail })));
  return {
    reads,
    begin,
    it: new DiscoveryRevisionService({ sql: { begin } } as unknown as DbHandle, settings),
  };
}

it('a slow read is shared by everyone who asks, and the short memo starts when it ends', async () => {
  const s = service();
  const asked = [s.it.current()];
  await vi.advanceTimersByTimeAsync(REVISION_MEMO_MS * 4);
  asked.push(s.it.current(), s.it.current());
  await flush();
  expect(s.begin).toHaveBeenCalledTimes(1);
  s.reads[0]!.done('r1');
  expect(await Promise.all(asked)).toEqual(['r1', 'r1', 'r1']);
  expect(await s.it.current()).toBe('r1');
  expect(s.begin).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(REVISION_MEMO_MS);
  void s.it.current();
  await flush();
  expect(s.begin).toHaveBeenCalledTimes(2);
});

it('a failure is not kept', async () => {
  const s = service();
  const first = expect(s.it.current()).rejects.toThrow('down');
  await flush();
  s.reads[0]!.fail(new Error('down'));
  await first;
  void s.it.current();
  await flush();
  expect(s.begin).toHaveBeenCalledTimes(2);
});

it('a timeout is held for the wait it asks for, then read again', async () => {
  const s = service();
  const refused = {
    code: 'SERVICE_UNAVAILABLE',
    details: { retry_after_s: REVISION_TIMEOUT_HOLD_S },
    headers: { 'Retry-After': String(REVISION_TIMEOUT_HOLD_S) },
  };
  const first = expect(s.it.current()).rejects.toMatchObject(refused);
  await flush();
  s.reads[0]!.fail(Object.assign(new Error('canceling statement'), { code: '57014' }));
  await first;
  // Every phone that asks meanwhile gets the same answer, and the database is left alone.
  await vi.advanceTimersByTimeAsync(REVISION_TIMEOUT_HOLD_S * 1000 - 1);
  await expect(s.it.current()).rejects.toMatchObject(refused);
  expect(s.begin).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  const next = s.it.current();
  await flush();
  expect(s.begin).toHaveBeenCalledTimes(2);
  s.reads[1]!.done('r2');
  expect(await next).toBe('r2');
});
