import { AppFeatures } from '@tatva/contracts';
import { cache } from 'react';
import { publicRead } from './public-api';
import { memberSignInOn, storedFlagOn } from './web-features';

/**
 * G-03: what the public navigation may link to, read once per request. The API's flags come from
 * the one flags route (`GET /app/features`, EC-003), so web and app agree; the web-only switches
 * (`PLAN_STUDIO`, `WEB_MEMBER_SIGNIN`) come from this server's environment. Any failure to read
 * the flags reads every flagged feature as off: a link is never shown to a page that may not work.
 */
export interface SiteFeatures {
  ideas: boolean;
  products: boolean;
  productSearch: boolean;
  plan: boolean;
  /** The AI Redesign workspace (web sign-in and `ai_workspace`). */
  redesign: boolean;
  signIn: boolean;
  /** AI-01: the guided "Redesign my room" (`mvx_ai_designer_entry`). Present only while on. */
  designer?: true;
  /** The member shell: `web_member_shell` and web sign-in. */
  memberShell: boolean;
  /** G-04: the editorial website (`site_editorial`). */
  editorial: boolean;
  /** G-04: whether the flags could be read at all; feature-dependent sections hide when not. */
  flagsRead: boolean;
  /** G-07: the public collections pages (`design_collections`, not the Boards flag `collections`). */
  collections: boolean;
  /** G-04: the Canvas product page (`canvas_web`, G-13); false until that flag exists. */
  canvas: boolean;
  /** G-10: the project spine (`project_spine`): project assets, people and the library. */
  projectSpine: boolean;
  /**
   * SMC-16: navigation V3 (`smc_nav_v3`, doc 19 section 3a). Present only while the flag is on, so
   * with it off this object, and everything drawn from it, is exactly today's.
   */
  navV3?: true;
  /** SMC-07: suggestions under the search box (`smc_search_suggest`). */
  searchSuggest: boolean;
  /** SMC-10: "Describe it" on the search page (`smc_nl_search`). */
  describeSearch: boolean;
  /** PT-06: one search with a scope (`mvx_search_v2`). Present only while on. */
  searchV2?: true;
  /** PT-06: Professionals is a scope of its own once the directory is on (`mvx_directory_v2`). */
  searchPros?: true;
  /** PT-07: search by photo (`mvx_visual_search`, with web sign-in). Present only while on. */
  photoSearch?: true;
  /** SMC-26: the home journey card (`smc_journey`, which needs the project spine). */
  journey: boolean;
  /** SMC-26: "Convert to plan" on a project's canvas: every switch the canvas asks for is on. */
  canvasToPlan: boolean;
  /** PS-06: "Upload a plan" and the plan list on a project (`mvx_plan_upload_in_project`). */
  uploadPlan?: boolean;
  /** One bedroom as a plan, in 3D and with an example price (`lab_room_page`). Present only while on. */
  bedroom?: true;
  /** Rooms kept in a member's project (`lab_room_save`, with web sign-in). Present only while on. */
  keptRooms?: true;
  /** A kept room goes to a professional with a request (`lab_send_room`). Present only while on. */
  sendRoom?: true;
  /** A quotation read beside a kept room (`lab_quote_check`). Present only while on. */
  quoteCheck?: true;
  /** PT-05: boards shared with family and a designer (`mvx_board_collab`, with web sign-in). Present only while on. */
  boardCollab?: true;
  /** HZ-09: the consultation request and its thread (`mvx_consultation`, with web sign-in). Present only while on. */
  consultation?: true;
  /** HZ-09 FR-3: the request may share ticked project items (`enquiry_project_share`). Present only while on. */
  consultationShare?: true;
  /** HZ-09 FR-3: and Tatva AI concepts (`ai_redesign` and `sharing` too). Present only while on. */
  consultationConcepts?: true;
  /** HZ-09 FR-2: the request starts with what the project holds (`mvx_project_context`). Present only while on. */
  consultationPrefill?: true;
  /** INT-01: member tools name the project they save into (`mvx_project_context`, in the member shell). Present only while on. */
  projectContext?: true;
  /** MB-01: "Moodboards" with its start sheet (`mvx_moodboard_entry` and `canvas_web`, in the member shell). Present only while on. */
  moodboards?: true;
  /** UX-04: one next step on the member's Home (`mvx_home_next_step`, with the project spine, in the member shell). Present only while on. */
  homeNext?: true;
  /** UX-04 FR-4: "Describe the room you want" on Home (the guided designer must open too). Present only while on. */
  describeRoom?: true;
  /** PT-04 FR-8: "Save to a board" on the web idea page (`mvx_save_v2`, with web sign-in). Present only while on. */
  saveV2?: true;
  /** PT-04: the web save files into the room's section (`smc_board_sections` too). */
  saveSections?: true;
  /** INT-02: Tatva AI pictures chosen for a project (`mvx_ai_project_records`). Present only while on. */
  aiRecords?: true;
  /** PT-10 FR-5: the public `/rights/notice` page (`mvx_rights_notice`). Present only while on. */
  rightsNotice?: true;
  /** HZ-10 FR-7: the professional's `/pro` page (`mvx_pro_pipeline`). Present only while on. */
  proPipeline?: true;
  /** HZ-10: `/pro` links a lead to its thread; the thread page is HZ-09's (`mvx_consultation`). */
  proThread?: true;
  /** INT-05: the quote document on a job (`quotation_studio`). Present only while on. */
  quoteDocument?: true;
  /** INT-05 FR-7: two or three quotes side by side (`mvx_quote_compare` too). Present only while on. */
  quoteCompare?: true;
  /** Firms and their jobs for clients not on Tatva (`lab_firms`, which needs the quote document). Present only while on. */
  firms?: true;
  /** A firm's own rate file (`lab_firm_rates` too). Present only while on. */
  firmRates?: true;
  /** A client's room in a firm's job (`lab_client_rooms`). Present only while on. */
  clientRooms?: true;
  /** A firm's page opens on what waits on this person (`lab_firm_today`). */
  firmToday?: true;
  /** A job's site work after its client agreed (`lab_firm_site`). */
  firmSite?: true;
  /** A design's cost at the firm's own rates (`lab_cost_sheet` too). Present only while on. */
  firmCost?: true;
  /** A proposal made from a design, and the client's answer (`lab_proposal` too). */
  firmProposal?: true;
  /** A firm's data and what it allows (`lab_firm_privacy` too). Present only while on. */
  firmPrivacy?: true;
  /** Client and internal files of a firm's quote (`lab_firm_exports` too). Present only while on. */
  firmFiles?: true;
  /** Timing a task on a firm's job (`lab_pilot_measure` too). Present only while on. */
  firmTiming?: true;
  /** The check of a quote and what a job cost (`lab_actuals` too). Present only while on. */
  firmActuals?: true;
  /** INT-06: the start of a job and its tabs (`mvx_job_start`). Present only while on. */
  jobStart?: true;
  /** INT-07: the project's steps and the Project Brain (`mvx_brain_panel`). Present only while on. */
  brainPanel?: true;
  /** INT-08 (`mvx_journey_notices`): Home continues where the member left off. */
  lastProject?: true;
  /**
   * PT-09: Homes and Following on the Community page, and Follow on a home (`mvx_community_follows`,
   * in the member shell). Present only while on.
   */
  communityFollows?: true;
  /** PT-09: private questions on a photo and both question lists (`mvx_photo_questions`). Present only while on. */
  photoQuestions?: true;
  /**
   * PT-09 legal gate (CQ-05, CQ-07): published answers under a photo, and every word about
   * publishing (`mvx_photo_answers_public`). Present only while plainly on.
   */
  photoAnswersPublic?: true;
}

