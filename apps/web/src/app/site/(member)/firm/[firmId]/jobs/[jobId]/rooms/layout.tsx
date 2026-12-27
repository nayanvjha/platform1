import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = {
  title: { absolute: 'A client’s room | Tatva' },
  robots: { index: false, follow: false },
};

/** The rooms of a job answer 404 while the switch is off. */
export default async function RoomsLayout({ children }: { children: ReactNode }) {
  if (!(await siteFeatures()).clientRooms) notFound();
  return children;
}
