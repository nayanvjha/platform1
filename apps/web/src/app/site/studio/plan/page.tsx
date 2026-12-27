import { tokens } from '@tatva/tokens';
import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { PlanId } from '@tatva/contracts';
import { parsePlacementConfig } from '@tatva/design';
import { z } from 'zod';
import { planFixtureFromQuery } from '@/components/plan-studio/fixture';
import { PlanStudio } from '@/components/plan-studio/PlanStudioClient';
import { planVastuEngine } from '@/components/plan-studio/vastu-engine';
import { NotAvailable } from '@/components/states/NotAvailable';
import { signedIn } from '@/lib/signed-in';
import { readAppFeatures, siteFeatures } from '@/lib/site-features';
import {
  editor3dOn,
  NOT_AVAILABLE_COPY,
  pictureFromViewOn,
  memberSignInOn,
  storedFlagOn,
  type WebFlag,
} from '@/lib/web-features';

/**
 * Plan Studio (PS-1, TATVA-DOCS/32-AI-DESIGN-STUDIO/03). Behind the `plan_generation` flag, as
 * staff set it (`storedFlagOn`); `PLAN_STUDIO=off` on this server switches it off too. Never
 * indexed. Everything runs in the browser on the deterministic `@tatva/design` engine; nothing is
 * sent to a server. Switched off, the link shows "Not available" (spec 7.6) instead of a 404.
 */
export const metadata: Metadata = {
  title: { absolute: 'Plan Studio (preview) | Tatva' },
  robots: { index: false, follow: false },
};

/**
 * BF-150 (D-BF-1500, REVIEW): the Plan Studio page's own viewport (the root layout's is unchanged,
 * so other pages do not move). `viewportFit: 'cover'` lets the studio run under a notch and a
 * home bar, and the top bar, the sheets and the undo toast pad themselves with the safe-area
 * insets. `interactiveWidget: 'resizes-content'` makes Chrome on Android shrink the page when the
 * on-screen keyboard opens, so the conversation sheet sits above it; Safari, which ignores it,
 * lifts the sheet by the visual viewport instead (`keyboard-inset.ts`).
 */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: tokens.semantic.bg.page,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
};

export const dynamic = 'force-dynamic';

