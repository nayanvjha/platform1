import { AI_COMPLETION_NOTICE, AiCapabilityLive } from '@tatva/contracts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as core from '@tatva/core';
import {
  containsAddress,
  EMAIL_CODES,
  emailCopyProblems,
  emailNoticeCopy,
  ntf40HandoverPackReady,
  phonePathForLink,
  SMS_CODES,
  smsCopyProblems,
  smsNoticeCopy,
} from '@tatva/core';
import { describe, expect, it } from 'vitest';
import { NTF, type InAppCopy } from './catalogue';

describe('NTF-67 Tatva AI run ready (MB-8-T20)', () => {
  it('carries generic text only: no image, no prompt, no output, no run id', () => {
    for (const capability of AiCapabilityLive.options) {
      const copy = NTF.aiRunReady(capability);
      expect(copy).toMatchObject({ code: 'NTF-67', group: 'messages', deepLink: '/ai/history' });
      expect(Object.keys(copy).sort()).toEqual(
        ['body', 'code', 'deepLink', 'group', 'priority', 'title'].sort(),
      );
      expect(copy.body).toBe('Open Tatva to see it.');
      expect(copy.title).toMatch(/is ready$/);
      expect(JSON.stringify(copy)).not.toMatch(
        /https?:|\.(?:png|jpe?g|webp)|[0-9a-f]{8}-[0-9a-f]{4}/i,
      );
    }
  });
});

describe('P14 account standing and report outcomes (7.1)', () => {
  const at = new Date('2026-10-28T06:30:00Z');
  const all = [
    NTF.reportOutcome('dismiss'),
    NTF.reportOutcome('hide'),
    NTF.warning('spam'),
    NTF.suspended('fake_identity'),
    NTF.reinstated(at),
    NTF.signedOutEverywhere(at),
    NTF.publishingSuspended('copyright_repeat'),
    NTF.publishingRestored(),
  ];

  it('uses the 11 and SRS wording', () => {
    expect(NTF.reportOutcome('dismiss').title).toBe(
      'Thank you for your report. We reviewed it and did not find a breach of our rules.',
    );
    expect(NTF.reportOutcome('warn').title).toBe(
      'Thank you for your report. We reviewed it and took action.',
    );
    expect(NTF.suspended('abuse').title).toBe(
      'Your account was suspended. Reason: reports of abusive behaviour from other members.',
    );
    expect(NTF.reinstated(at).title).toBe('Your account was reinstated on 28 October 2026.');
    expect(NTF.publishingRestored().title).toBe('Publishing was restored on your profile.');
  });

  it('never shows a reason code, a dash or a link to the member', () => {
    for (const copy of all) {
      expect(copy.code).toMatch(/^NTF-(32|34|35|36|53|54|55)$/);
      expect(copy.title).not.toMatch(/_|—|–|https?:/);
      expect(copy.deepLink === null || copy.deepLink.startsWith('/')).toBe(true);
    }
    expect(NTF.warning('not_a_code').title).toContain('Reason: a review by our team.');
  });

  it('keeps NTF-32 in-app and opens the notification centre, and NTF-53 in the locked security group', () => {
    expect(NTF.reportOutcome('suspend')).toMatchObject({ group: 'safety', deepLink: null });
    expect(NTF.signedOutEverywhere(at)).toMatchObject({ code: 'NTF-53', group: 'security' });
  });
});

describe('NTF-77 and NTF-78 plan sharing and comments (BF-140, DS-059, DS-060)', () => {
  const plan = '6f1c2f9e-6c5b-4e8a-9a51-3a1d1b2c4d5e';
  const thread = '7a1c2f9e-6c5b-4e8a-9a51-3a1d1b2c4d5e';
  it('names the first name only and opens the web Plan Studio', () => {
    expect(NTF.planShared('Asha', plan)).toMatchObject({
      code: 'NTF-77',
      group: 'messages',
      title: 'Asha shared a plan with you',
    });
    expect(NTF.planComment('Ravi', 'mention', plan, thread)).toMatchObject({
      code: 'NTF-78',
      group: 'messages',
      body: null,
      deepLink: `/studio/plan/${plan}?thread=${thread}`,
    });
    expect(NTF.planComment('Ravi', 'reply', plan, thread).title).toBe(
      'Ravi replied to a comment on a plan',
    );
    expect(NTF.planComment('Ravi', 'thread', plan, thread).title).toBe(
      'Ravi commented on your plan',
    );
  });
});

