/**
 * PT-10 part 3 (FR-7): the words a member reads about a decision on their content and about their
 * appeal. Never who reported or claimed it, never a code, never the staff reason. The wording waits
 * for counsel (CQ-05, CQ-07) with the switch `mvx_moderation_appeals`.
 */
import { reasonText } from '../admin-ops';

const REMOVAL_REASON: Readonly<Record<string, string>> = {
  government_order: 'We removed it after a legal request.',
  ncii: 'We removed it because it may show someone in a private way without their agreement.',
  rights_holder: 'We removed it after a complaint about who owns it.',
};

/** Why a removal request took content down, as one plain sentence. */
export const removalReasonText = (kind: string) =>
  REMOVAL_REASON[kind] ?? 'We removed it after a review by our team.';

/** Why a decision on a report hid content, as one plain sentence. */
export const hideReasonText = (reasonCode: string) =>
  `We hid it because of ${reasonText(reasonCode)}.`;

const CONTENT: Readonly<Record<string, string>> = {
  photo: 'photo',
  project: 'project',
  board: 'board',
  message: 'message',
  ai_design: 'Tatva AI design',
  photo_question: 'question',
  photo_answer: 'answer',
};

interface AppealCopy {
  code: string;
  group: 'safety';
  priority: 'high';
  title: string;
  body: string;
  deepLink: string | null;
}

/**
 * NTF-66, in-app only: the outcome of an appeal. The body is true for what really happened to the
 * content (contracts `AppealContentState`).
 */
export function ntf66AppealDecided(
  content: string,
  state: 'hidden' | 'restored' | 'restoring' | 'restored_not_public',
  deepLink: string | null,
): AppealCopy {
  const what = CONTENT[content] ?? 'content';
  const base = { code: 'NTF-66', group: 'safety', priority: 'high', deepLink } as const;
  if (state === 'hidden') {
    return {
      ...base,
      title: 'We looked at your appeal and our decision stays.',
      body: `A different person on our team checked it. Your ${what} stays hidden.`,
    };
  }
  const body = {
    restored: `Your ${what} is back.`,
    restoring: `We are putting your ${what} back. This can take a few minutes.`,
    restored_not_public: `The hold on your ${what} is gone, but it is not public yet. Open your portfolio to see what is needed.`,
  }[state];
  return { ...base, title: 'We looked at your appeal and changed our decision.', body };
}

export const ntf66DedupeKey = (appealId: string) => `ntf66:${appealId}`;

/**
 * PT-10 part 3, member side: the page listing decisions on the member's own content, the same words
 * on the phone and the web. Wording waits for counsel with the switch.
 */
export const DECISIONS = {
  title: 'Decisions about your content',
  row: 'Decisions about your content',
  intro:
    'When our team hides or removes something of yours, it is listed here with the reason. You can ask once for a different person to look again.',
  empty: 'No decisions about your content.',
  emptyBody: 'If our team ever hides or removes something of yours, you will see why here.',
  failed: "We couldn't load this list.",
  failedBody: 'Check your connection and try again.',
  retry: 'Try again',
  what: (content: string, title: string | null) => {
    const word = CONTENT[content] ?? 'content';
    const named = title && content === 'photo' ? `Your photo in ${title}` : null;
    return named ?? (title ? `Your ${word}, ${title}` : `Your ${word}`);
  },
  decided: (day: string) => `Decided on ${day}`,
  ask: 'Ask for a second look',
  askTitle: 'Ask for a second look',
  askNote:
    'A different person on our team will check the decision. You can ask once, so say everything that matters.',
  reason: 'Why should we look again?',
  reasonHelper: 'Only our team reads this.',
  send: 'Send',
  sending: 'Sending',
  sent: 'Sent. We will tell you what we decide.',
  cancel: 'Cancel',
  needWords: 'Write a few words first.',
  offline: 'Connect to send this.',
  notPossible: 'This can no longer be looked at again.',
  exists: 'You already asked for a second look at this.',
  tooMany: 'Too many requests. Try again later.',
  sendFailed: "We couldn't send this. Your words are kept. Try again.",
  state: {
    requested: 'You asked for a second look. A different person is checking it.',
    upheld: 'We looked again and our decision stays.',
    overturned: 'We looked again and changed our decision.',
  },
} as const;

/** What to say when asking for a second look is refused, by the API's error code. */
export function appealProblemText(code: string | null): string {
  if (code === 'APPEAL_EXISTS') return DECISIONS.exists;
  if (code === 'APPEAL_NOT_POSSIBLE' || code === 'NOT_FOUND') return DECISIONS.notPossible;
  if (code === 'RATE_LIMITED') return DECISIONS.tooMany;
  return DECISIONS.sendFailed;
}

