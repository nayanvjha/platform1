import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LooksPage } from '@/components/ai-workspace/LooksPage';
import { memberSignInOn } from '@/lib/web-features';

/** AI-03 "Looks": the fifteen looks Tatva AI can use. Open signed out. Never indexed. */
export const metadata: Metadata = {
  title: { absolute: 'Looks | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default function Page() {
  if (!memberSignInOn(process.env)) notFound();
  return <LooksPage />;
}
