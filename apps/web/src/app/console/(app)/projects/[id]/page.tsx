import { AppFeatures } from '@tatva/contracts';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { publicGet } from '@/lib/admin-api';
import { requireStaff } from '@/lib/admin-session';
import { ProjectRecordScreen } from './ProjectRecordScreen';

/** UX-07: the tab title follows the record's own word. */
export async function generateMetadata(): Promise<Metadata> {
  const features = await publicGet('/app/features', AppFeatures);
  return { title: features?.flags.mvx_project_words?.state === 'on' ? 'Job' : 'Project' };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * ADM-PR-01, staff read-only project view (PR1.4, D-PR1-24, D-PR1-52; layout PROPOSED). Every staff role
 * may open it; the read happens in the browser after the access reason and is audited with it. The page
 * title never carries the project's name.
 */
export default async function ProjectRecordPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  return <ProjectRecordScreen key={id} projectId={id} />;
}
