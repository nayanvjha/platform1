import { RoomType } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { CONSULT_COPY, ROOM_LABELS, sendRefusal } from './consultation-copy';

/** HZ-09 web: every room the server accepts has words, refusals are plain, no em dashes. */
describe('consultation words', () => {
  it('has a label for every room', () => {
    for (const r of RoomType.options) expect(ROOM_LABELS[r]).toBeTruthy();
  });
  it('turns refusals into plain words and keeps the answers', () => {
    expect(sendRefusal(429, 'RATE_LIMITED', {})).toBe(CONSULT_COPY.limit);
    expect(sendRefusal(409, 'INVALID_STATE', { rule: 'enquiry_closed' })).toBe(CONSULT_COPY.closed);
    expect(sendRefusal(500, 'UNKNOWN', {})).toBe(CONSULT_COPY.failed);
  });
  it('uses no em dashes', () => {
    expect(JSON.stringify([CONSULT_COPY, ROOM_LABELS])).not.toContain('—');
  });
});
