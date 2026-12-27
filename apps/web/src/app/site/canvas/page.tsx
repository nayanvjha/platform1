import type { Metadata } from 'next';
import { CanvasList } from '@/components/canvas/CanvasList';
import { readAppFeatures } from '@/lib/site-features';

/** MB-01: the tab says what the page says. */
export async function generateMetadata(): Promise<Metadata> {
  const flags = (await readAppFeatures())?.flags as
    Record<string, { state: string } | undefined> | undefined;
  const on = flags?.mvx_moodboard_entry?.state === 'on';
  return { title: { absolute: on ? 'Moodboards | Tatva' : 'Canvas | Tatva' } };
}

/** G-13: the member's canvases (own and in their projects). */
export default async function CanvasListPage() {
  const flags = (await readAppFeatures())?.flags as
    Record<string, { state: string } | undefined> | undefined;
  return (
    <CanvasList
      templates={flags?.smc_templates?.state === 'on'}
      moodboard={flags?.mvx_moodboard_entry?.state === 'on'}
      projectContext={flags?.mvx_project_context?.state === 'on'}
      assist={
        flags?.mvx_moodboard_assist?.state === 'on' && flags.canvas_interior_tools?.state === 'on'
      }
    />
  );
}
