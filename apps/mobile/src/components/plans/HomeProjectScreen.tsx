import {
  ApprovalList,
  type Approval,
  type BrainPanel,
  HomeProjectDetail,
  HomeProjectJobList,
  HomeProjectPeople,
  HomeProjectSteps,
  type HomeProjectJob,
  type HomeProjectPerson,
  type HomeProjectStep,
  JOURNEY_WORDS,
  type ProjectRef,
  type ProjectStatus,
  stagesOf,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, ApiError } from '@/lib/api';
import { formatDay } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { homeActivityApi } from '@/lib/home-activity';
import { useHomeNextStep } from '@/lib/home-next-step';
import { localised } from '@/lib/i18n';
import { usePhonePlanEdit } from '@/lib/plans';
import { useRememberOpened } from '@/lib/latest-project';
import { usePull } from '@/lib/pull';
import { useReloadOnReturn } from '@/lib/reload-on-return';
import { featureOn, useFeatures } from '@/lib/features';
import { projectContextOn, useProjectContext } from '@/lib/project-context';
import { journeyApi, refHref } from '@/lib/quotes';
import { knownProject } from '@/lib/known-projects';
import { SPINE_COPY, spineApi, spineOn } from '@/lib/project-spine';
import { color, size, space } from '@/theme';
import { APPROVAL_FACTS_COPY } from '../ApprovalFacts';
import { Button } from '../Button';
import { Checkbox } from '../Choice';
import { Avatar, ListRow } from '../Display';
import { OfflineLine } from '../OfflineLine';
import { BriefBoards, BriefFacts, BriefTabStrip, type BriefTab } from '../projects/BriefTabs';
import { HUB, HubSummary } from '../projects/HubSummary';
import { useProjectActions } from '../projects/ProjectActions';
import { LikedBecause } from '../saved/LikedBecause';
import {
  HUB_ITEMS,
  HubActivity,
  HubBrain,
  HubDecisions,
  HubDrawings,
  HubItems,
  HubRooms,
} from '../projects/HubSections';
import { HubSelections } from '../projects/HubSelections';
import { HubFindPros, HubShortlist } from '../projects/ShortlistActions';
import { ProjectCover, useToken } from '../projects/ProjectThumb';
import { useProjectBoards } from '../projects/project-boards';
import { brainApi, ProjectBrainSheet } from '../projects/ProjectBrainSheet';
import { ProjectModeBar } from '../projects/ProjectModeBar';
import { KeptRooms } from '../room/KeptRooms';
import { ProjectRooms, ViewOnlyStrip } from '../projects/ProjectRooms';
import { InOrder } from '../projects/InOrder';
import { ProjectNext } from '../projects/ProjectNext';
import { JOURNEY_STEPS, useProjectJourney, useSwitchesPending } from '../projects/use-journey';
import { BrainPanelScreen } from '../projects/BrainPanelScreen';
import { JourneyStepper } from '../projects/JourneyStepper';
import { ProjectStages } from '../projects/ProjectStages';
import { ProjectStart } from '../projects/ProjectStart';
import {
  primaryJob,
  type ProjectModeContext,
  type ProjectModeKey,
} from '../projects/project-modes';
import { DateField } from '../project-record/MilestoneParts';
import { BottomSheet } from '../Overlays';
import { PushedScreen } from '../PushedScreen';
import { DeniedPanel } from '../states/StateKit';
import { Banner, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { PLAN_APP } from './copy';
import { RequirementsList } from './RequirementsList';
import { jobHref, projectActivityHref, projectHref } from '@/lib/project-routes';
import { orServer, t } from '@/lib/t';

const enc = encodeURIComponent;

/** EC-018 routes the phone reads (owner and members; another member's project is a 404). */
export const homeProjectApi = {
  people: (id: string) =>
    api.request(`/home-projects/${enc(id)}/people`, {
      schema: HomeProjectPeople,
      screenId: 'EC-J-06',
    }),
  /** W0.03: the project with its brief, readable by every member. */
  /** `labels` (PS-06): each plan's output level in words, for the plan card. */
  detail: (id: string, labels = false) =>
    api.request(`/home-projects/${enc(id)}${labels ? '?include=plan_label' : ''}`, {
      schema: HomeProjectDetail,
      screenId: 'EC-J-06',
    }),
  /** W0.04: the project's Approvals history, newest first. */
  approvals: (id: string) =>
    api.request(`/home-projects/${enc(id)}/approvals`, {
      schema: ApprovalList,
      screenId: 'EC-J-06',
    }),
  /** W0.03: the professional jobs linked to the project. */
  jobs: (id: string) =>
    api.request(`/home-projects/${enc(id)}/jobs`, {
      schema: HomeProjectJobList,
      screenId: 'EC-J-06',
    }),
  steps: (id: string) =>
    api.request(`/home-projects/${enc(id)}/steps`, {
      schema: HomeProjectSteps,
      screenId: 'EC-J-06',
    }),
  addStep: (id: string, body: { title: string; who?: string | null; due_on?: string }) =>
    api.request(`/home-projects/${enc(id)}/steps`, {
      method: 'POST',
      body,
      schema: HomeProjectSteps,
      screenId: 'EC-J-06',
    }),
  tick: (id: string, stepId: string, done: boolean) =>
    api.request(`/home-projects/${enc(id)}/steps/${enc(stepId)}`, {
      method: 'PATCH',
      body: { done },
      schema: HomeProjectSteps,
      screenId: 'EC-J-06',
    }),
};

/** The web's words (`TEAM_COPY`) for the same panel, so both read the same (EC-018). */
export const TEAM_APP = localised({
  en: {
    title: 'People and checklist',
    /** UX-03: the title over the denied panel, which never names the page it could not open. */
    projectTitle: 'Project',
    people: 'People on this project',
    you: 'You',
    role: {
      owner: 'Owner',
      editor: 'Can edit',
      commenter: 'Can comment',
      viewer: 'Can view',
      professional: 'Professional',
    },
    invited: 'Invited, not joined yet',
    numberEnding: (last4: string) => `Number ending ${last4}`,
    someone: 'Tatva member',
    onPlans: (titles: string[]) => `On: ${titles.join(', ')}`,
    peopleHelp: 'Each person sees only the plans they are on.',
    invitePeople: 'Invite people to this project',
    checklist: 'Checklist',
    checklistEmpty: 'No steps yet. Add the things to do, who does them and a date if you have one.',
    stepTitle: 'Step',
    stepWho: 'Who does it (optional)',
    add: 'Add step',
    addOpen: 'Add a step',
    adding: 'Adding step',
    due: (d: string) => `By ${d}`,
    doneBy: (name: string | null, d: string) => (name ? `Done by ${name} on ${d}` : `Done on ${d}`),
    noDateNote: 'Tatva never sets dates for you. Only the dates you type are shown.',
    stepDate: 'Date (optional)',
    stepDateClear: 'Clear the date',
    stepDateHalf: 'Finish the date, or clear it.',
    checklistNone: 'No steps yet.',
    readOnly: 'Only the project owner and the professional change the checklist.',
    brief: 'Brief',
    briefNone: 'No brief written yet.',
    briefReadOnly: 'Read only: the owner keeps the brief up to date.',
    requirements: (n: number) =>
      n > 0 ? `${n} requirement${n === 1 ? '' : 's'} noted.` : 'No requirements noted yet.',
    approvals: 'Approvals',
    approvalsEmpty:
      'No approvals yet. Every sign-off on this project is listed here, newest first.',
    kind: {
      estimate: 'Quote',
      plan_quote: 'Quote',
      execution: 'Plan ready to build',
      redesign: 'Room design',
      plan_version: 'Plan',
      design_version: 'Studio design',
      drawing_issue: 'Issued drawings',
      sample: 'Physical sample',
      milestone: 'Milestone',
      handover: 'Handover accepted',
    } satisfies Record<Approval['subject_kind'], string>,
    approverRole: { homeowner: 'Homeowner', professional: 'Professional' } satisfies Record<
      Approval['approver_role'],
      string
    >,
    jobs: 'Jobs',
    jobsEmpty: 'No jobs yet. When a professional starts a job for this project, it shows here.',
    professionalFallback: 'Professional',
    accepted: (v: number) => `Quote version ${v} accepted`,
    status: {
      proposed: 'Proposed',
      active: 'In progress',
      handover: 'Handover',
      closed: 'Closed',
      cancelled: 'Cancelled',
    } satisfies Record<ProjectStatus, string>,
    archived: 'This project is archived. Restore it to change the checklist.',
    badWho: 'Write a name or a role, not a phone number.',
    blocked: 'Remove phone numbers and links from the step.',
    limit: 'This checklist has the most steps it can have.',
    failed: 'Something went wrong. Try again.',
    loadFailed: 'People and checklist could not be loaded. Try again.',
    offline: "You're offline. Connect to change the checklist.",
    // 025 V2, 031 V2.
    offlineTitle: "You're offline.",
    offlineBody: 'Showing what was loaded. Try again when connected.',
  } as const,
  hi: {
    title: 'लोग और काम की सूची',
    projectTitle: 'प्रोजेक्ट',
    people: 'इस प्रोजेक्ट के लोग',
    you: 'आप',
    role: {
      owner: 'मालिक',
      editor: 'बदल सकते हैं',
      commenter: 'टिप्पणी कर सकते हैं',
      viewer: 'देख सकते हैं',
      professional: 'प्रोफ़ेशनल',
    },
    invited: 'बुलाया गया, अभी जुड़े नहीं',
    numberEnding: (last4: string) => `नंबर का अंत ${last4}`,
    someone: 'Tatva सदस्य',
    onPlans: (titles: string[]) => `इन पर: ${titles.join(', ')}`,
    peopleHelp: 'हर व्यक्ति सिर्फ़ वही नक्शे देखता है जिन पर वह है।',
    invitePeople: 'लोगों को इस प्रोजेक्ट में बुलाएँ',
    checklist: 'काम की सूची',
    checklistEmpty: 'अभी कोई काम नहीं है। काम, उसे कौन करेगा और तारीख़ हो तो वह भी जोड़ें।',
    stepTitle: 'काम',
    stepWho: 'कौन करेगा (ज़रूरी नहीं)',
    add: 'काम जोड़ें',
    addOpen: 'नया काम जोड़ें',
    adding: 'काम जोड़ा जा रहा है',
    due: (d: string) => `${d} तक`,
    doneBy: (name: string | null, d: string) =>
      name ? `${name} ने ${d} को पूरा किया` : `${d} को पूरा हुआ`,
    noDateNote: 'Tatva आपके लिए तारीख़ तय नहीं करता। सिर्फ़ आपकी लिखी तारीख़ें दिखती हैं।',
    stepDate: 'तारीख़ (ज़रूरी नहीं)',
    stepDateClear: 'तारीख़ हटाएँ',
    stepDateHalf: 'तारीख़ पूरी करें या हटा दें।',
    checklistNone: 'अभी कोई काम नहीं है।',
    readOnly: 'सूची सिर्फ़ प्रोजेक्ट के मालिक और प्रोफ़ेशनल बदलते हैं।',
    brief: 'आपकी ज़रूरतें',
    briefNone: 'घर के बारे में अभी कुछ नहीं लिखा गया।',
    briefReadOnly: 'सिर्फ़ पढ़ने के लिए: मालिक इसे बदलते हैं।',
    requirements: (n: number) =>
      n > 0 ? `${n} ज़रूरतें लिखी गईं।` : 'अभी कोई ज़रूरत नहीं लिखी गई।',
    approvals: 'मंज़ूरियाँ',
    approvalsEmpty:
      'अभी कोई मंज़ूरी नहीं है। इस प्रोजेक्ट की हर मंज़ूरी यहाँ दिखती है, नई सबसे ऊपर।',
    kind: {
      estimate: 'अनुमान',
      plan_quote: 'कोटेशन',
      execution: 'बनाने के लिए तैयार नक्शा',
      redesign: 'कमरे का डिज़ाइन',
      plan_version: 'नक्शा',
      design_version: 'स्टूडियो डिज़ाइन',
      drawing_issue: 'जारी ड्रॉइंग',
      sample: 'असली नमूना',
      milestone: 'काम का चरण',
      handover: 'हैंडओवर स्वीकार',
    },
    approverRole: { homeowner: 'घर के मालिक', professional: 'प्रोफ़ेशनल' },
    jobs: 'काम',
    jobsEmpty:
      'अभी कोई काम नहीं है। जब कोई प्रोफ़ेशनल इस प्रोजेक्ट का काम शुरू करेंगे, वह यहाँ दिखेगा।',
    professionalFallback: 'प्रोफ़ेशनल',
    accepted: (v: number) => `अनुमान संस्करण ${v} स्वीकार`,
    status: {
      proposed: 'प्रस्तावित',
      active: 'चल रहा है',
      handover: 'हैंडओवर',
      closed: 'बंद',
      cancelled: 'रद्द',
    },
    archived: 'यह प्रोजेक्ट संग्रह में है। सूची बदलने के लिए इसे वापस लाएँ।',
    badWho: 'फ़ोन नंबर नहीं, नाम या भूमिका लिखें।',
    blocked: 'काम से फ़ोन नंबर और लिंक हटाएँ।',
    limit: 'इस सूची में इससे ज़्यादा काम नहीं जुड़ सकते।',
    failed: 'कुछ गड़बड़ हुई। फिर कोशिश करें।',
    loadFailed: 'लोग और सूची नहीं खुल सके। फिर कोशिश करें।',
    offline: 'आप ऑफ़लाइन हैं। सूची बदलने के लिए इंटरनेट से जुड़ें।',
    offlineTitle: 'आप ऑफ़लाइन हैं।',
    offlineBody: 'जो लोड हुआ था वही दिख रहा है। कनेक्शन आने पर फिर कोशिश करें।',
  },
});

/** The words for a refused checklist write (the web's rules). */
export function stepError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === 'BLOCKED_TEXT') return TEAM_APP.blocked;
    if (e.code === 'VALIDATION_FAILED') return TEAM_APP.badWho;
    if (e.code === 'DESIGN_LIMIT_REACHED') return TEAM_APP.limit;
    if (e.code === 'PROJECT_ARCHIVED') return TEAM_APP.archived;
  }
  return TEAM_APP.failed;
}

