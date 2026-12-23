import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { UsagePage } from '@/components/ai-workspace/ai-usage';
import { memberSignInOn } from '@/lib/web-features';

/** AI-10 (SCR-37): the member's allowance and recent runs. Signed in only. Never indexed. */
export const metadata: Metadata = {
  title: { absolute: 'Your designs with Tatva AI | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default function Page() {
  if (!memberSignInOn(process.env)) notFound();
  return <UsagePage />;
}
