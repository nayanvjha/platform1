import { notFound } from 'next/navigation';
import { z } from 'zod';
import { CostPage } from '@/components/member/firm/CostPage';
import { siteFeatures } from '@/lib/site-features';

export default async function Page({
  params,
}: {
  params: Promise<{ firmId: string; projectId: string }>;
}) {
  const { firmId, projectId } = await params;
  if (!z.uuid().safeParse(firmId).success || !z.uuid().safeParse(projectId).success) notFound();
  return (
    <CostPage
      key={projectId}
      firmId={firmId}
      projectId={projectId}
      proposal={(await siteFeatures()).firmProposal}
    />
  );
}
