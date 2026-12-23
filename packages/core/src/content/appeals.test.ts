import { describe, expect, it } from 'vitest';
import { EMAIL_CODES, SMS_CODES } from '../notification-channels';
import { isPushCode } from '../push';
import { hideReasonText, ntf66AppealDecided, removalReasonText } from './appeals';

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
});