export const readAppFeatures = cache(async (): Promise<AppFeatures | null> => {
  if (!process.env.API_INTERNAL_URL) return null;
  const res = await publicRead('/app/features', AppFeatures);
  return res.kind === 'ok' ? res.data : null;
});

export function siteFeaturesFrom(
  flags: AppFeatures | null,
  env: Record<string, string | undefined>,
): SiteFeatures {
  const on = (id: keyof AppFeatures['flags']) => (flags?.flags[id]?.state ?? 'off') !== 'off';
  const signIn = memberSignInOn(env);
  const planOn = storedFlagOn('plan_generation', flags?.flags.plan_generation?.state, env);
  const memberShell = signIn && (flags?.flags.web_member_shell?.state ?? 'off') === 'on';
  return {
    ideas: on('inspiration_feed'),
    products: on('catalogue'),
    productSearch: on('catalogue') && on('product_search'),
    plan: planOn,
    redesign: signIn && on('ai_workspace'),
    ...(signIn && on('ai_workspace') && flags?.flags.mvx_ai_designer_entry?.state === 'on'
      ? { designer: true as const }
      : {}),
    signIn,
    memberShell,
    editorial: (flags?.flags.site_editorial?.state ?? 'off') === 'on',
    flagsRead: flags !== null,
    collections:
      on('design_collections') && (flags?.flags.design_collections?.state ?? 'off') === 'on',
    // G-04: `/canvas` exists only once `features.canvas_web` exists (G-13) and is on. It is not
    // in the registry yet, so this is false and there is no page and no link.
    projectSpine: (flags?.flags.project_spine?.state ?? 'off') === 'on',
    searchSuggest:
      on('inspiration_feed') && (flags?.flags.smc_search_suggest?.state ?? 'off') === 'on',
    ...((flags?.flags.mvx_search_v2?.state ?? 'off') === 'on'
      ? {
          searchV2: true as const,
          ...((flags?.flags.mvx_directory_v2?.state ?? 'off') === 'on'
            ? { searchPros: true as const }
            : {}),
        }
      : {}),
    describeSearch: on('inspiration_feed') && (flags?.flags.smc_nl_search?.state ?? 'off') === 'on',
    ...(signIn && (flags?.flags.mvx_visual_search?.state ?? 'off') === 'on'
      ? { photoSearch: true as const }
      : {}),
    journey: (flags?.flags.smc_journey?.state ?? 'off') === 'on',
    canvasToPlan:
      planOn &&
      (['smc_journey', 'canvas_web', 'board_brief', 'plan_generation'] as const).every(
        (k) => flags?.flags[k]?.state === 'on',
      ),
    canvas:
      (flags?.flags as Record<string, { state: string } | undefined> | undefined)?.canvas_web
        ?.state === 'on',
    // PS-06: only present when on, so older readers of the shape see no new key.
    ...(planOn && signIn && flags?.flags.mvx_plan_upload_in_project?.state === 'on'
      ? { uploadPlan: true as const }
      : {}),
    ...(flags?.flags.lab_room_page?.state === 'on' ? { bedroom: true as const } : {}),
    ...(memberShell && flags?.flags.lab_room_save?.state === 'on'
      ? {
          keptRooms: true as const,
          ...(flags.flags.lab_quote_check?.state === 'on' ? { quoteCheck: true as const } : {}),
        }
      : {}),
    ...(memberShell &&
    flags?.flags.lab_send_room?.state === 'on' &&
    flags.flags.mvx_consultation?.state === 'on' &&
    // The page chooses from the directory.
    flags.flags.mvx_directory_v2?.state === 'on'
      ? { sendRoom: true as const }
      : {}),
    ...(memberShell && (flags?.flags.mvx_board_collab?.state ?? 'off') === 'on'
      ? { boardCollab: true as const }
      : {}),
    ...(memberShell && (flags?.flags.mvx_consultation?.state ?? 'off') === 'on'
      ? {
          consultation: true as const,
          ...(flags?.flags.mvx_project_context?.state === 'on'
            ? { consultationPrefill: true as const }
            : {}),
          ...(flags?.flags.enquiry_project_share?.state === 'on'
            ? {
                consultationShare: true as const,
                ...(flags.flags.ai_redesign?.state === 'on' && flags.flags.sharing?.state === 'on'
                  ? { consultationConcepts: true as const }
                  : {}),
              }
            : {}),
        }
      : {}),
    ...(memberShell &&
    flags?.flags.mvx_moodboard_entry?.state === 'on' &&
    flags.flags.canvas_web?.state === 'on'
      ? { moodboards: true as const }
      : {}),
    ...(memberShell && flags?.flags.mvx_home_next_step?.state === 'on'
      ? {
          ...(flags.flags.project_spine?.state === 'on' ? { homeNext: true as const } : {}),
          ...(flags.flags.ai_workspace?.state === 'on' &&
          flags.flags.mvx_ai_designer_entry?.state === 'on'
            ? { describeRoom: true as const }
            : {}),
        }
      : {}),
    ...(memberShell && flags?.flags.mvx_project_context?.state === 'on'
      ? { projectContext: true as const }
      : {}),
    ...((flags?.flags.smc_nav_v3?.state ?? 'off') === 'on' ? { navV3: true as const } : {}),
    ...(memberShell && (flags?.flags.mvx_save_v2?.state ?? 'off') === 'on'
      ? {
          saveV2: true as const,
          ...((flags?.flags.smc_board_sections?.state ?? 'off') === 'on'
            ? { saveSections: true as const }
            : {}),
        }
      : {}),
    ...(memberShell && (flags?.flags.mvx_ai_project_records?.state ?? 'off') === 'on'
      ? { aiRecords: true as const }
      : {}),
    ...((flags?.flags.mvx_rights_notice?.state ?? 'off') === 'on'
      ? { rightsNotice: true as const }
      : {}),
    ...(memberShell && (flags?.flags.mvx_pro_pipeline?.state ?? 'off') === 'on'
      ? {
          proPipeline: true as const,
          ...(flags?.flags.mvx_consultation?.state === 'on' ? { proThread: true as const } : {}),
        }
      : {}),
    ...(memberShell && flags?.flags.mvx_community_follows?.state === 'on'
      ? { communityFollows: true as const }
      : {}),
    ...(memberShell && flags?.flags.mvx_photo_questions?.state === 'on'
      ? {
          photoQuestions: true as const,
          ...(flags.flags.mvx_photo_answers_public?.state === 'on'
            ? { photoAnswersPublic: true as const }
            : {}),
        }
      : {}),
    // INT-05 to INT-07 live on the project's own pages, so they need the project spine as well.
    ...(signIn && flags?.flags.project_spine?.state === 'on'
      ? {
          ...(flags.flags.quotation_studio?.state === 'on'
            ? {
                quoteDocument: true as const,
                ...(flags.flags.lab_firms?.state === 'on' ? { firms: true as const } : {}),
                ...(flags.flags.lab_client_rooms?.state === 'on'
                  ? { clientRooms: true as const }
                  : {}),
                ...(flags.flags.lab_firm_site?.state === 'on' ? { firmSite: true as const } : {}),
                ...(flags.flags.lab_firm_today?.state === 'on' ? { firmToday: true as const } : {}),
                ...(flags.flags.lab_firm_rates?.state === 'on' ? { firmRates: true as const } : {}),
                ...(flags.flags.lab_cost_sheet?.state === 'on' ? { firmCost: true as const } : {}),
                ...(flags.flags.lab_proposal?.state === 'on'
                  ? { firmProposal: true as const }
                  : {}),
                ...(flags.flags.lab_firm_privacy?.state === 'on'
                  ? { firmPrivacy: true as const }
                  : {}),
                ...(flags.flags.lab_firm_exports?.state === 'on'
                  ? { firmFiles: true as const }
                  : {}),
                ...(flags.flags.lab_pilot_measure?.state === 'on'
                  ? { firmTiming: true as const }
                  : {}),
                ...(flags.flags.lab_actuals?.state === 'on' ? { firmActuals: true as const } : {}),
                ...(flags.flags.mvx_quote_compare?.state === 'on'
                  ? { quoteCompare: true as const }
                  : {}),
              }
            : {}),
          ...(flags.flags.mvx_job_start?.state === 'on' ? { jobStart: true as const } : {}),
          ...(flags.flags.mvx_brain_panel?.state === 'on' ? { brainPanel: true as const } : {}),
          ...(flags.flags.mvx_journey_notices?.state === 'on'
            ? { lastProject: true as const }
            : {}),
        }
      : {}),
  };
}

export async function siteFeatures(): Promise<SiteFeatures> {
  return siteFeaturesFrom(await readAppFeatures(), process.env);
}