/**
 * PT-10 (FR-6), member side: a complaint about who owns something of the member's, and their one
 * answer to it (a counter-notice), the same words on the phone and the web.
 *
 * AWAITING LEGAL REVIEW: every line below, the statement above all, waits for counsel (CQ-05, CQ-07).
 * `mvx_rights_notice` stays off until the wording is signed. It never says who complained.
 */
export const RIGHTS_CASES = {
  heading: 'Complaints about ownership',
  intro:
    'We received a complaint about who owns something of yours. You can answer once. Our team reads your answer with the complaint.',
  held: 'Hidden from everyone else while we look at this complaint. It is not deleted.',
  received: (day: string) => `Received on ${day}`,
  answered: (day: string) => `You answered on ${day}. Our team is looking at it.`,
  empty: 'Nothing is waiting for your answer.',
  emptyBody: 'If someone tells us that something of yours belongs to them, you can answer here.',
  failed: "We couldn't load the complaints waiting for your answer.",
  answer: 'Answer this',
  sheetTitle: 'Your answer',
  note: 'You can answer once, so say everything that matters: who made it, when, and what lets you show it.',
  text: 'Why is this yours to show?',
  statement: 'What I have written is true, and I have the right to show this.',
  needWords: 'Write a few words first.',
  needStatement: 'Tick the box to confirm this first.',
  sent: 'Sent. Our team will read it.',
  exists: 'You have already answered this.',
  closed: 'This has been decided, so it can no longer be answered.',
  sendFailed: DECISIONS.sendFailed,
} as const;

export type RightsContent = 'photo' | 'project' | 'board';
interface RightsCopy {
  code: 'NTF-33' | 'NTF-66';
  group: 'verification' | 'safety';
  priority: 'high';
  title: string;
  body: string;
  deepLink: string;
}
// Two codes installed apps know. NTF-33 also sends a push, "Some of your content was hidden", so it is
// only for the hold itself; NTF-66, the outcome of a second look, stays in the app.
const RIGHTS_CODE = {
  held: { code: 'NTF-33', group: 'verification' },
  ended: { code: 'NTF-66', group: 'safety' },
} as const;
const rightsCopy = (step: keyof typeof RIGHTS_CODE, title: string, body: string): RightsCopy => ({
  ...RIGHTS_CODE[step],
  priority: 'high',
  title,
  body,
  // The page with the case and the answer form (RIGHTS_CASES).
  deepLink: '/account/decisions',
});
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const named = (content: RightsContent, title: string | null) =>
  !title ? `your ${content}` : content === 'photo' ? `a photo in "${title}"` : `"${title}"`;

/**
 * PT-10 FR-6, to the publisher when staff find a rights notice valid and hold the content.
 * PROPOSED, AWAITING LEGAL REVIEW with `RIGHTS_CASES` (CQ-05, CQ-07); sent only through a route
 * behind `mvx_rights_notice`. Never who complained, nor a deadline.
 */
export function ntf33RightsHeld(
  content: RightsContent,
  title: string | null,
  answered: boolean,
): RightsCopy {
  return rightsCopy(
    'held',
    'Something of yours is hidden after a complaint about who owns it',
    `We've hidden ${named(content, title)} while we look at the complaint. It is not deleted. ${
      answered
        ? 'We have your answer and will read it with the complaint.'
        : 'If it is yours to show, open this to send us your answer. You can answer once.'
    }`,
  );
}

/** PROPOSED, as above: the case ended without a removal. True for what really happened to it. */
export function ntf66RightsHoldEnded(
  content: RightsContent,
  title: string | null,
  back: boolean,
): RightsCopy {
  return rightsCopy(
    'ended',
    'We have looked at the complaint about who owns something of yours',
    back
      ? `${sentence(named(content, title))} is no longer hidden.`
      : `We no longer hold ${named(content, title)} for this complaint, but it is not public now.`,
  );
}

export const rightsHoldDedupeKey = (removalId: string, step: 'held' | 'ended') =>
  `rights-hold:${removalId}:${step}`;

/** What to say when an answer to a rights case is refused, by the API's error code. */
export function counterNoticeProblemText(code: string | null): string {
  if (code === 'COUNTER_NOTICE_EXISTS') return RIGHTS_CASES.exists;
  if (code === 'REMOVAL_RESOLVED' || code === 'NOT_FOUND') return RIGHTS_CASES.closed;
  if (code === 'RATE_LIMITED') return DECISIONS.tooMany;
  return RIGHTS_CASES.sendFailed;
}
/** Refusals after which the case cannot be answered any more: the list is read again. */
export const counterNoticeSettled = (code: string | null): boolean =>
  code === 'COUNTER_NOTICE_EXISTS' || code === 'REMOVAL_RESOLVED' || code === 'NOT_FOUND';
