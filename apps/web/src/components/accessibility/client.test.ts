// @vitest-environment jsdom
import { DEFAULT_ACCESSIBILITY_PREFS as D, type AccessibilityPrefs } from '@tatva/contracts';
import { beforeEach, expect, it, vi } from 'vitest';
import { forgetAccessibility, keepAccessibility, readKeptAccessibility } from '@/lib/accessibility';
import { syncAccessibility } from './client';

const memberFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/member-api', () => ({ memberFetch }));

beforeEach(() => {
  forgetAccessibility();
  memberFetch.mockReset();
});

it('SMC-29: takes the account copy, sends an unsent choice first, and forgets on 404', async () => {
  const larger: AccessibilityPrefs = { ...D, text_step: 1 };
  memberFetch.mockResolvedValue({ ok: true, data: larger });
  await syncAccessibility();
  expect(readKeptAccessibility()).toEqual({ prefs: larger, pending: false });
  keepAccessibility({ prefs: D, pending: true });
  memberFetch.mockResolvedValue({ ok: true, data: D });
  await syncAccessibility();
  expect(memberFetch.mock.lastCall?.[2]).toEqual({ method: 'PUT', body: D });
  expect(readKeptAccessibility()).toEqual({ prefs: D, pending: false });
  memberFetch.mockResolvedValue({ ok: false, status: 404 });
  await syncAccessibility();
  expect(readKeptAccessibility()).toBeNull();
});

it('SMC-29: a slow answer never undoes a choice made while it was on its way', async () => {
  let answer: (v: unknown) => void = () => undefined;
  memberFetch.mockReturnValue(new Promise((r) => (answer = r)));
  const done = syncAccessibility();
  const newer = { prefs: { ...D, text_step: 2 }, pending: true };
  keepAccessibility(newer);
  answer({ ok: true, data: D });
  await done;
  expect(readKeptAccessibility()).toEqual(newer);
});
