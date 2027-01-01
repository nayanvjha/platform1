/**
 * Notification copy shared by the API and the worker (D-P6-12, MVP-D-100: constants in code).
 * Wording from 11 §2 (NTF catalogue). Plain values only, so this package stays free of
 * framework and schema imports; the API's `InAppCopy` type accepts these objects as they are.
 */

export interface SharedInAppCopy {
  code: string;
  /** A `NotificationGroup` value from `@tatva/contracts` (`ops` only for staff rows). */
  group: 'verification' | 'ops' | 'messages';
  priority: 'low' | 'normal' | 'high' | 'critical';
  title: string;
  body: string | null;
  deepLink: string;
}

/** Deep link of P-14 for one project (11 NTF-14 and NTF-33: `/pro/portfolio/[projectId]`). */
export const portfolioProjectLink = (projectId: string) => `/pro/portfolio/${projectId}`;

/**
 * NTF-14: a portfolio image is held for review (flagged by an automated moderator). In-app only,
 * locked group G2 ("Verification, moderation and account standing"), priority low. Dedupe
 * `ntf14:{image_id}`. Never sent while a photo simply waits for staff review (addendum B4).
 */
export function ntf14PortfolioImageHeld(projectTitle: string, projectId: string): SharedInAppCopy {
  return {
    code: 'NTF-14',
    group: 'verification',
    priority: 'low',
    title: `We are checking an image in "${projectTitle}" before it can be public.`,
    body: 'You do not need to do anything.',
    deepLink: portfolioProjectLink(projectId),
  };
}

export const ntf14DedupeKey = (imageId: string) => `ntf14:${imageId}`;

/**
 * NTF-15: a portfolio project was hidden by a moderation decision (11 NTF-15, in-app "decision"
 * copy). Priority high, group G2. Dedupe `ntf15:{moderation_action_id}`. Nothing triggers it in
 * P6: report decisions arrive with P10 and P14 (addendum B4), which call this.
 */
export function ntf15PortfolioProjectHidden(
  projectTitle: string,
  projectId: string,
  reasonText: string,
): SharedInAppCopy {
  return {
    code: 'NTF-15',
    group: 'verification',
    priority: 'high',
    title: `"${projectTitle}" was hidden from your profile. Reason: ${reasonText}.`,
    body: null,
    deepLink: portfolioProjectLink(projectId),
  };
}

/** NTF-15 in-app "auto-hide" copy: hidden after reports from three distinct members (FND-SAFE-3). */
export function ntf15PortfolioProjectAutoHidden(
  projectTitle: string,
  projectId: string,
): SharedInAppCopy {
  return {
    code: 'NTF-15',
    group: 'verification',
    priority: 'high',
    title: `"${projectTitle}" is hidden while we review reports about it.`,
    body: null,
    deepLink: portfolioProjectLink(projectId),
  };
}

export const ntf15DedupeKey = (moderationActionId: string) => `ntf15:${moderationActionId}`;

/**
 * NTF-33 for a portfolio photo removed by staff on Image review (D-P6-25, P6-N7): "A {content_type}
 * you posted was hidden." with content type "photo". The "Reason: {reason_text}" clause is left
 * out because the console reason is written for the audit log, not for the member. Priority
 * critical as 11 lists it; in-app only until push and email exist (D-P3-33).
 */
export function ntf33PortfolioPhotoHidden(projectId: string): SharedInAppCopy {
  return {
    code: 'NTF-33',
    group: 'verification',
    priority: 'critical',
    title: 'A photo you posted was hidden.',
    body: null,
    deepLink: portfolioProjectLink(projectId),
  };
}

/** One NTF-33 row per removed file, whatever the number of decisions (D-P6-25). */
export const ntf33FileDedupeKey = (fileId: string) => `ntf33:file:${fileId}`;

/**
 * NTF-33 "review" variant (SAFETY-006, SAFETY-009, D-P10-22, copy PROPOSED: 11 has no review
 * text). Content held after reports from several members, pending staff review. No reason code,
 * no reporter and no count. Priority high, group G2; in-app only until push (P11).
 */
