import { AppFeatures, LocalityList } from '@tatva/contracts';
import type { Metadata } from 'next';
import { publicGet } from '@/lib/admin-api';
import { requireStaff } from '@/lib/admin-session';
import { ProjectListScreen } from './ProjectListScreen';

/** UX-07 FR-5: the tab title follows the list's own word. */
export async function generateMetadata(): Promise<Metadata> {
  return { title: (await jobWordsOn()) ? 'Jobs' : 'Projects' };
}

async function jobWordsOn(): Promise<boolean> {
  const features = await publicGet('/app/features', AppFeatures);
  return features?.flags.mvx_project_words?.state === 'on';
}
export const dynamic = 'force-dynamic';

/**
 * MVP-T17: every job, filtered and paged, each linked to its read-only record (ADM-PR-01). Every
 * staff role may open it; the read happens in the browser after the access reason and is audited
 * with it. The area filter lists the public localities (no staff read needed).
 */
export default async function ProjectListPage() {
  await requireStaff();
  const [locations, jobWords] = await Promise.all([
    publicGet('/locations', LocalityList),
    jobWordsOn(),
  ]);
  const areas = locations?.data ?? [];
  return (
    <ProjectListScreen areas={areas.map(({ id, name }) => ({ id, name }))} jobWords={jobWords} />
  );
}
