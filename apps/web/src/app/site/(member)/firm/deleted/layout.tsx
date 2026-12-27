import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { siteFeatures } from '@/lib/site-features';

/** The report answers 404 while the switch is off. */
export default async function DeletedLayout({ children }: { children: ReactNode }) {
  if (!(await siteFeatures()).firmPrivacy) notFound();
  return children;
}
