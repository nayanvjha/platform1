import { describe, expect, it } from 'vitest';
import { appPageNeeds } from './app-pages';

const ID = '00000000-0000-4000-8000-0000000e1001';

describe('pages the phone app shows', () => {
  it('knows its pages and their switches', () => {
    expect(appPageNeeds('/firm')).toBe('lab_firms');
    expect(appPageNeeds(`/firm/${ID}/jobs/${ID}/rooms/${ID}?tab=site`)).toBe('lab_firms');
    expect(appPageNeeds(`/studio/room/send?room=${ID}`)).toBe('lab_send_room');
    expect(appPageNeeds(`/studio/room/quotation?room=${ID}`)).toBe('lab_quote_check');
    expect(appPageNeeds(`/messages/${ID}/room`)).toBe('lab_send_room');
  });
  it.each([
    '/account',
    '/firms',
    '/firm/../account',
    '/firm/%2e%2e/account',
    '//other.test/firm',
    'https://other.test/firm',
    '/firm\\@other.test',
    '/firm?next=https://other.test',
    '/firm#x',
    `/messages/${ID}`,
    '/firm\n/x',
    '',
  ])('refuses %j', (address) => expect(appPageNeeds(address)).toBeNull());
});
