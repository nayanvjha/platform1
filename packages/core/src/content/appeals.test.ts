import { describe, expect, it } from 'vitest';
import { EMAIL_CODES, SMS_CODES } from '../notification-channels';
import { isPushCode } from '../push';
import {
  hideReasonText,
  ntf33RightsHeld,
  ntf66AppealDecided,
  ntf66RightsHoldEnded,
  removalReasonText,
} from './appeals';

describe('appeal words (PT-10 part 3)', () => {
  it('gives every decision a whole plain sentence and never a code', () => {
    for (const kind of ['government_order', 'ncii', 'rights_holder', 'other', 'new_kind']) {
      expect(removalReasonText(kind)).toMatch(/^We removed it .+\.$/);
      expect(removalReasonText(kind)).not.toContain('_');
    }
    expect(hideReasonText('copyright')).toBe('We hid it because of a copyright complaint.');
    expect(hideReasonText('new_code')).toBe('We hid it because of a review by our team.');
  });

  it('says what really happened, and stays in the app', () => {
    expect(ntf66AppealDecided('photo', 'hidden', null).body).toContain('stays hidden');
    expect(ntf66AppealDecided('photo', 'restoring', null).body).toContain('a few minutes');
    expect(ntf66AppealDecided('project', 'restored_not_public', null).body).toContain(
      'not public yet',
    );
    expect(isPushCode('NTF-66')).toBe(false);
    expect(Object.keys({ ...EMAIL_CODES, ...SMS_CODES })).not.toContain('NTF-66');
  });

  it('tells a publisher what is held and where to answer, and never who complained (PT-10 FR-6)', () => {
    const held = ntf33RightsHeld('project', 'Hall in stone', false);
    expect(held.code).toBe('NTF-33');
    expect(held.deepLink).toBe('/account/decisions');
    expect(held.body).toContain('"Hall in stone"');
    expect(held.body).toContain('not deleted');
    expect(held.body).toContain('send us your answer');
    expect(ntf33RightsHeld('photo', 'Hall', true).body).toContain('We have your answer');
    expect(ntf33RightsHeld('board', null, false).body).toContain('your board');
    expect(ntf66RightsHoldEnded('photo', 'Hall', true).body).toBe(
      'A photo in "Hall" is no longer hidden.',
    );
    expect(ntf66RightsHoldEnded('board', null, false).body).toContain('not public now');
    // The push for NTF-33 says "was hidden", so the end of a hold must not carry that code.
    const ended = ntf66RightsHoldEnded('photo', 'Hall', true);
    expect(ended.code).toBe('NTF-66');
    expect([isPushCode(held.code), isPushCode(ended.code)]).toEqual([true, false]);
    for (const c of [held, ntf66RightsHoldEnded('project', null, true)])
      expect(`${c.title} ${c.body}`).not.toMatch(/claimant|_|\u2014|\u2013/);
  });
});
