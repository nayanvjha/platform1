import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { siteFeatures } from '@/lib/site-features';

/** The rate pages answer 404 while the switch is off. */
export default async function RatesLayout({ children }: { children: ReactNode }) {
  if (!(await siteFeatures()).firmRates) notFound();
  return children;
}
