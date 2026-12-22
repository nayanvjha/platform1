import { redirect } from 'next/navigation';

/** UX-08 FR-2: notices live in the Inbox; old links and the header bell land on Updates. */
export default function MemberNotifications() {
  redirect('/inbox?segment=updates');
}
