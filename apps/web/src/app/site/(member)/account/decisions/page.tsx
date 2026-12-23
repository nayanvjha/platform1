import { DECISIONS } from '@tatva/core';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DecisionsPage } from '@/components/member/DecisionsPage';
import { readAppFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: `${DECISIONS.title} | Tatva` } };

/** PT-10 part 3: decisions about the member's own content, behind `mvx_moderation_appeals`. */
export default async function MemberDecisions() {
  const flags = (await readAppFeatures())?.flags;
  if (flags?.mvx_moderation_appeals?.state !== 'on') notFound();
  return <DecisionsPage />;
}
