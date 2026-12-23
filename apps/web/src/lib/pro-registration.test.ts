import { describe, expect, it } from 'vitest';
import { isNeverIndexed } from '@/proxy';
import {
  BUDGET_BANDS,
  LANGUAGES,
  furthestStep,
  pincodeProblem,
  readRegistration,
  stepToShow,
  toggled,
} from './pro-registration';

const json = (status: number, body: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  );
const fail = (status: number, details: Record<string, unknown> = {}) =>
  json(status, {
    error: { code: status === 404 ? 'NOT_FOUND' : 'X', message: 'm', details, request_id: 'r' },
  });

describe('HZ-01 web registration rules', () => {
  it('checks a pincode the way the phone does', () => {
    expect(pincodeProblem('12345', [], 0)).toBe('Enter a six-digit pincode.');
    expect(pincodeProblem('012345', [], 0)).toBe('An Indian pincode does not start with 0.');
    expect(pincodeProblem('122001', ['122001'], 0)).toBe('You have already added this pincode.');
    expect(pincodeProblem('122001', [], 30)).toBe('You can add up to 30 areas in all.');
    expect(pincodeProblem(' 122001 ', ['122002'], 3)).toBeNull();
  });

  it('says budgets in words and offers the ten languages', () => {
    expect(BUDGET_BANDS.map((b) => b.label)).toEqual([
      'Up to 5 lakh rupees',
      '5 to 15 lakh rupees',
      '15 to 40 lakh rupees',
      'Above 40 lakh rupees',
    ]);
    expect(LANGUAGES).toHaveLength(10);
  });

  it('toggles within a limit', () => {
    expect(toggled(['a'], 'b')).toEqual(['a', 'b']);
    expect(toggled(['a', 'b'], 'a')).toEqual(['b']);
    expect(toggled(['a', 'b'], 'c', 2)).toEqual(['a', 'b']);
  });

  it('resumes on the step the server says is next, never past it', () => {
    expect(furthestStep('trade')).toBe(1);
    expect(furthestStep('budget')).toBe(4);
    expect(furthestStep('languages')).toBe(4);
    expect(furthestStep('listing_rule')).toBe(6);
    expect(furthestStep(null)).toBe(6);
    expect(stepToShow(undefined, 'budget')).toBe(4);
    expect(stepToShow('2', 'budget')).toBe(2);
    expect(stepToShow('6', 'budget')).toBe(4);
    expect(stepToShow('0', 'areas')).toBe(2);
    expect(stepToShow('x', 'areas')).toBe(2);
  });

  it('maps the answers of the registration read onto plain states', async () => {
    expect(await readRegistration(() => fail(401))).toEqual({ kind: 'signed_out' });
    expect(await readRegistration(() => fail(404, { reason: 'not_started' }))).toEqual({
      kind: 'not_started',
    });
    expect(await readRegistration(() => fail(404))).toEqual({ kind: 'off' });
    expect(await readRegistration(() => fail(403))).toEqual({ kind: 'off' });
    expect(await readRegistration(() => fail(500))).toEqual({ kind: 'failed' });
  });

  it('never indexes the registration page', () => {
    expect(isNeverIndexed('/professionals/register')).toBe(true);
    expect(isNeverIndexed('/professionals')).toBe(false);
    // HZ-09: a member's request and conversation.
    expect(isNeverIndexed('/professionals/asha/enquire')).toBe(true);
    expect(isNeverIndexed('/messages/1')).toBe(true);
    expect(isNeverIndexed('/professionals/asha')).toBe(false);
  });
});
