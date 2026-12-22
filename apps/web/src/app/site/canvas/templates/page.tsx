import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { TemplatesPage } from '@/components/canvas/templates/TemplatesPage';
import { readAppFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Start a moodboard | Tatva' } };

/** SMC-02: the template gallery. 404 while `features.smc_templates` is off, as its API routes are. */
export default async function CanvasTemplatesRoute() {
  const flags = (await readAppFeatures())?.flags as
    Record<string, { state: string } | undefined> | undefined;
  if (flags?.smc_templates?.state !== 'on') notFound();
  return (
    <TemplatesPage
      projectContext={flags?.mvx_project_context?.state === 'on'}
      brief={flags?.mvx_moodboard_brief?.state === 'on'}
    />
  );
}