export function ntf33MessageUnderReview(conversationId: string): SharedInAppCopy {
  return {
    code: 'NTF-33',
    group: 'verification',
    priority: 'high',
    title: 'Some of your content is being reviewed',
    body: "We've hidden a message you sent while our team reviews reports about it. You'll hear from us when the review is done.",
    deepLink: `/messages/${conversationId}`,
  };
}

/** NTF-33 review variant for a portfolio photo (D-P10-22, PROPOSED). */
export function ntf33PhotoUnderReview(projectTitle: string, projectId: string): SharedInAppCopy {
  return {
    code: 'NTF-33',
    group: 'verification',
    priority: 'high',
    title: 'Some of your content is being reviewed',
    body: `We've hidden a photo in "${projectTitle}" while our team reviews reports about it. You'll hear from us when the review is done.`,
    deepLink: portfolioProjectLink(projectId),
  };
}

/** NTF-33 review variant for a photo question or its answer (PT-09, PROPOSED). Never quotes it. */
export function ntf33PhotoQuestionUnderReview(half: 'question' | 'answer'): SharedInAppCopy {
  return {
    code: 'NTF-33',
    group: 'verification',
    priority: 'high',
    title: 'Some of your content is being reviewed',
    body: `We've hidden ${half === 'question' ? 'a question you asked' : 'an answer you gave'} about a photo while our team reviews a report about it. You'll hear from us when the review is done.`,
    deepLink: '/notifications',
  };
}

/** NTF-33 review variant for a published page (PT-10, PROPOSED). Never quotes its title. */
export function ntf33PublicationUnderReview(): SharedInAppCopy {
  return {
    code: 'NTF-33',
    group: 'verification',
    priority: 'high',
    title: 'Some of your content is being reviewed',
    body: "We've hidden a page you published while our team reviews a report about it. You'll hear from us when the review is done.",
    deepLink: '/notifications',
  };
}

/** NTF-33 review variant for a comment on a shared board (PT-05, PROPOSED). Never quotes it. */
export function ntf33BoardCommentUnderReview(): SharedInAppCopy {
  return {
    code: 'NTF-33',
    group: 'verification',
    priority: 'high',
    title: 'Some of your content is being reviewed',
    body: "We've hidden a comment you wrote on a shared board while our team reviews a report about it. You'll hear from us when the review is done.",
    deepLink: '/notifications',
  };
}

/** NTF-33 review variant for a comment on a moodboard (MB-07, PROPOSED). Never quotes it. */
export function ntf33CanvasCommentUnderReview(): SharedInAppCopy {
  return {
    code: 'NTF-33',
    group: 'verification',
    priority: 'high',
    title: 'Some of your content is being reviewed',
    body: "We've hidden a comment you wrote on a moodboard while our team reviews a report about it. You'll hear from us when the review is done.",
    deepLink: '/notifications',
  };
}

/** One NTF-33 per automated hold (11 dedupe `ntf33:{moderation_action_id}`). */
export const ntf33DedupeKey = (moderationActionId: string) => `ntf33:${moderationActionId}`;

/**
 * NTF-40 (Scenario 2 W4.02): the handover pack PDF a member asked for is ready. Written by the worker
 * when the pack is stored, to the person who asked (no actor). Group messages, priority normal. Dedupe
 * `ntf40:{export_id}`. Never the job's amounts or notes.
 */
export function ntf40HandoverPackReady(projectTitle: string, projectId: string): SharedInAppCopy {
  return {
    code: 'NTF-40',
    group: 'messages',
    priority: 'normal',
    title: `The handover pack for ${projectTitle} is ready`,
    body: 'Open it to download the PDF.',
    deepLink: `/record/${projectId}/handover`,
  };
}

/**
 * NTF-26 (INT-08): the homeowner opened the sent estimate; to the professional, once per version. In
 * the app only: it is a fact to find, not something to act on.
 */
export function ntf26EstimateViewed(
  homeownerName: string,
  title: string,
  projectId: string,
): SharedInAppCopy {
  return {
    code: 'NTF-26',
    group: 'messages',
    priority: 'low',
    title: `${homeownerName} opened the quote for ${title}`,
    body: null,
    deepLink: `/record/${projectId}`,
  };
}

