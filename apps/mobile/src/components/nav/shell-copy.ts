import { catalogued, t } from '@/lib/t';

/**
 * UX-09: the navigation V3 shell's words (Create sheet, Inbox bell and segments) and the Home
 * next-step card's own words. Hindi is a draft: it shows only after the person picks Hindi on the
 * preview Language row, and `REVIEWED_LOCALES` stays English until a native reviewer is recorded.
 * Product words people say in English (Tatva AI, Verified) stay in Latin script. Read inside
 * render, never copied out at module scope.
 */
export const SHELL = catalogued({
  create: 'create.title',
  search: 'nav.search',
  messages: 'nav.messages',
  updates: 'nav.updates',
  inbox: 'nav.inbox',
  inboxUnread: (n: number) => t('nav.inbox.unread', { n }),
  inboxMany: 'nav.inbox.many',
  position: (n: number, of: number) => t('nav.position', { n, of }),
  messagesUnread: (n: number) => t('nav.messages.unread', { n }),
  choices: {
    portfolio: { title: 'create.portfolio.title', body: 'create.portfolio.body' },
    board: { title: 'create.board.title', body: 'create.board.body' },
    planPro: { title: 'create.plan_pro.title', body: 'create.plan_pro.body' },
    redesign: { title: 'create.redesign.title', body: 'create.redesign.body' },
    bedroom: { title: 'create.bedroom.title', body: 'create.bedroom.body' },
    inspiration: { title: 'create.inspiration.title', body: 'create.inspiration.body' },
    moodboard: { title: 'create.moodboard.title', body: 'create.moodboard.body' },
    professional: { title: 'create.professional.title', body: 'create.professional.body' },
    plan: {
      title: 'create.plan.title',
      alone: 'create.plan.title_alone',
      body: 'create.plan.body',
    },
    uploadPlan: { title: 'create.upload_plan.title', body: 'create.upload_plan.body' },
    continue: { title: 'create.continue.title' },
    continueJob: { title: 'create.continue_job.title' },
    startProject: { title: 'create.start_project.title', body: 'create.start_project.body' },
  },
  home: {
    reason: 'home.next.reason',
    draft: {
      enquiry: (name: string) =>
        name ? t('home.next.draft_enquiry_to', { name }) : t('home.next.draft_enquiry'),
      quote: (name: string) => t('home.next.draft_quote', { name }),
      hide: 'home.next.draft_hide',
    },
    notNow: 'home.next.not_now',
    notNowName: 'home.next.not_now_name',
    firstTitle: 'home.next.first_title',
    failed: 'home.next.failed',
    workSafe: 'home.next.work_safe',
    lastUpdated: (when: string) => t('home.next.last_updated', { when }),
    // UX w2-home: the photo-led "Redesign my room" lead (approved prototype 1).
    leadTitle: 'home.lead.title',
    before: 'home.lead.before',
    after: 'home.lead.after',
    showBefore: 'home.lead.show_before',
    showAfter: 'home.lead.show_after',
    divider: 'home.lead.divider',
    sampleLine: 'home.lead.sample_line',
    sampleAfter: 'home.lead.sample_after',
    leadMore: 'home.lead.more',
    startFrom: 'home.lead.start_from',
  },
});
