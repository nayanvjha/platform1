import { describe, expect, it } from 'vitest';
import * as m from './index';
import {
  badgeText,
  compareAppVersions,
  fit,
  JOURNEY_PUSH_CODES,
  OFFABLE_GROUPS,
  PUSH_CODES,
  pushCopy,
  pushCopyProblems,
  pushDecision,
  quietUntil,
  type PushContext,
  type PushInput,
} from './push';

/** Sample inputs per code, long and awkward on purpose, for the lint over the whole catalogue. */
const LONG = 'Venkataraghavan Subramaniam Interior Works and Modular Kitchens';
const samples: PushInput[] = [
  {
    code: 'NTF-16',
    homeownerFirstName: 'Ritu',
    category: 'Interior Designer',
    locality: 'Sector 56',
  },
  { code: 'NTF-16', homeownerFirstName: LONG, category: LONG, locality: LONG },
  { code: 'NTF-16', homeownerFirstName: 'Ritu', category: null, locality: 'Sector 56' },
  { code: 'NTF-17', senderLabel: 'Ananya Sethi', unread: 1 },
  { code: 'NTF-17', senderLabel: LONG, unread: 3 },
  { code: 'NTF-17', senderLabel: '', unread: 1 },
  { code: 'NTF-18', professionalLabel: 'Sethi Design Studio', reason: 'fully_booked' },
  { code: 'NTF-18', professionalLabel: LONG, reason: 'project_size_mismatch' },
  { code: 'NTF-15', projectTitle: 'Builder floor renovation, Sushant Lok' },
  { code: 'NTF-15', projectTitle: `${LONG} ${LONG} ${LONG}` },
  ...[
    'NTF-10',
    'NTF-11',
    'NTF-12',
    'NTF-13',
    'NTF-33',
    'NTF-34',
    'NTF-35',
    'NTF-36',
    'NTF-49',
    'NTF-50',
    'NTF-51',
    'NTF-54',
    'NTF-55',
    'NTF-69',
    'NTF-67',
    'NTF-70',
    'NTF-71',
    'NTF-72',
    'NTF-73',
    'NTF-74',
    'NTF-75',
    'NTF-76',
    'NTF-91',
    'NTF-92',
    'NTF-93',
    'NTF-94',
    'NTF-95',
    'NTF-96',
    'NTF-97',
    'NTF-98',
    'NTF-99',
    'NTF-40',
    'NTF-41',
    'NTF-60',
    'NTF-61',
    'NTF-62',
    'NTF-65',
    'NTF-63',
  ].map((code) => ({ code })),
];