export const ntf26DedupeKey = (projectId: string, version: number) =>
  `ntf26:${projectId}:${version}`;

/** NTF-27 (INT-08): a milestone is due in two days; to both sides of the job. Never the amount. */
export function ntf27MilestoneDue(
  milestoneTitle: string,
  projectTitle: string,
  projectId: string,
  milestoneId: string,
): SharedInAppCopy {
  return {
    code: 'NTF-27',
    group: 'messages',
    priority: 'normal',
    title: `${milestoneTitle} is due in 2 days`,
    body: `A milestone of ${projectTitle}. Open it to see where it stands.`,
    deepLink: `/record/${projectId}/milestones/${milestoneId}`,
  };
}

/** The date is part of the key, so a milestone that is moved is announced again for its new date. */
export const ntf27DedupeKey = (milestoneId: string, dueDate: string) =>
  `ntf27:${milestoneId}:${dueDate}`;

export const ntf40DedupeKey = (exportId: string) => `ntf40:${exportId}`;

/**
 * NTF-69 (PROPOSED, 11 has no row for it): staff looked at pictures the professional sent. One code
 * for both results, so its push can stay one true sentence. Group verification, priority high. A
 * project photo that was refused keeps its NTF-33. Never the staff reason (D-P6-25).
 */
const pictureChecked = (title: string, body: string, deepLink: string): SharedInAppCopy => ({
  code: 'NTF-69',
  group: 'verification',
  priority: 'high',
  title,
  body,
  deepLink,
});

/** The page that holds the profile photo and the way to the logo. */
export const PROFILE_PICTURES_LINK = '/pro/profile';

export function ntf69PictureApproved(kind: 'profile_photo' | 'logo'): SharedInAppCopy {
  return kind === 'logo'
    ? pictureChecked('Your logo is approved', 'It is on your profile now.', PROFILE_PICTURES_LINK)
    : pictureChecked(
        'Your profile photo is approved',
        'It is on your profile now.',
        PROFILE_PICTURES_LINK,
      );
}

export function ntf69PictureRefused(
  kind: 'profile_photo' | 'logo',
  hasEarlier: boolean,
): SharedInAppCopy {
  const what = kind === 'logo' ? 'logo' : 'profile photo';
  return pictureChecked(
    `We could not approve your ${what}`,
    hasEarlier
      ? 'Your earlier one stays on your profile. Choose another picture to replace it.'
      : 'Choose another picture.',
    PROFILE_PICTURES_LINK,
  );
}

/** Every photo of a project is decided and at least one was approved. Approval publishes nothing (D-P6-24). */
export function ntf69ProjectPhotosApproved(
  projectTitle: string,
  projectId: string,
  published: boolean,
): SharedInAppCopy {
  return pictureChecked(
    `Your photos in "${projectTitle}" are approved`,
    published
      ? 'They are part of your project now.'
      : 'Publish the project to show it on your profile.',
    portfolioProjectLink(projectId),
  );
}

/** One notice per decided file: the last decision of a project speaks for all its photos. */
export const ntf69DedupeKey = (fileId: string) => `ntf69:file:${fileId}`;

/**
 * NTF-28 (PROPOSED, HZ-10 FR-8): a client has waited 48 hours for a reply. The catalogue gave
 * NTF-28 to a call-link reminder that the free consultation request (MVP-D-119) cannot have. One per
 * conversation, ever. Names nobody and quotes nothing.
 */
export function ntf28LeadWaiting(conversationId: string): SharedInAppCopy {
  return {
    code: 'NTF-28',
    group: 'messages',
    priority: 'normal',
    title: 'A client is still waiting for your reply',
    body: 'Open the conversation to answer.',
    deepLink: `/messages/${conversationId}`,
  };
}

export const ntf28DedupeKey = (conversationId: string) => `ntf28:${conversationId}`;

/**
 * PT-09 (copy PROPOSED). NTF-44 is the catalogue's own code for a followed professional's new project:
 * in-app only, no push. At most one a day for a member, whatever the number of homes, so it names
 * the newest and says when there are more. The professional is never told who follows them.
 */