function personName(p: HomeProjectPerson): string {
  if (p.is_me) return TEAM_APP.you;
  return p.first_name ?? (p.phone_last4 ? TEAM_APP.numberEnding(p.phone_last4) : TEAM_APP.someone);
}

function personRole(p: HomeProjectPerson): string {
  const role = TEAM_APP.role[p.role];
  if (p.status === 'invited') return `${role}. ${TEAM_APP.invited}`;
  // 004, 014: "Can edit, interior designer, Gurugram". Their trade says more than "Professional".
  const what = p.trade && p.role === 'professional' ? p.trade : role;
  const trade = p.trade && p.role !== 'professional' ? p.trade.toLowerCase() : null;
  return [what, trade, p.city].filter(Boolean).join(', ');
}

/** W0.04: an approvals row in one line: what, version, decision in words, who and when. */
export function approvalLine(a: Approval): { title: string; detail: string } {
  return {
    title: `${TEAM_APP.kind[a.subject_kind]}, ${orServer('version', () => t('journey.version'))} ${a.subject_version}. ${orServer(APPROVAL_FACTS_COPY.decision[a.decision], () => t(`journey.decision.${a.decision}`))}`,
    detail: `${a.approver_name}, ${TEAM_APP.approverRole[a.approver_role]}. ${formatDay(a.decided_at)}`,
  };
}