describe('push catalogue (P11)', () => {
  it('draws the main sheet strings', () => {
    expect(pushCopy(samples[0]!)).toEqual({
      title: 'New enquiry from Ritu',
      body: 'About Interior Designer in Sector 56. Open Messages to reply.',
    });
    expect(pushCopy(samples[3]!)).toEqual({ title: 'Ananya Sethi', body: 'Sent you a message.' });
    expect(pushCopy({ code: 'NTF-17', senderLabel: 'Arjun Mehta', unread: 3 })?.body).toBe(
      'Sent you 3 new messages.',
    );
    expect(pushCopy(samples[6]!)).toEqual({
      title: 'Sethi Design Studio cannot take this on',
      body: 'Reason: Fully booked right now. Find other professionals on Tatva.',
    });
    expect(pushCopy(samples[8]!)?.body).toBe(
      '"Builder floor renovation, Sushant Lok" is not public right now. See why.',
    );
    expect(pushCopy({ code: 'NTF-10' })).toEqual({
      title: 'You are verified',
      body: 'Your profile is now visible to homeowners in Gurugram.',
    });
    expect(pushCopy({ code: 'NTF-14' })).toBeNull();
    expect(pushCopy({ code: 'NTF-37' })).toBeNull();
  });

  it('keeps every push within the rules for every sample input', () => {
    for (const s of samples) {
      const copy = pushCopy(s);
      expect({ code: s.code, copy: copy !== null }).toEqual({ code: s.code, copy: true });
      expect({ code: s.code, problems: pushCopyProblems(copy!) }).toEqual({
        code: s.code,
        problems: [],
      });
    }
    expect(pushCopyProblems({ title: 'Call 9876543210', body: 'x' })).toContain('long number');
    expect(pushCopyProblems({ title: 'a', body: 'See https://x.example' })).toContain('link');
    expect(pushCopyProblems({ title: 'a', body: 'mail a@b.in' })).toContain('email sign');
  });

  it('fits long names at a word boundary', () => {
    expect(fit('short', 10)).toBe('short');
    expect(fit('Venkataraghavan Subramaniam', 20)).toBe('Venkataraghavan…');
    expect(fit('x'.repeat(30), 10)).toBe(`${'x'.repeat(9)}…`);
  });

  it('maps codes to groups and Android channels; only messages can be turned off', () => {
    expect(PUSH_CODES['NTF-17']).toEqual({ group: 'messages', channel: 'messages' });
    expect(PUSH_CODES['NTF-10']).toEqual({ group: 'verification', channel: 'account' });
    expect(PUSH_CODES['NTF-70']).toEqual({ group: 'account', channel: 'account' });
    expect([...OFFABLE_GROUPS]).toEqual(['messages']);
  });

  const ctx = (over: Partial<PushContext> = {}): PushContext => ({
    code: 'NTF-17',
    recipientState: 'active',
    blocked: false,
    groupEnabled: true,
    consented: true,
    deviceReady: true,
    recentlyRead: false,
    ...over,
  });

  it.each([
    [{}, 'send'],
    [{ code: 'NTF-14' }, 'not_pushable'],
    [{ recipientState: 'deleted' }, 'recipient_inactive'],
    [{ blocked: true }, 'blocked'],
    [{ recipientState: 'suspended' }, 'recipient_inactive'],
    [{ groupEnabled: false }, 'preference_off'],
    [{ consented: false }, 'consent_withdrawn'],
    [{ deviceReady: false }, 'no_device'],
    [{ recentlyRead: true }, 'recently_read'],
    [{ code: 'NTF-10', groupEnabled: false, consented: false }, 'send'],
    [{ code: 'NTF-13', recipientState: 'suspended' }, 'send'],
    [{ code: 'NTF-10', recentlyRead: true }, 'send'],
  ] as const)('decides %j as %s', (over, outcome) => {
    expect(pushDecision(ctx(over as Partial<PushContext>))).toBe(outcome);
  });

  it('caps badges and compares versions', () => {
    expect(badgeText(0, 9)).toBeNull();
    expect(badgeText(9, 9)).toBe('9');
    expect(badgeText(10, 9)).toBe('9+');
    expect(badgeText(100, 99)).toBe('99+');
    expect(compareAppVersions('0.1.0', '0.2.0')).toBe(-1);
    expect(compareAppVersions('0.10.0', '0.9.0')).toBe(1);
    expect(compareAppVersions('1.0', '1.0.0')).toBe(0);
  });
});