describe('NTF-41 job closed (Scenario 2 W4.03)', () => {
  const job = '6f1c2f9e-6c5b-4e8a-9a51-3a1d1b2c4d5e';
  it('tells the professional the job closed, opens the job, and says nothing about money moving', () => {
    const copy = NTF.projectClosed('Priya', 'Kitchen and living room', job);
    expect(copy).toEqual({
      code: 'NTF-41',
      group: 'messages',
      priority: 'normal',
      title: 'Priya accepted handover. Kitchen and living room is closed.',
      body: 'The record and the handover pack stay in Tatva for you both.',
      deepLink: `/record/${job}`,
    });
    expect(JSON.stringify(copy)).not.toMatch(/paid|payment|due|\u2014|\u2013/i);
  });
});

describe('UX-07 job words', () => {
  const p = '7f1c2b8e-6c1a-4c55-9a4b-0d7a1a2b3c4d';

  it('says Job only when asked', () => {
    expect(NTF.projectProposed('Ankit', 'Kitchen', p).title).toBe(
      'Ankit proposed a project: Kitchen',
    );
    expect(NTF.projectProposed('Ankit', 'Kitchen', p, true).title).toBe(
      'Ankit proposed a job: Kitchen',
    );
    expect(NTF.projectCancelled('Kitchen', p).title).toBe('Project cancelled: Kitchen');
    expect(NTF.projectCancelled('Kitchen', p, true).title).toBe('Job cancelled: Kitchen');
  });
});

it('NTF-96 says snag for a snag and issue for an issue', () => {
  const title = (kind: 'snag' | 'issue') =>
    NTF.issueRaised('Priya Kapoor', kind, 'Hinge loose', 'p', 'i').title;
  expect(title('snag')).toBe('Priya Kapoor added a snag: Hinge loose');
  expect(title('issue')).toBe('Priya Kapoor added an issue: Hinge loose');
});

describe('email copy over the catalogue (Scenario 2 W4.05)', () => {
  const p = '7f1c2b8e-6c1a-4c55-9a4b-0d7a1a2b3c4d';
  const m = '0d7a1a2b-6c1a-4c55-9a4b-7f1c2b8e3c4d';
  const every: InAppCopy[] = [
    NTF.projectProposed('Ankit Sharma', 'Kitchen and living room', p),
    NTF.estimateToReview('Ankit Sharma', 'Kitchen and living room', p, false),
    NTF.estimateToReview('Ankit Sharma', 'Kitchen and living room', p, true),
    NTF.estimateAccepted('Priya Kapoor', 'Kitchen and living room', p, false),
    NTF.estimateDeclined('Priya Kapoor', 'Kitchen and living room', p),
    NTF.projectCancelled('Kitchen and living room', p),
    NTF.projectNudge('Ankit Sharma', 'Kitchen and living room', p),
    NTF.sampleToApprove('Flat 4B', p),
    NTF.sampleDecided('Flat 4B', p, false),
    NTF.milestoneSubmitted('Ankit Sharma', 'Kitchen carcass fitted', p, m),
    NTF.milestoneConfirmed('Priya Kapoor', 'Kitchen carcass fitted', p, m),
    NTF.milestoneDateMoved('Ankit Sharma', 'Kitchen carcass fitted', p, m),
    NTF.issueRaised('Priya Kapoor', 'snag', 'Hinge loose', p, m),
    NTF.issueRaised('Priya Kapoor', 'issue', 'Choose grout colour', p, m),
    NTF.issueFixed('Ankit Sharma', 'Hinge loose', p, m),
    NTF.issueReopened('Priya Kapoor', 'Hinge loose', p, m),
    NTF.handoverRequested('Ankit Sharma', 'Kitchen and living room', p),
    NTF.projectClosed('Priya Kapoor', 'Kitchen and living room', p),
    ntf40HandoverPackReady('Kitchen and living room', p),
  ];

  it('every email code has a catalogue builder here, in the messages group', () => {
    expect(new Set(every.map((c) => c.code))).toEqual(new Set(Object.keys(EMAIL_CODES)));
    for (const c of every) expect(c.group, c.code).toBe('messages');
  });

  it('renders each one within the email rules: names and titles, the fixed line, the settings link', () => {
    for (const c of every) {
      const mail = emailNoticeCopy({ code: c.code, title: c.title, deepLink: c.deepLink })!;
      expect(emailCopyProblems(`${mail.subject}\n${mail.text}`), c.code).toEqual([]);
      expect(mail.subject, c.code).toBe(c.title.replace(/\.$/, ''));
      // Never the in-app body (it may grow to name what the other person wrote).
      if (c.body) expect(mail.text, c.code).not.toContain(c.body);
    }
  });
});