/** W0.03: a job in one line, read out with its status. */
export function jobLine(j: HomeProjectJob): string {
  const parts = [j.professional_name ?? TEAM_APP.professionalFallback, TEAM_APP.status[j.status]];
  if (j.accepted_estimate_version) parts.push(TEAM_APP.accepted(j.accepted_estimate_version));
  return parts.join('. ');
}

const BRIEF_LINE = localised({
  en: {
    homes: {
      apartment: 'Apartment',
      independent_house: 'Independent house',
      row_house: 'Row house',
      villa: 'Villa',
    },
    home: 'Home',
    bedrooms: (n: number) => `${n} bedroom${n === 1 ? '' : 's'}`,
    bathrooms: (n: number) => `${n} bathroom${n === 1 ? '' : 's'}`,
    open: 'open kitchen',
    closed: 'closed kitchen',
  },
  hi: {
    homes: {
      apartment: 'अपार्टमेंट',
      independent_house: 'अपना मकान',
      row_house: 'रो हाउस',
      villa: 'विला',
    },
    home: 'घर',
    bedrooms: (n: number) => `${n} शयनकक्ष`,
    bathrooms: (n: number) => `${n} बाथरूम`,
    open: 'खुली रसोई',
    closed: 'बंद रसोई',
  },
});

/** W0.03: the brief in one line (the same words as the web project page). */
export function briefLine(d: HomeProjectDetail): string | null {
  return d.brief ? briefSummary(d.brief) : null;
}

/** A brief in one line; also the read-only brief of a project shared with an enquiry (P2.5). */
export function briefSummary(b: NonNullable<HomeProjectDetail['brief']>): string {
  return [
    BRIEF_LINE.homes[b.home] ?? BRIEF_LINE.home,
    BRIEF_LINE.bedrooms(b.bedrooms),
    BRIEF_LINE.bathrooms(b.bathrooms),
    b.kitchen === 'open' ? BRIEF_LINE.open : BRIEF_LINE.closed,
  ].join(' · ');
}

/** Answers with a source: said, answered or assumed (a blank or a default has none). */
function requirementCount(d: HomeProjectDetail): number {
  return Object.keys(d.requirements?.sources ?? {}).length;
}

