import { describe, expect, it } from 'vitest';
import { ntf33DedupeKey, ntf33MessageUnderReview, ntf33PhotoUnderReview } from './notifications';
import {
  autoHideOutcome,
  copyrightPublishingSuspended,
  distinctReporters,
  holdReason,
  holdThreshold,
  initialSeverity,
  REPORT_REASONS,
  reportReasons,
  reportNoteProblem,
  reportTitle,
  type ReportReason,
} from './safety';

describe('safety rules (P10)', () => {
  it('lists the six reasons in the A-22 order with the sheet labels', () => {
    expect(REPORT_REASONS.map((r) => r.label)).toEqual([
      'Spam',
      'Abuse or harassment',
      'Fake or misleading',
      'Copyright',
      'Inappropriate content',
      'Something else',
    ]);
    expect(reportTitle('user', 'Rohit')).toBe('Report Rohit');
    expect(reportTitle('message', 'Rohit')).toBe('Report this message');
    expect(reportTitle('library_design', '')).toBe('Report this design');
    expect(reportTitle('portfolio_project', 'Rohit')).toBe('Report this project');
    expect(reportTitle('portfolio_image', 'Rohit')).toBe('Report this photo');
  });

  it.each([
    ['spam', undefined, null],
    ['spam', '   ', null],
    ['other', undefined, 'required'],
    ['other', '  \n ', 'required'],
    ['other', 'Asked me to pay outside', null],
    ['abuse', 'x'.repeat(1000), null],
    ['abuse', 'x'.repeat(1001), 'too_long'],
    ['abuse', ` ${'x'.repeat(1000)} `, null],
  ] as const)('note rule: %s with %j gives %s', (reason, note, problem) => {
    expect(reportNoteProblem(reason, note)).toBe(problem);
  });

  it('sets severity by reason (SRS rule 19, D-P10-08)', () => {
    const table: [ReportReason, string][] = [
      ['spam', 'normal'],
      ['abuse', 'high'],
      ['fake', 'normal'],
      ['copyright', 'normal'],
      ['inappropriate', 'high'],
      ['other', 'normal'],
    ];
    for (const [reason, severity] of table) expect(initialSeverity(reason)).toBe(severity);
  });

  it('holds content at the threshold once and never hides a person (SAFETY-006, rule 20)', () => {
    expect(distinctReporters(['a', 'a', 'a'])).toBe(1);
    expect(distinctReporters(['a', 'b', 'a', 'c'])).toBe(3);
    const rows: [Parameters<typeof autoHideOutcome>, string][] = [
      [['message', 2, 3, false], 'none'],
      [['message', 3, 3, false], 'hold'],
      [['message', 4, 3, true], 'none'],
      [['portfolio_project', 3, 3, false], 'hold'],
      [['portfolio_image', 5, 3, false], 'hold'],
      [['user', 2, 3, false], 'none'],
      [['user', 3, 3, false], 'raise_only'],
      [['user', 9, 3, false], 'raise_only'],
    ];
    rows.push([['board', 3, 3, false], 'raise_only']);
    // TC-15 (D-EV-01): a library design has no member author and is never held by reports.
    rows.push([['library_design', 3, 3, false], 'raise_only']);
    for (const [args, outcome] of rows) expect(autoHideOutcome(...args)).toBe(outcome);
  });

  it('records the most frequent reason, ties to the earliest (SRS C-23)', () => {
    expect(holdReason(['spam', 'abuse', 'abuse'])).toBe('abuse');
    expect(holdReason(['fake', 'spam', 'other'])).toBe('fake');
    expect(holdReason(['spam', 'abuse', 'abuse', 'spam'])).toBe('spam');
    expect(() => holdReason([])).toThrow();
  });

  it('suspends publishing at two upheld copyright hides (SAFETY-011)', () => {
    expect(copyrightPublishingSuspended([{ restored: false }], 2)).toBe(false);
    expect(copyrightPublishingSuspended([{ restored: false }, { restored: true }], 2)).toBe(false);
    expect(copyrightPublishingSuspended([{ restored: false }, { restored: false }], 2)).toBe(true);
  });

  it('writes the NTF-33 review notices without reasons, reporters or counts (D-P10-22)', () => {
    const msg = ntf33MessageUnderReview('c1');
    expect(msg).toMatchObject({
      code: 'NTF-33',
      group: 'verification',
      priority: 'high',
      title: 'Some of your content is being reviewed',
      deepLink: '/messages/c1',
    });
    const photo = ntf33PhotoUnderReview('Kitchen, Golf Course Road', 'p1');
    expect(photo.body).toContain('"Kitchen, Golf Course Road"');
    expect(photo.deepLink).toBe('/pro/portfolio/p1');
    for (const copy of [msg, photo]) {
      expect(`${copy.title} ${copy.body}`).not.toMatch(/\d|report(ed)? by|spam|abuse|three/i);
    }
    expect(ntf33DedupeKey('m1')).toBe('ntf33:m1');
  });
});

describe('privacy reports (PT-10)', () => {
  it('a privacy report needs one reporter; the others keep the threshold', () => {
    expect(holdThreshold(['spam', 'privacy'], 3)).toBe(1);
    expect(holdThreshold(['spam', 'copyright'], 3)).toBe(3);
    expect(autoHideOutcome('portfolio_project', 1, holdThreshold(['privacy'], 3), false)).toBe(
      'hold',
    );
    expect(autoHideOutcome('user', 1, holdThreshold(['privacy'], 3), false)).toBe('raise_only');
  });

  it('a hold with a privacy report names privacy, and privacy starts high', () => {
    expect(holdReason(['copyright', 'copyright', 'privacy'])).toBe('privacy');
    expect(initialSeverity('privacy')).toBe('high');
  });

  it('the sheet offers privacy only when on, before "Something else"', () => {
    expect(reportReasons(false)).toBe(REPORT_REASONS);
    expect(reportReasons(true).map((r) => r.code)).toEqual([
      'spam',
      'abuse',
      'fake',
      'copyright',
      'inappropriate',
      'privacy',
      'other',
    ]);
  });
});