describe('SMS codes over the catalogue (Scenario 2 W4.06)', () => {
  const p = '7f1c2b8e-6c1a-4c55-9a4b-0d7a1a2b3c4d';
  const m = '0d7a1a2b-6c1a-4c55-9a4b-7f1c2b8e3c4d';
  const critical: InAppCopy[] = [
    NTF.estimateToReview('Ankit Sharma', 'Kitchen and living room', p, false),
    NTF.planSiteVisitRequested('Priya', m),
    NTF.milestoneSubmitted('Ankit Sharma', 'Kitchen carcass fitted', p, m),
    NTF.handoverRequested('Ankit Sharma', 'Kitchen and living room', p),
    NTF.projectClosed('Priya Kapoor', 'Kitchen and living room', p),
  ];

  it('every SMS code is a real catalogue code in the off-able messages group', () => {
    expect(new Set(critical.map((c) => c.code))).toEqual(new Set(Object.keys(SMS_CODES)));
    for (const c of critical) {
      expect(c.group, c.code).toBe('messages');
      expect(SMS_CODES[c.code]?.group, c.code).toBe(c.group);
    }
  });

  it('the text carries a name and the app link only: never the title, the body or an amount', () => {
    const link = 'https://tatva.in';
    for (const c of critical) {
      const sms = smsNoticeCopy({ code: c.code, name: 'Ankit Sharma', appLink: link })!;
      expect(smsCopyProblems(sms.text, link), c.code).toEqual([]);
      expect(sms.text, c.code).not.toContain('Kitchen');
      if (c.body) expect(sms.text, c.code).not.toContain(c.body);
    }
  });
});

describe('INT-08: every notice link opens a screen on the phone', () => {
  /** Pages only the website has. A link here opens the notification centre on the phone. */
  const WEB_ONLY = ['/studio/plan/review/ID'];

  it('covers every link written in the catalogue', () => {
    const source = readFileSync(join(__dirname, 'catalogue.ts'), 'utf8');
    const links = [
      ...new Set(
        [...source.matchAll(/deepLink: (?:'([^']+)'|`([^`]+)`)/g)].map((m) => (m[1] ?? m[2])!),
      ),
    ];
    expect(links.length).toBeGreaterThan(15);
    const missing = links
      .map((l) => l.replace(/\$\{[^}]+\}/g, 'ID'))
      .filter((l) => !phonePathForLink(l.replace(/ID/g, '7f1c2b8e-6c1a-4c55-9a4b-0d7a1a2b3c4d')))
      .filter((l) => !WEB_ONLY.includes(l));
    expect(missing).toEqual([]);
  });
});

describe('UX-07 AC-1: notices about a job never call it a project', () => {
  it('holds for every notice that opens a job, with the job words on', () => {
    // Every argument is truthy, so the `jobs` flag of the two notices that take it is on.
    const notices = Object.values(NTF).flatMap((make) => {
      try {
        const copy = (make as (...a: unknown[]) => InAppCopy)(
          'Asha',
          'Kitchen',
          'Kitchen',
          'publish',
        );
        return copy?.deepLink?.startsWith('/record/') ? [copy] : [];
      } catch {
        return []; // Notices that take a date; the count below guards the job ones.
      }
    });
    expect(notices.length).toBeGreaterThanOrEqual(15);
    const words = notices.flatMap((n) => [n.title, n.body]).filter((s) => typeof s === 'string');
    expect(words.filter((s) => /\bprojects?\b/i.test(s))).toEqual([]);
  });
});

