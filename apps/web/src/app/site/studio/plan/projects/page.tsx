import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { ProjectsPage } from '@/components/plan-studio/account/ProjectsPage';
import { accountPagesEnabled } from '@/components/plan-studio/account/pages-enabled';
import { siteFeatures } from '@/lib/site-features';

/**
 * DS-009 (BF-081): the member's home projects. The DS prompt proposed `/studio`; Track C owns that
 * path, so it lives under `/studio/plan` (BF house rule 10). Never indexed.
 */
export const metadata: Metadata = {
  title: { absolute: 'Your home projects | Tatva Plan Studio' },
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function PlanProjectsPage() {
  if (!accountPagesEnabled(process.env)) notFound();
  // UX-07 FR-4: with the member shell on, Projects live at /projects.
  const features = await siteFeatures();
  if (features.memberShell) redirect('/projects');
  return <ProjectsPage consultation={features.consultation === true} />;
}
