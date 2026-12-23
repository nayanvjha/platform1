import { DECISIONS } from '@tatva/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DecisionsPage } from '@/components/member/DecisionsPage';
import { readAppFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: `${DECISIONS.title} | Tatva` } };

/**
 * PT-10: decisions about the member's own content (`mvx_moderation_appeals`) and the complaints
 * waiting for their answer (`mvx_rights_notice`); the page is there while either is on.
 */
export default async function MemberDecisions() {
  const flags = (await readAppFeatures())?.flags;
  const decisions = flags?.mvx_moderation_appeals?.state === 'on';
  const rights = flags?.mvx_rights_notice?.state === 'on';
  if (!decisions && !rights) notFound();
  return <DecisionsPage decisions={decisions} rights={rights} />;
}
