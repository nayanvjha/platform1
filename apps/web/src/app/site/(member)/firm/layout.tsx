import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Your firm | Tatva' } };

/** Every page of a firm answers 404 while the switch is off. */
export default async function FirmLayout({ children }: { children: ReactNode }) {
  if (!(await siteFeatures()).firms) notFound();
  return children;
}
