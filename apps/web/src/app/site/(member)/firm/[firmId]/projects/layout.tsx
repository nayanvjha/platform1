import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { siteFeatures } from '@/lib/site-features';

/** The cost pages answer 404 while the switch is off. */
export default async function DesignsLayout({ children }: { children: ReactNode }) {
  if (!(await siteFeatures()).firmCost) notFound();
  return children;
}