export function ntf44FollowedHome(
  professionalName: string,
  projectTitle: string,
  more: number,
): SharedInAppCopy {
  return {
    code: 'NTF-44',
    group: 'messages',
    priority: 'normal',
    title: `New home from ${professionalName}`,
    body:
      more > 0
        ? `"${projectTitle}" and ${more} more from the professionals you follow.`
        : `"${projectTitle}" is now in Following.`,
    deepLink: '/notifications',
  };
}

/** One a day for each member, by the date in India. */
export const ntf44DedupeKey = (istDate: string) => `ntf44:${istDate}`;

/**
 * NTF-25 (PROPOSED, PT-09 FR-7): a member asked about one of the professional's photos. The catalogue
 * gave NTF-25 and NTF-29 to consultation calls that were cut (MVP-D-119), as NTF-28 was. Quotes nothing
 * and names nobody.
 */
export function ntf25PhotoQuestion(projectTitle: string, answerHours: number): SharedInAppCopy {
  return {
    code: 'NTF-25',
    group: 'messages',
    priority: 'normal',
    title: `A question about a photo in "${projectTitle}"`,
    body: `You have ${answerHours} hours to answer it or decline.`,
    deepLink: '/notifications',
  };
}

export const ntf25DedupeKey = (questionId: string) => `ntf25:${questionId}`;

/** NTF-29 (PROPOSED, PT-09 FR-7): what became of the member's question. Never quotes the words. */
export function ntf29QuestionUpdate(
  outcome: 'answered' | 'declined' | 'expired',
  projectTitle: string,
): SharedInAppCopy {
  const about = `your question about "${projectTitle}"`;
  return {
    code: 'NTF-29',
    group: 'messages',
    priority: 'normal',
    title:
      outcome === 'answered'
        ? `The professional answered ${about}`
        : outcome === 'declined'
          ? `The professional could not answer ${about}`
          : `Time ran out on ${about}`,
    body:
      outcome === 'answered'
        ? 'Read it in My questions.'
        : 'You can request a consultation instead.',
    deepLink: '/notifications',
  };
}

export const ntf29DedupeKey = (questionId: string) => `ntf29:${questionId}`;

/**
 * NTF-56 (INT-08 FR-5): the job started, for the homeowner whose acceptance started it. The
 * professional hears the same moment through NTF-73. In the app only: they just did it themselves.
 */
export function ntf56JobStarted(
  professionalName: string,
  title: string,
  projectId: string,
): SharedInAppCopy {
  return {
    code: 'NTF-56',
    group: 'messages',
    priority: 'normal',
    title: `${title} has started`,
    body: `You accepted the quote from ${professionalName}. Open the job to see what comes next.`,
    deepLink: `/record/${projectId}`,
  };
}

/** A job starts once; accepting a later change is not another start. */
export const ntf56DedupeKey = (projectId: string) => `ntf56:${projectId}`;

/**
 * NTF-67 (INT-08 FR-5): a Tatva AI run finished while its member was away. Generic text only: no
 * picture, no words they wrote and no run detail.
 */
export function ntf67AiRunReady(text: { title: string; body: string }): SharedInAppCopy {
  return {
    code: 'NTF-67',
    group: 'messages',
    priority: 'normal',
    title: text.title,
    body: text.body,
    deepLink: '/ai/history',
  };
}

export const ntf67DedupeKey = (runId: string) => `ntf67:${runId}`;

/** INT-08 FR-5: a member counts as away after 15 seconds without a request from them. */
export const AWAY_MS = 15_000;
/** When a finished run is looked at: long enough for an open screen to ask for its result. */
export const AI_READY_CHECK_MS = 20_000;
/** The Valkey key holding when a member last asked the API for anything, and how long it is kept. */
export const memberSeenKey = (userId: string) => `seen:${userId}`;
export const MEMBER_SEEN_TTL_S = 600;

/** Away: nothing from them since the run finished, and nothing in the last 15 seconds. */
export function awayWhenReady(lastSeenMs: number | null, finishedMs: number, nowMs: number) {
  return lastSeenMs === null || (lastSeenMs < finishedMs && nowMs - lastSeenMs >= AWAY_MS);
}
