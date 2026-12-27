import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ProposalPage } from '@/components/member/firm/ProposalPage';
import { siteFeatures } from '@/lib/site-features';

/** 404 while the switch is off. */
export default async function Page({
  params,
}: {
  params: Promise<{ firmId: string; projectId: string }>;
}) {
  const { firmId, projectId } = await params;
  if (!z.uuid().safeParse(firmId).success || !z.uuid().safeParse(projectId).success) notFound();
  if (!(await siteFeatures()).firmProposal) notFound();
  return <ProposalPage key={projectId} firmId={firmId} projectId={projectId} />;
}
