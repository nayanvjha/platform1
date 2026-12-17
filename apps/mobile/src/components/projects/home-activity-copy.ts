import type {
  ApprovalDecision,
  ApprovalSubjectKind,
  HomeProjectActivityGroup,
  HomeProjectActivityItem,
  HomeProjectActivityKind,
  ProjectMemberRole,
} from '@tatva/contracts';
import type { IconName } from '@tatva/icons/native';
import { localised } from '@/lib/i18n';

type Decided = Exclude<ApprovalDecision, 'superseded'>;

/** 023, 026: the words of a home project's activity. Hindi waits for a native review (P3.1). */
export const ACTIVITY_COPY = localised({
  en: {
    title: 'Activity',
    seeAll: 'See all',
    seeAllLabel: 'See all activity',
    tabs: {
      all: 'All',
      changes: 'Changes',
      comments: 'Comments',
      approvals: 'Approvals',
      people: 'People',
    } satisfies Record<'all' | HomeProjectActivityGroup, string>,
    showMore: 'Show more',
    loading: 'Loading',
    moreFailed: 'More activity could not load. Try again.',
    empty: 'Nothing has happened here yet.',
    emptyBody: 'Saved plans, comments, approvals and people show here as they happen.',
    emptyTab: 'Nothing of this kind yet.',
    failed: 'Activity could not load.',
    offline: 'You are offline. Connect to read the activity.',
    tryAgain: 'Try again',
    notFound: 'This activity is not available',
    notFoundBody: 'The project may have been deleted, or it is no longer shared with you.',
    you: 'You',
    someone: 'Someone',
    sep: '. ',
    plan: 'a plan',
    item: 'an item',
    step: 'a step',
    created: (who: string) => `${who} started the project`,
    saved: (who: string, what: string) => `${who} saved ${what}`,
    issued: (who: string, what: string) => `${who} issued drawings of ${what}`,
    added: (who: string, what: string) => `${who} added ${what}`,
    done: (who: string, what: string) => `${who} ticked off ${what}`,
    commented: (who: string, what: string) => `${who} commented on ${what}`,
    joined: (who: string, role: string) => `${who} joined as ${role}`,
    decided: (who: string, what: string, d: Decided) =>
      `${who} ${{ approved: 'approved', rejected: 'rejected', withdrawn: 'took back the approval of' }[d]} ${what}`,
    version: (what: string, v: number) => `${what}, version ${v}`,
    roles: {
      editor: 'editor',
      commenter: 'commenter',
      viewer: 'viewer',
      professional: 'professional',
    } satisfies Record<ProjectMemberRole, string>,
    subject: {
      estimate: 'the estimate',
      plan_quote: 'the quote',
      execution: 'the plan for building',
      redesign: 'a room design',
      plan_version: 'a plan',
      design_version: 'a studio design',
      drawing_issue: 'the issued drawings',
      sample: 'a physical sample',
      milestone: 'a milestone',
      handover: 'the handover',
    } satisfies Record<ApprovalSubjectKind, string>,
  },
  hi: {
    title: 'गतिविधि',
    seeAll: 'सब देखें',
    seeAllLabel: 'पूरी गतिविधि देखें',
    tabs: {
      all: 'सब',
      changes: 'बदलाव',
      comments: 'टिप्पणियाँ',
      approvals: 'मंज़ूरियाँ',
      people: 'लोग',
    },
    showMore: 'और दिखाएँ',
    loading: 'लोड हो रहा है',
    moreFailed: 'और गतिविधि नहीं खुल सकी। फिर कोशिश करें।',
    empty: 'अभी यहाँ कुछ नहीं हुआ है।',
    emptyBody: 'सहेजे गए नक्शे, टिप्पणियाँ, मंज़ूरियाँ और लोग यहाँ दिखते हैं।',
    emptyTab: 'इस तरह का अभी कुछ नहीं है।',
    failed: 'गतिविधि नहीं खुल सकी।',
    offline: 'आप ऑफ़लाइन हैं। गतिविधि पढ़ने के लिए इंटरनेट से जुड़ें।',
    tryAgain: 'फिर कोशिश करें',
    notFound: 'यह गतिविधि उपलब्ध नहीं है',
    notFoundBody: 'हो सकता है प्रोजेक्ट मिटा दिया गया हो, या अब आपके साथ साझा न हो।',
    you: 'आप',
    someone: 'किसी',
    sep: '। ',
    plan: 'नक्शा',
    item: 'एक चीज़',
    step: 'एक काम',
    created: (who: string) => `${ne(who)} प्रोजेक्ट शुरू किया`,
    saved: (who: string, what: string) => `${ne(who)} ${what} को सहेजा`,
    issued: (who: string, what: string) => `${ne(who)} ${what} की ड्रॉइंग जारी की`,
    added: (who: string, what: string) => `${ne(who)} ${what} को जोड़ा`,
    done: (who: string, what: string) => `${ne(who)} ${what} को पूरा किया`,
    commented: (who: string, what: string) => `${ne(who)} ${what} पर टिप्पणी की`,
    joined: (who: string, role: string) =>
      `${who === 'किसी' ? 'कोई' : who} ${role} के रूप में जुड़े`,
    decided: (who: string, what: string, d: Decided) =>
      `${ne(who)} ${what} ${{ approved: 'को मंज़ूरी दी', rejected: 'को नामंज़ूर किया', withdrawn: 'की मंज़ूरी वापस ली' }[d]}`,
    version: (what: string, v: number) => `${what}, संस्करण ${v}`,
    roles: {
      editor: 'संपादक',
      commenter: 'टिप्पणीकार',
      viewer: 'दर्शक',
      professional: 'प्रोफ़ेशनल',
    },
    subject: {
      estimate: 'अनुमान',
      plan_quote: 'कोटेशन',
      execution: 'बनाने के नक्शे',
      redesign: 'कमरे के डिज़ाइन',
      plan_version: 'नक्शे',
      design_version: 'स्टूडियो डिज़ाइन',
      drawing_issue: 'जारी ड्रॉइंग',
      sample: 'असली नमूने',
      milestone: 'काम के चरण',
      handover: 'हैंडओवर',
    },
  },
});

