import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DbHandle } from '@tatva/db';
import type { SettingsService } from '../settings/settings.service';
import { DiscoveryRevisionService, REVISION_MEMO_MS } from './revision.service';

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