describe('push deep links (D-P11-14)', () => {
  const id = '7f1c2b8e-6c1a-4c55-9a4b-0d7a1a2b3c4d';
  it('every pushed code links to a known app route', () => {
    const links: [string, string][] = [
      ['NTF-10', m.ntf10Verified().deepLink],
      ['NTF-11', m.ntf11NeedsMore(1).deepLink],
      ['NTF-12', m.ntf12Rejected('x').deepLink],
      ['NTF-13', m.ntf13Revoked('documents_invalid').deepLink],
      ['NTF-15', m.ntf15PortfolioProjectAutoHidden('Kitchen', id).deepLink],
      ['NTF-16', m.ntf16NewEnquiry('Asha', id).deepLink],
      ['NTF-17', m.ntf17NewMessage('Asha', id).deepLink],
      ['NTF-18', m.ntf18EnquiryDeclined('Meera', 'fully_booked', id).deepLink],
      ['NTF-33', m.ntf33MessageUnderReview(id).deepLink],
      ['NTF-33', m.ntf33PortfolioPhotoHidden(id).deepLink],
      ['NTF-49', m.ntf49ChangeApproved('bio').deepLink],
      ['NTF-50', m.ntf50ChangeNotApproved('bio', 'x').deepLink],
      ['NTF-51', m.ntf51Reinstated().deepLink],
      ['NTF-69', m.ntf69PictureApproved('logo').deepLink],
      ['NTF-69', m.ntf69PictureRefused('profile_photo', false).deepLink],
      ['NTF-69', m.ntf69ProjectPhotosApproved('Kitchen', id, false).deepLink],
      ['NTF-70', '/app/update'],
      ['NTF-71', `/record/${id}`],
      ['NTF-65', '/boards/invitations'],
      ['NTF-63', `/rooms/sent-to-me/${id}`],
    ];
    for (const [code, link] of links) {
      expect(m.isPushCode(code), code).toBe(true);
      expect(m.routeForLink(link), `${code} ${link}`).not.toBeNull();
    }
    // INT-08: the job pages, projects, Tatva AI runs and account deletion.
    for (const link of [
      `/record/${id}/milestones/${id}`,
      `/record/${id}/issues/${id}`,
      `/record/${id}/handover`,
      '/projects',
      `/projects/${id}`,
      '/ai/history',
      '/account/delete',
    ]) {
      expect(m.routeForLink(link), link).not.toBeNull();
      expect(m.phonePathForLink(link)).toBe(link);
    }
    expect(m.routeForLink(`/record/${id}/edit`)).toBeNull();
    expect(m.routeForLink(`/record/${id}/milestones/${id}?next=https://example.com`)).toBeNull();
    expect(m.routeForLink('/admin/verifications/1')).toBeNull();
    // PT-10: NTF-66 is never pushed; its in-app row opens the decisions list.
    expect(m.routeForLink('/account/decisions')).toBe('/account/decisions');
    // HZ-03: NTF-64 is never pushed; its in-app row opens the claims.
    expect(m.routeForLink('/pro/claims')).toBe('/pro/claims');
    expect(m.isPushCode('NTF-64')).toBe(false);
    // BF-151: a home plan opens the read-only viewer; the sheet flag is not a push link.
    expect(m.routeForLink(`/plans/${id}`)).toBe('/plans/[id]');
    expect(m.routeForLink(`/plans/${id}/edit`)).toBeNull();
    // MB-07: a moodboard, and a comment on it.
    expect(m.routeForLink(`/canvas/${id}`)).toBe('/canvas/[id]');
    expect(m.routeForLink(`/canvas/${id}?thread=${id}`)).toBe('/canvas/[id]');
    expect(m.routeForLink(`/canvas/${id}?next=https://example.com`)).toBeNull();
    expect(m.routeForLink(`/plans/${id}?sheet=1`)).toBeNull();
    expect(m.routeForLink(null)).toBeNull();
  });

  it('a plan notice opens the phone viewer; a review and an unknown page do not', () => {
    for (const link of [
      `/studio/plan/${id}`,
      `/studio/plan/${id}?thread=${id}`,
      `/studio/plan/projects?plan=${id}`,
    ]) {
      expect(m.phonePathForLink(link), link).toBe(`/plans/${id}`);
    }
    expect(m.phonePathForLink(`/studio/plan/review/${id}`)).toBeNull();
    expect(m.phonePathForLink(`/studio/plan/${id}?next=https://example.com`)).toBeNull();
    expect(m.phonePathForLink('https://example.com')).toBeNull();
    expect(m.phonePathForLink(null)).toBeNull();
  });
});