describe('no notice carries a way to reach somebody, or an amount (INT-08 AC-5)', () => {
  const id = '7f1c2b8e-6c1a-4c55-9a4b-0d7a1a2b3c4d';
  const at = new Date('2026-12-22T06:30:00Z');
  const who = 'Asha';
  const job = 'Kitchen';
  // Every reason staff can give, so a new one is scanned without anybody adding it here.
  const reasons = Object.keys(core.MODERATION_REASON_TEXT);
  const reasonWords = Object.values(core.MODERATION_REASON_TEXT);
  const revocations = [...reasons, ...Object.keys(core.REVOCATION_REASON_TEXT)];
  const decisions = ['publish', 'hold', 'remove'] as const;
  const both = [false, true];
  type Built = { title: string; body: string | null; deepLink?: string | null };

  /** Every builder of catalogue.ts, with each wording it can take. */
  const NOTICES: Record<string, Built[]> = {
    deletionRequested: [NTF.deletionRequested(at)],
    deletionCancelled: [NTF.deletionCancelled()],
    updateTatva: [NTF.updateTatva()],
    aiRunReady: AiCapabilityLive.options.map((c) => NTF.aiRunReady(c)),
    reportOutcome: (['dismiss', 'warn', 'hide', 'suspend'] as const).map((a) =>
      NTF.reportOutcome(a),
    ),
    warning: reasons.map((r) => NTF.warning(r)),
    contentHidden: (
      [
        'message',
        'board',
        'Tatva AI design',
        'question',
        'photo answer',
        'comment',
        'page',
      ] as const
    ).flatMap((kind) => reasons.map((r) => NTF.contentHidden(kind, r, `/messages/${id}`))),
    suspended: reasons.map((r) => NTF.suspended(r)),
    reinstated: [NTF.reinstated(at)],
    signedOutEverywhere: [NTF.signedOutEverywhere(at)],
    publishingSuspended: reasons.map((r) => NTF.publishingSuspended(r)),
    publishingRestored: [NTF.publishingRestored()],
    projectProposed: both.map((jobs) => NTF.projectProposed(who, job, id, jobs)),
    estimateToReview: both.map((change) => NTF.estimateToReview(who, job, id, change)),
    estimateAccepted: both.map((change) => NTF.estimateAccepted(who, job, id, change)),
    estimateDeclined: [NTF.estimateDeclined(who, job, id)],
    projectCancelled: both.map((jobs) => NTF.projectCancelled(job, id, jobs)),
    projectNudge: [NTF.projectNudge(who, job, id)],
    planShared: [NTF.planShared(who, id)],
    planComment: (['thread', 'reply', 'mention'] as const).map((kind) =>
      NTF.planComment(who, kind, id, id),
    ),
    planReviewRequested: [NTF.planReviewRequested(who, id)],
    planReviewSubmitted: [NTF.planReviewSubmitted(who, id)],
    planReviewWithdrawn: [NTF.planReviewWithdrawn(who)],
    planSiteVisitRequested: [NTF.planSiteVisitRequested(who, id)],
    planSiteVisitSubmitted: [NTF.planSiteVisitSubmitted(who, id)],
    planApprovalWaiting: [NTF.planApprovalWaiting(who, `/plans/${id}`)],
    planApprovalComplete: [NTF.planApprovalComplete(`/plans/${id}`)],
    projectInvited: [NTF.projectInvited(who)],
    boardInvited: [NTF.boardInvited(who)],
    designSent: [NTF.designSent(who, true, id), NTF.designSent(who, false, id)],
    projectInviteAccepted: [NTF.projectInviteAccepted(who, id)],
    projectMemberRemoved: [NTF.projectMemberRemoved()],
    canvasComment: (['thread', 'reply', 'mention'] as const).map((kind) =>
      NTF.canvasComment(who, kind, id, id),
    ),
    canvasInvite: (['viewer', 'commenter'] as const).map((role) =>
      NTF.canvasInvite(who, job, role, id),
    ),
    planQuoteStale: [NTF.planQuoteStale(1, 2, id)],
    sampleToApprove: [NTF.sampleToApprove(job, id)],
    sampleDecided: both.map((ok) => NTF.sampleDecided(job, id, ok)),
    milestoneSubmitted: both.map((nudge) => NTF.milestoneSubmitted(who, job, id, id, nudge)),
    milestoneConfirmed: [NTF.milestoneConfirmed(who, job, id, id)],
    milestoneDateMoved: [NTF.milestoneDateMoved(who, job, id, id)],
    issueRaised: (['snag', 'issue'] as const).map((kind) =>
      NTF.issueRaised(who, kind, 'Hinge loose', id, id),
    ),
    issueFixed: both.map((nudge) => NTF.issueFixed(who, 'Hinge loose', id, id, nudge)),
    issueReopened: [NTF.issueReopened(who, 'Hinge loose', id, id)],
    portfolioConsentRequested: [NTF.portfolioConsentRequested(who, id)],
    handoverRequested: [NTF.handoverRequested(who, job, id)],
    projectClosed: [NTF.projectClosed(who, job, id)],
    reviewReceived: [NTF.reviewReceived(job, id)],
    reviewDecided: decisions.map((d) => NTF.reviewDecided(d, job, id)),
    reviewDisputeDecided: decisions.map((d) => NTF.reviewDisputeDecided(d, job, id)),
  };

  /** The builders `@tatva/core` shares with the worker, the push wording of NTF-16 included. */
  const SHARED: Record<string, Built[]> = {
    ntf08SlaPassed: [core.ntf08SlaPassed(id, 30)],
    ntf10Verified: [true, false].map((l) => core.ntf10Verified(l)),
    ntf11NeedsMore: [1, 3].map((n) => core.ntf11NeedsMore(n)),
    ntf12Rejected: [...Object.values(core.VERIFICATION_REASON_TEXT), ...reasonWords].map((t) =>
      core.ntf12Rejected(t),
    ),
    ntf13Revoked: revocations.map((r) => core.ntf13Revoked(r)),
    ntf14PortfolioImageHeld: [core.ntf14PortfolioImageHeld(job, id)],
    ntf15PortfolioProjectHidden: reasons.map((r) =>
      core.ntf15PortfolioProjectHidden(job, id, core.reasonText(r)),
    ),
    ntf15PortfolioProjectAutoHidden: [core.ntf15PortfolioProjectAutoHidden(job, id)],
    ntf16NewEnquiry: [core.ntf16NewEnquiry(who, id)],
    ntf16Push: [
      core.ntf16Push(who, 'Interior design', 'Gurugram'),
      core.ntf16Push(who, null, null),
    ],
    ntf17NewMessage: [core.ntf17NewMessage(who, id)],
    ntf18EnquiryDeclined: (Object.keys(core.DECLINE_REASON_LABEL) as core.DeclineReasonCode[]).map(
      (r) => core.ntf18EnquiryDeclined(who, r, id),
    ),
    ntf25PhotoQuestion: [core.ntf25PhotoQuestion(job, 48)],
    ntf29QuestionUpdate: (['answered', 'declined', 'expired'] as const).map((o) =>
      core.ntf29QuestionUpdate(o, job),
    ),
    ntf44FollowedHome: [0, 2].map((more) => core.ntf44FollowedHome(who, job, more)),
    ntf66AppealDecided: (['hidden', 'restored', 'restoring', 'restored_not_public'] as const).map(
      (state) => core.ntf66AppealDecided('photo', state, '/notifications'),
    ),
    ntf71IdeasExcluded: [core.ntf71IdeasExcluded(id)],
    ntf71IdeasIncluded: [core.ntf71IdeasIncluded(id)],
    ntf72TagRemoved: [core.ntf72TagRemoved('Modular', id)],
    ntf73ContentRemoved: [core.ntf73ContentRemoved(id)],
    ntf26EstimateViewed: [core.ntf26EstimateViewed(who, job, id)],
    ntf27MilestoneDue: [core.ntf27MilestoneDue('Cabinets fitted', job, id, id)],
    ntf28LeadWaiting: [core.ntf28LeadWaiting(id)],
    ntf33PortfolioPhotoHidden: [core.ntf33PortfolioPhotoHidden(id)],
    ntf33MessageUnderReview: [core.ntf33MessageUnderReview(id)],
    ntf33PublicationUnderReview: [core.ntf33PublicationUnderReview()],
    ntf33PhotoUnderReview: [core.ntf33PhotoUnderReview(job, id)],
    ntf33PhotoQuestionUnderReview: (['question', 'answer'] as const).map((half) =>
      core.ntf33PhotoQuestionUnderReview(half),
    ),
    ntf33BoardCommentUnderReview: [core.ntf33BoardCommentUnderReview()],
    ntf33CanvasCommentUnderReview: [core.ntf33CanvasCommentUnderReview()],
    ntf33RightsHeld: (['photo', 'project', 'board'] as const).flatMap((c) => [
      core.ntf33RightsHeld(c, job, false),
      core.ntf33RightsHeld(c, null, true),
    ]),
    ntf66RightsHoldEnded: [true, false].map((back) =>
      core.ntf66RightsHoldEnded('board', job, back),
    ),
    ntf40HandoverPackReady: [core.ntf40HandoverPackReady(job, id)],
    ntf49ChangeApproved: Object.keys(core.PROPOSED_FIELD_LABEL).map((f) =>
      core.ntf49ChangeApproved(f),
    ),
    ntf50ChangeNotApproved: [...Object.values(core.VERIFICATION_REASON_TEXT), ...reasonWords].map(
      (t) => core.ntf50ChangeNotApproved('gstin', t),
    ),
    ntf51Reinstated: [true, false].map((l) => core.ntf51Reinstated(l)),
    ntf56JobStarted: [core.ntf56JobStarted(who, job, id)],
    ntf67AiRunReady: Object.values(AI_COMPLETION_NOTICE).map((t) => core.ntf67AiRunReady(t)),
    ntf64ClaimDecided: (['verified', 'rejected'] as const).map((d) => core.ntf64ClaimDecided(d)),
    ntf69PictureApproved: (['profile_photo', 'logo'] as const).map((p) =>
      core.ntf69PictureApproved(p),
    ),
    ntf69PictureRefused: both.map((earlier) => core.ntf69PictureRefused('logo', earlier)),
    ntf69ProjectPhotosApproved: both.map((live) => core.ntf69ProjectPhotosApproved(job, id, live)),
  };

  /** What a phone shows: every code that pushes, with job words on and off. */
  const inputs = (code: string, jobWords: boolean): core.PushInput[] => {
    if (code === 'NTF-15') return [{ code, projectTitle: job, jobWords }];
    if (code === 'NTF-16')
      return [
        { code, homeownerFirstName: who, category: 'Interior design', locality: 'Gurugram' },
        { code, homeownerFirstName: who, category: null, locality: null },
      ].map((i) => ({ ...i, jobWords }));
    if (code === 'NTF-17')
      return [1, 3].map((unread) => ({ code, senderLabel: who, unread, jobWords }));
    if (code === 'NTF-18')
      return (Object.keys(core.DECLINE_REASON_LABEL) as core.DeclineReasonCode[]).map((reason) => ({
        code,
        professionalLabel: who,
        reason,
        jobWords,
      }));
    return [{ code, jobWords }];
  };
  const PUSHES: Record<string, Built[]> = {
    ...Object.fromEntries(
      Object.keys(core.PUSH_CODES).map((code) => [
        `push ${code}`,
        both.flatMap((jobs) =>
          inputs(code, jobs).map((i) => core.pushCopy(i) ?? { title: '', body: null }),
        ),
      ]),
    ),
    heldPushSummary: [2, 25].map((n) => core.heldPushSummary(n)),
  };

  const SCANS = {
    phone: /(?<!\d)(?:\+?91[ -]?)?[6-9]\d{4}[ -]?\d{5}(?!\d)/,
    email: /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
    address:
      /(?<!\d)[1-9]\d{2} ?\d{3}(?!\d)|\b(?:flat|house|plot|road|street|marg|lane|nagar|colony|sector)\b/i,
    rupees: /\u20b9|\bRs\b\.?|\bINR\b|\brupees?\b|\bpaise\b|\blakh\b/i,
  };
  const hits = (text: string) =>
    Object.entries(SCANS).flatMap(([kind, re]) => (re.test(text) ? [kind] : []));

  it('covers every builder there is, so a new one fails here (INT-08 AC-5)', () => {
    expect(Object.keys(NOTICES).sort()).toEqual(Object.keys(NTF).sort());
    const shared = Object.entries(core)
      .filter(([k, v]) => /^ntf\d/.test(k) && !k.endsWith('DedupeKey') && typeof v === 'function')
      .map(([k]) => k);
    expect(Object.keys(SHARED).sort()).toEqual(shared.sort());
    // The loops over reasons and push codes are not empty, and every code has words to scan.
    expect(reasons.length).toBeGreaterThan(5);
    expect(Object.keys(core.PUSH_CODES).length).toBeGreaterThan(20);
    for (const [name, built] of Object.entries(PUSHES))
      for (const n of built) expect(n.title, name).not.toBe('');
  });

  it('holds no phone, email, address or rupee amount in any of them (INT-08 AC-5)', () => {
    // The scan itself sees each kind.
    expect(hits('Call 98765 43210')).toEqual(['phone']);
    expect(hits('asha@example.com')).toEqual(['email']);
    expect(hits('MG Road')).toEqual(['address']);
    expect(hits('Rs 450')).toEqual(['rupees']);
    expect(hits('\u20b9450')).toEqual(['rupees']);
    for (const [name, built] of Object.entries({ ...NOTICES, ...SHARED, ...PUSHES })) {
      expect(built.length, name).toBeGreaterThan(0);
      for (const n of built) {
        // Ids in a link are digits that nobody typed.
        const link = (n.deepLink ?? '').replaceAll(id, '');
        const text = `${n.title}\n${n.body ?? ''}\n${link}`;
        expect(hits(text), `${name}: ${text}`).toEqual([]);
        expect(containsAddress(text), name).toBe(false);
      }
    }
  });
});
