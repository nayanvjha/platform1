import { type ConsultationRequest, type Message, RoomType } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import {
  CONSULT_COPY,
  mergeMessages,
  receivedDesignPath,
  replyTime,
  requestStatus,
  ROOM_LABELS,
  sendRefusal,
  todayInIndia,
} from './consultation-copy';
import { parseDraft } from './consultation-draft';

/** HZ-09 web: every room the server accepts has words, refusals are plain, no em dashes. */
describe('consultation words', () => {
  it('has a label for every room', () => {
    for (const r of RoomType.options) expect(ROOM_LABELS[r]).toBeTruthy();
  });
  it('turns refusals into plain words and keeps the answers', () => {
    // The codes the server really sends (packages/contracts/src/errors.ts).
    expect(sendRefusal(429, 'RATE_LIMITED')).toBe(CONSULT_COPY.limit);
    expect(sendRefusal(429, 'ENQUIRY_LIMIT')).toBe(CONSULT_COPY.limit);
    expect(sendRefusal(409, 'CONVERSATION_CLOSED')).toBe(CONSULT_COPY.closed);
    expect(sendRefusal(403, 'BLOCKED')).toBe(CONSULT_COPY.blocked);
    expect(sendRefusal(422, 'PRO_NOT_ACCEPTING')).toBe(CONSULT_COPY.notAccepting);
    expect(sendRefusal(403, 'ROLE_REQUIRED')).toBe(CONSULT_COPY.role);
    expect(sendRefusal(500, 'UNKNOWN')).toBe(CONSULT_COPY.failed);
  });
  it('says the usual reply time, and nothing without a figure', () => {
    expect(replyTime(3 * 3600)).toBe('Usually replies in 3 hours');
    expect(replyTime(20)).toBe('Usually replies in 1 minute');
    expect(replyTime(null)).toBeNull();
  });
  it('says where the request stands for each side', () => {
    const r = {
      status: 'accepted',
      accepted_window: { date: '2026-12-26', part: 'morning' },
    } as ConsultationRequest;
    expect(requestStatus(r, false)).toMatch(/^Accepted: Sat,? 26 Dec, morning$/);
    expect(requestStatus({ ...r, status: 'requested' }, true)).toBe('Waiting for your answer');
  });
  it('keeps a day in India time and drops kept days that have gone by', () => {
    expect(todayInIndia(new Date('2026-12-22T19:00:00Z'))).toBe('2026-12-23');
    const d = parseDraft(
      JSON.stringify({
        room: 'kitchen',
        band: 'rich',
        windows: [
          { date: '2020-01-01', part: 'morning' },
          { date: '2999-01-01', part: 'evening' },
        ],
      }),
    );
    expect(d).toMatchObject({ room: 'kitchen', band: '' });
    expect(d!.windows).toEqual([{ date: '2999-01-01', part: 'evening' }]);
    expect(parseDraft('not json')).toBeNull();
  });
  it('opens a shared room design on this site only', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const path = `/rooms/received/${id}/${id}`;
    expect(
      receivedDesignPath(`Asha sent a room design. Open it on the web: https://x.test${path}`),
    ).toBe(path);
    expect(receivedDesignPath(`https://x.test${path}?next=//evil.test`)).toBeNull();
    expect(receivedDesignPath('https://x.test/rooms/other')).toBeNull();
    expect(receivedDesignPath(null)).toBeNull();
  });
  it('keeps earlier pages when a refresh brings the newest one', () => {
    const m = (id: string, created_at: string) => ({ id, created_at }) as Message;
    const merged = mergeMessages([m('a', '1'), m('b', '2')], [m('b', '2'), m('c', '3')]);
    expect(merged.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });
  it('uses no em dashes', () => {
    expect(JSON.stringify([CONSULT_COPY, ROOM_LABELS])).not.toContain('—');
  });
});