describe('UX-07 job words', () => {
  it('says job on the record pushes only while the switch is on', () => {
    for (const code of ['NTF-71', 'NTF-73', 'NTF-74', 'NTF-75']) {
      const off = pushCopy({ code })!;
      const on = pushCopy({ code, jobWords: true })!;
      expect(`${off.title} ${off.body}`).toMatch(/project/);
      expect(`${on.title} ${on.body}`).toMatch(/job/);
      expect(`${on.title} ${on.body}`).not.toMatch(/project/);
      expect(pushCopyProblems(on)).toEqual([]);
    }
    expect(pushCopy({ code: 'NTF-41', jobWords: true })).toEqual(pushCopy({ code: 'NTF-41' }));
  });
});

describe('quiet hours for job notices (INT-08 FR-7)', () => {
  it.each([
    // India is UTC + 5:30.
    ['2026-12-23T15:29:59Z', null], // 20:59:59
    ['2026-12-23T15:30:00Z', '2026-12-24T02:30:00.000Z'], // 21:00, held to 08:00 the next day
    ['2026-12-23T18:29:00Z', '2026-12-24T02:30:00.000Z'], // 23:59
    ['2026-12-23T18:31:00Z', '2026-12-24T02:30:00.000Z'], // 00:01, the same morning
    ['2026-12-24T02:29:59Z', '2026-12-24T02:30:00.000Z'], // 07:59:59
    ['2026-12-24T02:30:00Z', null], // 08:00
    ['2026-12-31T16:00:00Z', '2027-01-01T02:30:00.000Z'], // across the new year
  ])('%s waits until %s', (now, until) => {
    expect(quietUntil(new Date(now))?.toISOString() ?? null).toBe(until);
  });

  it('holds only pushed job notices, never a message, an enquiry or a locked group', () => {
    for (const code of JOURNEY_PUSH_CODES) expect(PUSH_CODES[code]?.group, code).toBe('messages');
    for (const code of ['NTF-16', 'NTF-17', 'NTF-18', 'NTF-10', 'NTF-33', 'NTF-35', 'NTF-70'])
      expect(JOURNEY_PUSH_CODES.has(code), code).toBe(false);
  });

  it('NTF-56 stays in the app; NTF-67 says which run is ready in words only', () => {
    expect(m.isPushCode('NTF-56')).toBe(false);
    expect(m.ntf56JobStarted('Meera Shah', 'Kitchen', 'p')).toMatchObject({
      title: 'Kitchen has started',
      deepLink: '/record/p',
    });
    expect(m.isPushCode('NTF-67') && m.JOURNEY_PUSH_CODES.has('NTF-67')).toBe(true);
    expect(m.phonePathForLink(m.ntf67AiRunReady({ title: 'a', body: 'b' }).deepLink)).toBe(
      '/ai/history',
    );
  });

  it('overnight, a design among the updates is not called a job', () => {
    expect(m.heldPushSummary(2).title).toBe('2 updates on your jobs');
    expect(m.heldPushSummary(2, false).title).toBe('2 updates in Tatva');
  });

  it('a member is away after 15 seconds without a request, and never once they saw the result', () => {
    const done = 1_000_000;
    const check = done + m.AI_READY_CHECK_MS;
    expect(m.awayWhenReady(null, done, check)).toBe(true);
    expect(m.awayWhenReady(done - 1, done, check)).toBe(true);
    // They asked again after it finished: the open screen has it.
    expect(m.awayWhenReady(done + 1, done, check)).toBe(false);
    // Checked early: still inside the 15 seconds.
    expect(m.awayWhenReady(done - 1, done, done + 14_000)).toBe(false);
  });

  it('NTF-26 stays in the app; NTF-27 names no amount', () => {
    expect(m.isPushCode('NTF-26')).toBe(false);
    const due = m.ntf27MilestoneDue('Carcass', 'Kitchen', 'p', 'm');
    expect(due).toMatchObject({ code: 'NTF-27', deepLink: '/record/p/milestones/m' });
    expect(JSON.stringify([due, m.ntf26EstimateViewed('Asha', 'Kitchen', 'p')])).not.toMatch(
      /₹|Rs|paise|—/,
    );
  });
});