function stepLine(s: HomeProjectStep): string | undefined {
  const parts: string[] = [];
  if (s.who) parts.push(s.who);
  if (s.due_on) parts.push(TEAM_APP.due(formatDay(s.due_on)));
  if (s.done && s.done_at) parts.push(TEAM_APP.doneBy(s.done_by_first_name, formatDay(s.done_at)));
  return parts.length ? parts.join('. ') : undefined;
}

/**
 * EC-J-06 on the phone (EC-018 left it to 019): the people on a home project and its checklist.
 * Everyone on the project sees both; the owner and the project's professional tick and add steps
 * (W0.03; the server refuses anyone else). Every member also reads the brief (read-only unless
 * they own the project) and the jobs linked to the project. "Who" is words, never a phone number; Tatva never sets a date, and the phone adds
 * steps without one for now (dates are typed on a laptop or tablet). Invitations are made from a
 * plan's Share button on the web.
 *
 * P0.3 (design parity 006, 007, 023): this is the home project hub, so it carries the mode bar
 * (`ProjectModeBar`, modes in `projects/project-modes.ts`). Brief shows inline (back returns to
 * this overview); Board, Plan, Estimate, Files and Milestones open their existing screens.
 * P2.3: Brain opens the Project Brain sheet (027) over the overview.
 * P2.9: Rooms shows the current plan's rooms inline (004, 005, 008 to 010, 014).
 */
