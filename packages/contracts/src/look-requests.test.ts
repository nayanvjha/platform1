import { describe, expect, it } from 'vitest';
import { LOOK_REQUEST_COPY as C, LookRequestCreate, lookRequestError } from './look-requests';

const id = '00000000-0000-4000-8000-000000000001';
const ok = (body: object) => LookRequestCreate.safeParse(body).success;

describe('LookRequestCreate (INT-03 FR-8)', () => {
  it('takes looks, budget, city and a short note, and nothing that reaches a person', () => {
    expect(ok({ style_ids: [id], budget_band: '5_to_15l', city: 'navi-mumbai' })).toBe(true);
    expect(ok({ note: 'x'.repeat(300) })).toBe(true);
    expect(ok({ note: 'x'.repeat(301) })).toBe(false);
    expect(ok({ style_ids: Array<string>(6).fill(id) })).toBe(false);
    expect(ok({ city: '98-10-012345' })).toBe(false);
    for (const key of ['phone', 'address', 'home_project_id', 'user_id'])
      expect(ok({ city: 'gurugram', [key]: 'x' })).toBe(false);
  });

  it('refuses a request that says nothing', () => {
    expect(ok({})).toBe(false);
    expect(ok({ style_ids: [], note: '   ' })).toBe(false);
    expect(ok({ trade: 'plumbers' })).toBe(false);
  });

  it('names what went wrong, and never promises a time', () => {
    expect(lookRequestError('BLOCKED_TEXT', 422)).toBe(C.blocked);
    expect(lookRequestError('RATE_LIMITED', 429)).toBe(C.limit);
    expect(lookRequestError('ROLE_REQUIRED', 403)).toBe(C.role);
    expect(lookRequestError('NOT_FOUND', 404)).toBe(C.off);
    expect(lookRequestError('NETWORK', 0)).toBe(C.failed);
    expect(C.sent).toBe('Sent. Tatva staff will look for someone who fits. This is not a booking.');
    expect(`${C.intro} ${C.sent}`).not.toMatch(/\b(day|days|hour|hours|soon|within)\b/i);
  });
});
