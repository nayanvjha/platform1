import { notFound, redirect } from 'next/navigation';
import { loadProject } from '@/lib/public-pages';

/**
 * UX-08: a portfolio card opens the page homeowners see. The public read names whose it is, so the
 * member area needs no wider read of the profile; a project that is not public is not found.
 */
export default async function OpenPortfolioProject({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const project = await loadProject(id);
  if (project.kind === 'failed') throw new Error('project read failed');
  if (project.kind !== 'ok') notFound();
  redirect(
    `/professionals/${encodeURIComponent(project.data.professional.slug)}/work/${project.data.id}`,
  );
}