export function HomeProjectScreen({
  id,
  name,
  open,
}: {
  id: string;
  name?: string;
  /** 006: a mode pressed on a plan's bar, opened here once for each `at`. */
  open?: { mode?: string; at?: string };
}) {
  const offline = useOffline();
  const phoneEdit = usePhonePlanEdit();
  const features = useFeatures();
  const spine = spineOn(features);
  // PS-06: the plan card's label is asked for only while the upload switch is on.
  const labels = featureOn(features, 'mvx_plan_upload_in_project');
  // UX-06: Android sends five questions to a server at a time, so these five, which the top of the
  // page waits for, are asked first: detail, people, next step, the seven steps and jobs. The list's own words
  // for the project (`card`) come after them, since the Projects list has usually read them already.
  const detail = useLoad(
    () => homeProjectApi.detail(id, labels),
    `hp-detail:${id}${labels ? ':labels' : ''}`,
  );
  const people = useLoad(() => homeProjectApi.people(id), `hp-people:${id}`);
  // Prototype 10: the one next step, for someone who can act on the project. Asked for with the
  // rest of the top, before the role is in; `nextOn` decides whether it shows.
  const myRole = people.data?.people.find((p) => p.is_me)?.role;
  const nextStepOn = featureOn(features, 'mvx_home_next_step');
  const nextOn =
    nextStepOn && detail.data?.archived === false && (myRole === 'owner' || myRole === 'editor');
  const next = useHomeNextStep(id, nextStepOn);
  // INT-07: the seven steps and the full-screen Brain, instead of the short stage row and the sheet.
  const journeyOn = featureOn(features, 'mvx_brain_panel');
  const journey = useProjectJourney(id, journeyOn);
  const jobs = useLoad(() => homeProjectApi.jobs(id), `hp-jobs:${id}`);
  const card = useLoad(
    () =>
      spine
        ? spineApi.projects().then((r) => r.data.find((p) => p.id === id) ?? false)
        : Promise.resolve(false as const),
    `hp-card:${id}:${spine}`,
  );
  const steps = useLoad(() => homeProjectApi.steps(id), `hp-steps:${id}`);
  const approvals = useLoad(() => homeProjectApi.approvals(id), `hp-approvals:${id}`);
  useRememberOpened('project', id, detail.data?.archived === false);
  const [title, setTitle] = useState('');
  const [who, setWho] = useState('');
  const [due, setDue] = useState<string | null>(null);
  const [dueBlank, setDueBlank] = useState(true);
  /** A new key empties the date's three parts. */
  const [dueKey, setDueKey] = useState(0);
  const clearDue = () => {
    setDue(null);
    setDueBlank(true);
    setDueKey((n) => n + 1);
  };
  /** The add-a-step form is open. */
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // P0.3: the mode bar. `mode` is the inline mode shown in place of the overview (null: overview).
  const [mode, setShownMode] = useState<ProjectModeKey | null>(null);
  // 029: which part of the brief is open. Every way into Brief starts on what was asked for.
  const [briefTab, setBriefTab] = useState<BriefTab>('asked');
  const setMode = (next: ProjectModeKey | null) => {
    setShownMode(next);
    setBriefTab('asked');
  };
  const [openedAt, setOpenedAt] = useState<string | undefined>(undefined);
  if (open?.at && open.at !== openedAt) {
    setOpenedAt(open.at);
    if (open.mode === 'brief' || open.mode === 'rooms' || open.mode === 'brain') setMode(open.mode);
  }
  // INT-01: the answers kept with a request, so the hub never says a budget is missing when it is not.
  const kept = useProjectContext(projectContextOn(features) ? id : null);
  // On a link straight here the switches are not read yet, so nothing is said to be missing.
  const pending = useSwitchesPending();
  const boards = useProjectBoards(id, spine);
  // 004: the room count is the Project Brain's, the same rooms the Brief's Rooms tab lists.
  const brain = useLoad(() => brainApi.read(id), `hp-brain:${id}`);
  // INT-07: the panel is read ahead, once the page itself is in, so it opens at the press.
  const panelWanted = journeyOn && (!!detail.data || mode === 'brain');
  const panel = useLoad<BrainPanel | null>(
    () => (panelWanted ? journeyApi.panel(id) : Promise.resolve(null)),
    `hp-panel:${id}:${panelWanted}`,
  );
  // 023: what happened, the drawing sets and the saved things. A server without the read answers
  // "not found", and then the part is left out.
  const feed = useLoad(() => homeActivityApi.read(id, { limit: 3 }), `hp-feed:${id}`);
  const drawings = useLoad(
    () => homeActivityApi.read(id, { kind: 'drawing_issued', limit: 3 }),
    `hp-issued:${id}`,
  );
  const items = useLoad(
    () => (spine ? spineApi.assets(id, `limit=${HUB_ITEMS}`) : Promise.resolve(null)),
    `hp-items:${id}:${spine}`,
  );
  // False once it is known that the list does not have this project.
  // Until then, what the Projects list already said of it (UX-06): its name shows at the press.
  const known = knownProject(id);
  const listed = card.data === null ? known : card.data || null;
  const token = useToken();
  // Back from a plan, a board, a job or an approval made from here: the overview says so.
  const readAgain = () => {
    for (const part of [
      people,
      steps,
      detail,
      jobs,
      approvals,
      boards,
      brain,
      panel,
      feed,
      drawings,
      items,
      card,
    ])
      part.reload();
    if (nextOn) next.retry();
    journey.reload();
  };
  useReloadOnReturn(readAgain);
  // INT-07 FR-9: pulled down, the page and the parts that read for themselves are read again.
  const [pulls, setPulls] = useState(0);
  const pull = usePull(detail.reading || journey.reading, () => {
    setPulls((n) => n + 1);
    readAgain();
  });
  const saved = boards.saved;
  const boardIds = saved?.map((b) => b.id) ?? null;
  const owner = people.data?.people.some((p) => p.is_me && p.role === 'owner') ?? false;
  // W0.03: the project's professional adds and ticks steps too.
  const canStep =
    people.data?.people.some((p) => p.is_me && (p.role === 'owner' || p.role === 'professional')) ??
    false;

  // The server's own name first, so a rename made here shows at once.
  const projectName = detail.data?.name ?? name;
  const [notice, setNotice] = useState<string | null>(null);
  // The parts that load for themselves: whether each is in, and whether it shows something.
  const [asks, setAsks] = useState(false);
  const [selections, setSelections] = useState<boolean | null>(null);
  const [shortlist, setShortlist] = useState<boolean | null>(null);
  // 014: the menu of somebody the project is shared with.
  const [memberMenu, setMemberMenu] = useState(false);
  const actions = useProjectActions((what) => {
    if (what === 'deleted') {
      if (router.canGoBack()) router.back();
      else router.replace('/');
      return;
    }
    setNotice(what === 'duplicated' ? HUB.copied : null);
    detail.reload();
  });

  const add = async () => {
    const t = title.trim();
    if (!t) return;
    setBusy('add');
    setError(null);
    try {
      const next = await homeProjectApi.addStep(id, {
        title: t,
        who: who.trim() || null,
        ...(due ? { due_on: due } : {}),
      });
      steps.setData(next);
      setTitle('');
      setWho('');
      clearDue();
    } catch (e) {
      setError(stepError(e));
    } finally {
      setBusy(null);
    }
  };
  const tick = async (s: HomeProjectStep, done: boolean) => {
    setBusy(s.id);
    setError(null);
    try {
      steps.setData(await homeProjectApi.tick(id, s.id, done));
    } catch (e) {
      setError(stepError(e));
    } finally {
      setBusy(null);
    }
  };

  const failed = (people.error && !people.data) || (steps.error && !steps.data);
  const modeCtx: ProjectModeContext = {
    projectId: id,
    planIds: detail.data ? detail.data.plans.map((p) => p.id) : null,
    jobs: jobs.data?.data ?? null,
    boardIds,
    spine,
    canvas: featureOn(features, 'canvas_phone'),
    drawings: phoneEdit,
  };
  const modeBar = <ProjectModeBar ctx={modeCtx} active={mode} onInline={setMode} />;
  const brief = (
    <>
      {detail.data ? (
        <View style={mode === 'brief' ? styles.block : styles.part} testID="project-brief">
          {/* 029: on its own page "Brief" is the title in the bar. */}
          {mode === 'brief' ? null : (
            <Text variant="title2" accessibilityRole="header">
              {TEAM_APP.brief}
            </Text>
          )}
          {briefLine(detail.data) || (requirementCount(detail.data) === 0 && !pending) ? (
            <Text variant="body">{briefLine(detail.data) ?? TEAM_APP.briefNone}</Text>
          ) : null}
          <Text variant="caption" tone="tertiary">
            {TEAM_APP.requirements(requirementCount(detail.data))}
            {owner ? '' : ` ${TEAM_APP.briefReadOnly}`}
          </Text>
        </View>
      ) : null}
      {/* MVP-T18: the project's requirement list (Met, Open, Conflict), as on the web project page. */}
      {people.data ? (
        <RequirementsList
          projectId={id}
          canConfirm={canStep}
          owner={owner}
          onChanged={detail.reload}
          onSettled={() => setAsks(true)}
        />
      ) : null}
    </>
  );

  const stages = stagesOf({
    counts: items.data?.counts ?? null,
    plans: detail.data?.plans.length ?? null,
    jobs: jobs.data?.data ?? null,
    approvals: approvals.data?.data.length ?? null,
  });
  const me = people.data?.people.find((p) => p.is_me);
  // 004: who the project is with. A cancelled job is with nobody.
  const liveJobs = (jobs.data?.data ?? []).filter((j) => j.status !== 'cancelled');
  const job = primaryJob(liveJobs);
  const proPerson = people.data?.people.find((p) => p.role === 'professional');
  // 025, 031: said only over something loaded; with nothing kept the body says what is needed.
  const offlineLine =
    offline && detail.data ? (
      <OfflineLine title={TEAM_APP.offlineTitle} message={TEAM_APP.offlineBody} />
    ) : undefined;
  const viewOnly = me?.role === 'viewer' || me?.role === 'commenter';
  // Invited to look, comment or edit. The professional has the job's own pages for this.
  const member = !!me && me.role !== 'owner' && me.role !== 'professional';
  const ownerName = people.data?.people.find((p) => p.role === 'owner')?.first_name ?? null;

  // UX-03: an unknown project, or one this member is not in (the server answers 404 for both and
  // 403 for a removed member), is never "try again": it is the kit's denied panel with Back.
  const shut =
    !detail.data &&
    detail.error instanceof ApiError &&
    (detail.error.status === 404 || detail.error.status === 403);
  if (shut) {
    const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));
    return (
      <PushedScreen title={TEAM_APP.projectTitle} onBack={leave}>
        <DeniedPanel onBack={leave} />
      </PushedScreen>
    );
  }

  if (mode === 'rooms') {
    return (
      <PushedScreen
        title={projectName ?? TEAM_APP.title}
        onBack={() => setMode(null)}
        footer={modeBar}
        footerEdge
      >
        <ProjectRooms
          projectId={me?.role === 'owner' ? id : undefined}
          // An archived project takes no new plan (the server refuses it).
          uploadTo={labels && me && !viewOnly && detail.data?.archived === false ? id : undefined}
          projectName={projectName ?? TEAM_APP.title}
          plans={detail.data?.plans ?? null}
          plansFailed={!!detail.error && !detail.data}
          onRetryPlans={detail.reload}
          viewOnly={viewOnly}
          ownerName={ownerName}
        />
      </PushedScreen>
    );
  }

  const openRef = (ref: ProjectRef) => {
    const to = refHref(ref, id);
    if (to) return router.push(to);
    setMode('brief');
  };
  if (mode === 'brain' && journeyOn) {
    return (
      <BrainPanelScreen
        projectId={id}
        load={panel}
        name={projectName}
        footer={modeBar}
        onBack={() => setMode(null)}
        onOpen={openRef}
        onBrief={owner ? () => setMode('brief') : undefined}
      />
    );
  }

  if (mode === 'brief') {
    // A board taken off the project while its tab was open: back to what was asked for.
    const tab = briefTab === 'board' && !saved?.length ? 'asked' : briefTab;
    return (
      <PushedScreen
        title={TEAM_APP.brief}
        subtitle={projectName}
        onBack={() => setMode(null)}
        banner={
          <>
            {offlineLine}
            <BriefTabStrip value={tab} boards={saved} onChange={setBriefTab} />
          </>
        }
        footer={modeBar}
        footerEdge
      >
        <View testID="mode-body-brief" style={styles.briefBody}>
          {tab === 'board' && saved ? (
            <>
              <BriefBoards boards={saved} />
              <LikedBecause projectId={id} />
            </>
          ) : tab === 'rooms' || tab === 'budget' || tab === 'decisions' ? (
            <BriefFacts
              projectId={id}
              brain={brain}
              tab={tab}
              owner={owner}
              onOpenRooms={() => setMode('rooms')}
              onChanged={detail.reload}
              approvalLine={approvalLine}
            />
          ) : (
            <>
              {!detail.data && !detail.error ? <Skeleton preset="row" /> : null}
              {detail.error && !detail.data ? (
                <View style={styles.block}>
                  <Banner
                    tone="neutral"
                    title={offline ? PLAN_APP.offlineNoCache : TEAM_APP.loadFailed}
                  />
                  <Button label={PLAN_APP.tryAgain} variant="secondary" onPress={detail.reload} />
                </View>
              ) : null}
              {brief}
            </>
          )}
        </View>
      </PushedScreen>
    );
  }

  // UX-06: the page fills from the top down, so nothing on it moves while the rest arrives.
  const settled = (l: { data: unknown; error: unknown }) => !!(l.data || l.error);
  const brainIn = settled(brain);
  // Someone who only looks has a strip above the name, so for them the page waits.
  const early =
    !!known && known.role !== 'viewer' && known.role !== 'commenter' && !settled(detail);
  const headReady = early || (settled(detail) && (card.data !== null || !!card.error || !!known));
  const stepsReady =
    settled(detail) &&
    settled(jobs) &&
    !journey.loading &&
    settled(people) &&
    !(nextOn && next.load.kind === 'loading');
  const nextCard = nextOn ? (
    <ProjectNext
      load={next.load}
      onBrief={() => setMode('brief')}
      onNotNow={(step) => void next.dismiss(step)}
    />
  ) : null;

  const peopleBlock = people.data ? (
    <View style={styles.part} testID="project-people">
      <Text variant="title2" accessibilityRole="header">
        {TEAM_APP.people}
      </Text>
      {people.data.people.map((p, i) => (
        // 004: who, then what they are here for. No chevron: there is no page behind a person.
        <View
          key={`${p.role}-${i}`}
          style={styles.person}
          accessible
          accessibilityLabel={[
            `${personName(p)}. ${personRole(p)}`,
            ...(p.plans.length ? [TEAM_APP.onPlans(p.plans.map((x) => x.title))] : []),
          ].join('. ')}
        >
          <Avatar name={p.first_name ?? personName(p)} />
          <View style={styles.personText}>
            <Text variant="body">{personName(p)}</Text>
            <Text variant="small" tone="tertiary">
              {personRole(p)}
            </Text>
            {p.plans.length ? (
              <Text variant="caption" tone="tertiary">
                {TEAM_APP.onPlans(p.plans.map((x) => x.title))}
              </Text>
            ) : null}
          </View>
        </View>
      ))}
      <Text variant="caption" tone="tertiary">
        {TEAM_APP.peopleHelp}
      </Text>
      {owner && spine ? (
        <Button
          label={TEAM_APP.invitePeople}
          variant="secondary"
          onPress={() => router.push(projectHref(id, { view: 'people' }))}
        />
      ) : null}
    </View>
  ) : null;

  return (
    <PushedScreen
      // The page says the project's name itself, large, under its photo.
      title={detail.data ? TEAM_APP.projectTitle : (projectName ?? TEAM_APP.projectTitle)}
      banner={offlineLine}
      footer={modeBar}
      footerEdge
      pull={pull}
      // 004: rename, duplicate, archive or delete, for the owner alone. 014: anybody else gets a
      // menu that only opens pages they may already read.
      actions={
        owner && detail.data
          ? [
              {
                icon: 'more',
                label: SPINE_COPY.projectMenu(detail.data.name),
                onPress: () => actions.openMenu(detail.data!),
              },
            ]
          : member && detail.data
            ? [
                {
                  icon: 'more',
                  label: SPINE_COPY.projectMenu(detail.data.name),
                  onPress: () => setMemberMenu(true),
                },
              ]
            : undefined
      }
    >
      {actions.sheets}
      <BottomSheet
        visible={memberMenu}
        onClose={() => setMemberMenu(false)}
        title={projectName ?? TEAM_APP.title}
      >
        <ListRow
          icon="history"
          title={SPINE_COPY.memberActivity}
          onPress={() => {
            setMemberMenu(false);
            router.push(projectActivityHref(id, { name: projectName || undefined }));
          }}
          testID="member-activity"
        />
        {spine ? (
          <ListRow
            icon="library"
            title={SPINE_COPY.memberFiles}
            supporting={SPINE_COPY.memberFilesSub}
            onPress={() => {
              setMemberMenu(false);
              router.push(projectHref(id, { view: 'files' }));
            }}
            testID="member-files"
          />
        ) : null}
      </BottomSheet>
      {detail.data?.archived ? <Banner tone="neutral" title={HUB.archived} /> : null}
      {notice ? <Banner tone="neutral" title={notice} /> : null}
      {journey.failed ? <Banner tone="danger" title={JOURNEY_WORDS.saveFailed} /> : null}
      {/* 014: someone else's project says so first. */}
      {viewOnly ? <ViewOnlyStrip ownerName={ownerName} testID="project-view-only" /> : null}
      {/* P2.3 (027): the Project Brain opens as a sheet over this overview. */}
      {mode === 'brain' ? (
        <ProjectBrainSheet
          projectId={id}
          name={projectName}
          onClose={() => setMode(null)}
          onResolveBrief={() => setMode('brief')}
          approvalLine={approvalLine}
        />
      ) : null}
      <InOrder
        parts={[
          {
            key: 'summary',
            ready: headReady,
            node:
              detail.data || (early && known) ? (
                <HubSummary
                  detail={detail.data}
                  rooms={brain.data ? brain.data.rooms.length : null}
                  professional={job?.professional_name ?? proPerson?.first_name ?? null}
                  jobs={liveJobs.length}
                  keptLoading={pending || kept.status === 'loading'}
                  keptBudget={
                    kept.status === 'ready' ? kept.context.request_brief?.budget_band : null
                  }
                  role={me ? TEAM_APP.role[me.role] : null}
                  activeAt={listed?.last_activity_at ?? detail.data?.updated_at ?? ''}
                  cover={
                    listed?.cover_file_id ? <ProjectCover id={id} hasCover token={token} /> : null
                  }
                  name={detail.data?.name ?? known?.name ?? ''}
                  stages={
                    stepsReady && journey.data ? (
                      <JourneyStepper
                        stages={journey.data.stages}
                        canSkip={journey.data.can_skip && !offline}
                        busy={journey.busy}
                        next={nextCard}
                        onOpen={openRef}
                        onMark={(s, needed) => void journey.mark(s.key, needed)}
                      />
                    ) : !stepsReady ? (
                      // As tall as the steps to come, so the page does not read as the shorter layout first.
                      <View testID="journey-loading">
                        {Array.from({ length: JOURNEY_STEPS }, (_, i) => (
                          <Skeleton key={i} preset="row" now />
                        ))}
                      </View>
                    ) : stages.length ? (
                      <ProjectStages steps={stages} testID="hub-stages" />
                    ) : null
                  }
                  next={
                    !stepsReady || journey.data?.stages.some((s) => s.state === 'current')
                      ? null
                      : nextCard
                  }
                  facts={stepsReady && brainIn && settled(jobs)}
                  onRooms={() => setMode('rooms')}
                  onBudget={() => {
                    setMode('brief');
                    setBriefTab('budget');
                  }}
                  onProfessional={owner && job ? () => router.push(jobHref(job.id)) : undefined}
                />
              ) : null,
          },
          {
            key: 'kept-rooms',
            ready: true,
            node: owner ? <KeptRooms projectId={id} /> : null,
          },
          {
            key: 'start',
            ready: stepsReady && brainIn && settled(jobs),
            node:
              owner && detail.data ? (
                <ProjectStart projectId={id} planIds={detail.data.plans.map((p) => p.id)} />
              ) : null,
          },
          {
            key: 'failed',
            ready: true,
            node: failed ? (
              <View style={styles.block}>
                <Banner
                  tone="neutral"
                  title={offline ? PLAN_APP.offlineNoCache : TEAM_APP.loadFailed}
                />
                <Button
                  label={PLAN_APP.tryAgain}
                  variant="secondary"
                  onPress={() => {
                    people.reload();
                    steps.reload();
                  }}
                />
              </View>
            ) : null,
          },
          // 014: someone looking at another's project sees its rooms and its people first.
          {
            key: 'viewrooms',
            ready: brainIn,
            node:
              viewOnly && brain.data ? (
                <HubRooms brain={brain.data} onOpen={() => setMode('rooms')} />
              ) : null,
          },
          { key: 'viewpeople', ready: settled(people), node: viewOnly ? peopleBlock : null },
          {
            key: 'brief',
            loads: true,
            ready: settled(people) && (!people.data || asks),
            empty: !detail.data && !people.data,
            node: brief,
          },
          {
            key: 'brain',
            ready: brainIn,
            node: brain.data ? (
              <HubBrain brain={brain.data} onOpen={() => setMode('brain')} />
            ) : null,
          },
          {
            key: 'selections',
            loads: true,
            ready: selections !== null,
            empty: selections === false,
            node: <HubSelections projectId={id} pulls={pulls} onSettled={setSelections} />,
          },
          {
            key: 'decisions',
            ready: brainIn,
            node: brain.data ? (
              <HubDecisions
                brain={brain.data}
                onOpen={() => {
                  setMode('brief');
                  setBriefTab('decisions');
                }}
              />
            ) : null,
          },
          {
            key: 'jobs',
            ready: settled(jobs),
            node: jobs.data ? (
              <View style={styles.part} testID="project-jobs">
                <Text variant="title2" accessibilityRole="header">
                  {TEAM_APP.jobs}
                </Text>
                {jobs.data.data.length === 0 ? (
                  <Text variant="small" tone="secondary">
                    {TEAM_APP.jobsEmpty}
                  </Text>
                ) : null}
                {jobs.data.data.map((j) =>
                  // A job opens for its two parties; other people on the project read its line only.
                  owner ? (
                    <ListRow
                      key={j.id}
                      title={j.title}
                      supporting={jobLine(j)}
                      onPress={() => router.push(jobHref(j.id))}
                      testID={`project-job-${j.id}`}
                    />
                  ) : (
                    <View
                      key={j.id}
                      style={styles.line}
                      accessible
                      accessibilityLabel={`${j.title}. ${jobLine(j)}`}
                    >
                      <Text variant="body">{j.title}</Text>
                      <Text variant="caption" tone="tertiary">
                        {jobLine(j)}
                      </Text>
                    </View>
                  ),
                )}
              </View>
            ) : null,
          },
          {
            key: 'approvals',
            ready: settled(approvals),
            node: approvals.data ? (
              <View style={styles.part} testID="project-approvals">
                <Text variant="title2" accessibilityRole="header">
                  {TEAM_APP.approvals}
                </Text>
                {approvals.data.data.length === 0 ? (
                  <Text variant="small" tone="secondary">
                    {TEAM_APP.approvalsEmpty}
                  </Text>
                ) : null}
                {approvals.data.data.map((a) => {
                  const l = approvalLine(a);
                  return (
                    <View
                      key={a.id}
                      style={styles.line}
                      accessible
                      accessibilityLabel={`${l.title}. ${l.detail}`}
                    >
                      <Text variant="body">{l.title}</Text>
                      <Text variant="caption" tone="tertiary">
                        {l.detail}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : null,
          },
          {
            key: 'feed',
            ready: settled(feed),
            node: feed.data ? (
              <HubActivity feed={feed.data} projectId={id} name={projectName} />
            ) : null,
          },
          {
            key: 'drawings',
            ready: settled(drawings),
            node: drawings.data ? <HubDrawings feed={drawings.data} canOpen={phoneEdit} /> : null,
          },
          {
            key: 'items',
            ready: !spine || settled(items),
            node: items.data ? <HubItems items={items.data} projectId={id} /> : null,
          },
          {
            key: 'shortlist',
            loads: true,
            ready: shortlist !== null,
            empty: shortlist === false,
            node: <HubShortlist projectId={id} pulls={pulls} onSettled={setShortlist} />,
          },
          {
            key: 'pros',
            ready: !spine || settled(items),
            node:
              items.data &&
              items.data.viewer_role !== 'professional' &&
              (approvals.data || approvals.error) ? (
                <HubFindPros projectId={id} approvals={approvals.data?.data ?? []} />
              ) : null,
          },
          { key: 'people', ready: settled(people), node: viewOnly ? null : peopleBlock },
          {
            key: 'steps',
            ready: settled(steps),
            node: steps.data ? (
              <View style={styles.part} testID="project-checklist">
                <Text variant="title2" accessibilityRole="header">
                  {TEAM_APP.checklist}
                </Text>
                {steps.data.items.length === 0 ? (
                  <Text variant="small" tone="secondary">
                    {canStep
                      ? TEAM_APP.checklistEmpty
                      : `${TEAM_APP.checklistNone} ${TEAM_APP.readOnly}`}
                  </Text>
                ) : null}
                {steps.data.items.map((s) => (
                  <Checkbox
                    key={s.id}
                    label={s.title}
                    description={stepLine(s)}
                    checked={s.done}
                    disabled={!canStep || offline || busy !== null}
                    reason={!canStep ? TEAM_APP.readOnly : offline ? TEAM_APP.offline : undefined}
                    onChange={(next) => void tick(s, next)}
                  />
                ))}
                {canStep && steps.data.items.length < steps.data.max && !adding ? (
                  <Button
                    label={TEAM_APP.addOpen}
                    icon="add"
                    variant="secondary"
                    size="md"
                    fullWidth={false}
                    onPress={() => setAdding(true)}
                    testID="step-open"
                  />
                ) : null}
                {canStep && steps.data.items.length < steps.data.max && adding ? (
                  <View style={styles.block}>
                    <TextField
                      label={TEAM_APP.stepTitle}
                      value={title}
                      onChangeText={setTitle}
                      maxLength={120}
                      testID="step-title"
                    />
                    <TextField
                      label={TEAM_APP.stepWho}
                      value={who}
                      onChangeText={setWho}
                      maxLength={60}
                      testID="step-who"
                    />
                    <DateField
                      key={dueKey}
                      label={TEAM_APP.stepDate}
                      initial={null}
                      onChange={setDue}
                      onBlank={setDueBlank}
                      error={!due && !dueBlank ? TEAM_APP.stepDateHalf : null}
                      testID="step-due"
                    />
                    {dueBlank ? null : (
                      <Button
                        label={TEAM_APP.stepDateClear}
                        variant="tertiary"
                        onPress={clearDue}
                      />
                    )}
                    <Button
                      label={TEAM_APP.add}
                      variant="secondary"
                      loading={busy === 'add'}
                      loadingLabel={TEAM_APP.adding}
                      disabled={offline || !title.trim() || (!due && !dueBlank)}
                      reason={offline ? TEAM_APP.offline : undefined}
                      onPress={() => void add()}
                      testID="step-add"
                    />
                  </View>
                ) : null}
                {canStep && steps.data.items.length >= steps.data.max ? (
                  <Text variant="small" tone="secondary">
                    {TEAM_APP.limit}
                  </Text>
                ) : null}
                {error ? <Banner tone="danger" title={error} /> : null}
                <Text variant="caption" tone="tertiary">
                  {TEAM_APP.noDateNote}
                </Text>
              </View>
            ) : null,
          },
        ]}
      />
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[8] },
  part: {
    gap: space[8],
    paddingTop: space[16],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
  line: { gap: space[2] },
  person: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  personText: { flex: 1, gap: space[2] },
  briefBody: { gap: space[16] },
});
