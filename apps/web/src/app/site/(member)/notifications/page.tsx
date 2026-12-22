import { notFound, redirect } from 'next/navigation';
import { siteFeatures } from '@/lib/site-features';

/** UX-08 FR-2: notices live in the Inbox; old links and the header bell land on Updates. */
export default async function MemberNotifications() {
  // The layout's own check runs beside the page, so the redirect needs it too.
  if (!(await siteFeatures()).memberShell) notFound();
  redirect('/inbox?segment=updates');
}
