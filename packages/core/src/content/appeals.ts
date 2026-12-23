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