/** "आप" joins its "ने"; a name takes it as a word of its own. */
function ne(who: string): string {
  return who === 'आप' ? 'आपने' : `${who} ने`;
}

export const ACTIVITY_ICONS: Record<HomeProjectActivityKind, IconName> = {
  project_created: 'project',
  plan_saved: 'history',
  drawing_issued: 'send',
  item_added: 'add',
  step_done: 'checklist',
  comment_added: 'comment',
  approval: 'status-success',
  person_joined: 'people',
};

/** Who did it, as the list writes them. */
export function activityActor(i: HomeProjectActivityItem): string {
  return i.actor.is_me ? ACTIVITY_COPY.you : (i.actor.first_name ?? ACTIVITY_COPY.someone);
}

/** One line: who, what they did, and what it was about by the name it has now. */
export function activityLine(i: HomeProjectActivityItem): string {
  const C = ACTIVITY_COPY;
  const who = activityActor(i);
  const versioned = (what: string) => (i.version ? C.version(what, i.version) : what);
  switch (i.kind) {
    case 'project_created':
      return C.created(who);
    case 'plan_saved':
      return C.saved(who, versioned(i.title ?? C.plan));
    case 'drawing_issued':
      return C.issued(who, versioned(i.title ?? C.plan));
    case 'item_added':
      return C.added(who, i.title ?? C.item);
    case 'step_done':
      return C.done(who, i.title ?? C.step);
    case 'comment_added':
      return C.commented(who, i.title ?? C.plan);
    case 'person_joined':
      return C.joined(who, C.roles[i.role ?? 'viewer']);
    case 'approval': {
      const a = i.approval;
      if (!a || a.decision === 'superseded') return C.created(who);
      // A plan is named; anything else is named by what kind of thing it is.
      const named =
        a.subject_kind === 'plan_version' && i.title ? i.title : C.subject[a.subject_kind];
      return C.decided(who, versioned(named), a.decision);
    }
  }
}
