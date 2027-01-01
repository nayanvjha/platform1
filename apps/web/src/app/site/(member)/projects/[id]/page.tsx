import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { RememberOpened } from '@/components/member/RememberOpened';
import { ProjectOverview } from '@/components/member/ProjectOverview';
import { SpineProject } from '@/components/member/SpineProject';
import { KeptRooms } from '@/components/room/KeptRooms';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Project | Tatva' } };

/**
 * G-03: one home project (`GET /home-projects/{id}`): its designs, each opening the Plan Studio.
 * G-10: with `features.project_spine` on, the overview with assets, people and steps.
 */
export default async function MemberProject({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const f = await siteFeatures();
  const remember = f.lastProject ? <RememberOpened kind="project" id={id} /> : null;
  const rooms = f.keptRooms ? <KeptRooms projectId={id} /> : null;
  return f.projectSpine ? (
    <>
      {remember}
      <SpineProject
        id={id}
        toPlan={f.canvasToPlan}
        aiRecords={f.aiRecords === true}
        tools={{
          ideas: f.ideas,
          canvas: f.canvas,
          design: f.redesign,
          designer: f.designer === true,
        }}
        rooms={rooms}
        uploadPlan={f.uploadPlan === true}
        brain={f.brainPanel ? { thread: f.consultation === true } : undefined}
        journey={
          f.journey
            ? { ideas: f.ideas, collections: f.collections, canvas: f.canvas, plan: f.plan }
            : undefined
        }
      />
    </>
  ) : (
    <>
      {remember}
      <ProjectOverview id={id} />
      {rooms}
    </>
  );
}
