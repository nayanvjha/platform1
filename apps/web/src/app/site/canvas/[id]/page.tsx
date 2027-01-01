import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { CanvasEditor } from '@/components/canvas/CanvasEditor';
import { readAppFeatures } from '@/lib/site-features';
import { webFlagOn } from '@/lib/web-features';

export const metadata: Metadata = { title: { absolute: 'Moodboard | Tatva' } };

/** G-13: one Creative Canvas, full screen. */
export default async function CanvasPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  // G-14 and G-15: the interior tools, export, comments and sharing follow their own switches.
  const flags = (await readAppFeatures())?.flags as
    Record<string, { state: string } | undefined> | undefined;
  const on = (k: string) => flags?.[k]?.state === 'on';
  const asked = (await searchParams)?.do;
  return (
    <CanvasEditor
      // One canvas can lead to another (a template), and nothing unsaved may follow it there.
      key={id}
      id={id}
      interior={on('canvas_interior_tools')}
      // SMC-26: `?do=plan` opens the board brief, where a plan is started (after sign-in too).
      openBrief={on('smc_journey') && asked === 'plan'}
      // MB-08: a moodboard started "With Tatva AI" opens on the Tatva AI brief; nothing is asked yet.
      openAssist={asked === 'assist'}
      features={{
        export: on('canvas_export'),
        comments: on('canvas_comments'),
        sharing: on('canvas_sharing'),
        realtime: on('canvas_realtime'),
        boardBrief: on('board_brief'),
        roomImage: on('image_generate'),
        // `GET /app/features` has no `plan_studio`: Plan Studio's public name is `plan_generation`,
        // so this read off everywhere. SMC-26 reads the right one, only with its own switch on.
        planThis:
          on('plan_studio') ||
          (on('smc_journey') && on('plan_generation') && webFlagOn('plan_generation', process.env)),
        revisionReasons: on('dataset_signals'),
        boardCheck: on('smc_board_check'),
        edit: on('smc_canvas_edit'),
        templates: on('smc_templates'),
        polish: on('smc_canvas_polish'),
        share: on('mvx_moodboard_share'),
        redesign: on('mvx_ai_references') && on('mvx_ai_designer_entry') && on('ai_workspace'),
        products: on('mvx_moodboard_products'),
        palette: on('mvx_moodboard_palette'),
        assist: on('mvx_moodboard_assist') && on('canvas_interior_tools'),
        notes: on('mvx_moodboard_notes'),
        enquiry: on('mvx_consultation') && on('mvx_shortlist'),
        scaleGate: on('mvx_plan_scale_gate'),
      }}
    />
  );
}