export default async function PlanStudioPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // QA-09 AC-3: each Plan Studio tool follows the switch staff set in the console (`storedFlagOn`).
  const stored = (await readAppFeatures())?.flags;
  const toolOn = (id: WebFlag) => storedFlagOn(id, stored?.[id]?.state, process.env);
  if (!toolOn('plan_generation')) {
    return (
      <NotAvailable
        title={NOT_AVAILABLE_COPY.title}
        code={NOT_AVAILABLE_COPY.code}
        action={<Link href="/">{NOT_AVAILABLE_COPY.action}</Link>}
      >
        {NOT_AVAILABLE_COPY.body}
      </NotAvailable>
    );
  }
  const query = await searchParams;
  // `?fixture=grid-400` opens a test plan in local and test builds only (DS-027, D-DS-033).
  const fixture = planFixtureFromQuery(query.fixture, {
    APP_ENV: process.env.APP_ENV,
    PLAN_STUDIO: 'on',
  });
  // BF-011: PLAN_STUDIO_SIMPLE=on offers the Simple editing mode (off unless set). It is read
  // here on the server, so the browser cannot turn Simple mode on by itself.
  const simple = process.env.PLAN_STUDIO_SIMPLE === 'on';
  // BF-012: `?open=<plan id>` opens a plan saved in this browser (the examples page's "Start from
  // this example"). Only an id is in the address, never the person's words; Simple only.
  const open = PlanId.safeParse(query.open);
  // BF-090 (D-BF-0902): generic furniture only with PLAN_STUDIO_FURNITURE=on (off on staging while
  // SD-28 is open). Read here on the server; the browser cannot switch it on by itself.
  const furniture = process.env.PLAN_STUDIO_FURNITURE === 'on';
  // IE-M1c/d/e: the placement rules (`clearance,free_standing,bathroom_set`), each off unless
  // named. Read here on the server; the browser cannot switch a rule on by itself.
  const placement = parsePlacementConfig(process.env.PLAN_STUDIO_PLACEMENT);
  // BF-081 (DS-008, SD-01 option B): account saving only with WEB_MEMBER_SIGNIN=on (off unless
  // set; the API's `features.web_member_signin` must be on too). `?plan=<id>` opens an account plan.
  const account = memberSignInOn(process.env);
  const accountPlan = z.uuid().safeParse(query.plan);
  // BF-110 (D-BF-1105): PLAN_STUDIO_MODEL_PATH=on lets the screens ask the API to read words when
  // the person is signed in and the capability is on. Off unless set; never set on staging by
  // BF-110 (MVP-D-003). Read here on the server; the browser cannot switch it on by itself.
  const modelPath = process.env.PLAN_STUDIO_MODEL_PATH === 'on';
  // SI-002/004/005/006: which read-only Spatial Intelligence panels the editor shows. Read on the
  // server so the browser cannot switch them on.
  const spatial = {
    index: toolOn('spatial_index'),
    findings: toolOn('spatial_findings'),
    recommendations: toolOn('spatial_recommendations'),
    report: toolOn('spatial_report'),
    simulation: toolOn('spatial_simulation'),
    capture: toolOn('spatial_capture'),
    // PS-02: the API's own switch, so the scale row says what the server derives. PS-06 (FR-7): on
    // with the upload switch too, so an uploaded plan with no scale never shows a made-up size.
    scaleGate:
      (await readAppFeatures())?.flags.mvx_plan_scale_gate?.state === 'on' ||
      (await readAppFeatures())?.flags.mvx_plan_upload_in_project?.state === 'on',
    input: toolOn('plan_input'),
    // PS-06: the API's own switch (stored settings row), like the scale gate above.
    uploadInProject: (await readAppFeatures())?.flags.mvx_plan_upload_in_project?.state === 'on',
    // INT-01: the plan start names the project an uploaded plan is for, to a signed-in member.
    projectContext:
      (await siteFeatures()).projectContext === true &&
      (await readAppFeatures())?.flags.mvx_plan_upload_in_project?.state === 'on' &&
      (await signedIn({ signIn: account })),
    runningDims: toolOn('plan_tape_measure'),
    ceilings: toolOn('plan_ceilings'),
    modules: toolOn('plan_modules'),
    panels: toolOn('plan_panels'),
    cameras: toolOn('plan_saved_cameras'),
    exportIfc: toolOn('plan_export_ifc'),
    exportXlsx: toolOn('plan_export_boq_xlsx'),
    // PS-04: the API's own switch, so the export dialog says whether a file matches the plan.
    exportHash: (await readAppFeatures())?.flags.mvx_plan_export_hash?.state === 'on',
  };
  return (
    <PlanStudio
      fixture={fixture}
      generatorV2={toolOn('plan_generator_v2')}
      vastuEngine={planVastuEngine({ PLAN_VASTU_ENGINE: process.env.PLAN_VASTU_ENGINE })}
      spatial={spatial}
      simple={simple}
      openPlanId={simple && open.success ? open.data : null}
      furniture={furniture}
      placement={placement}
      modelPath={modelPath}
      // AHS-P03.3: the modelled piece's read-only Checks section.
      // Only Tatva AI can make a piece with parts, so the stored switch counts once that is on too;
      // until then these panels would have nothing to work on, and this server's variable decides.
      partModel={storedFlagOn(
        'part_model',
        stored?.part_model_ai?.state === 'on' ? stored.part_model?.state : null,
        process.env,
      )}
      // AHS-P05.1, P05.2: the web 3D editor workspace. The stored `editor_3d` switch from the API
      // decides; EDITOR_3D=on or off on this server overrides it (precedence in `editor3dOn`).
      editor3d={editor3dOn((await readAppFeatures())?.flags.editor_3d?.state ?? null, process.env)}
      // AHS-P07.1: "Picture from this view"; the stored switch decides (precedence in
      // `pictureFromViewOn`).
      pictureFromView={pictureFromViewOn(
        (await readAppFeatures())?.flags.plan_picture_from_view?.state ?? null,
        process.env,
      )}
      // AHS-P05.10: `?view=3d` (the Tatva AI dashboard's "Open in 3D"); nothing without the switch.
      start3d={query.view === '3d'}
      // BF-100 (D-BF-1004): the read-only 3D test hook, only in the Playwright test server.
      testHook={process.env.APP_ENV === 'test'}
      account={account}
      openAccountPlanId={account && accountPlan.success ? accountPlan.data : null}
    />
  );
}
