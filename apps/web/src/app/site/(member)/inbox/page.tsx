import type { Metadata } from 'next';
import { Inbox } from '@/components/member/Inbox';
import { memberRole } from '@/lib/member-server';
import { cookies } from 'next/headers';

// Static on purpose: no name or message ever reaches the tab title (section 11).
export const metadata: Metadata = { title: { absolute: 'Inbox | Tatva' } };

/** UX-08 FR-2: messages and updates in one place. */
export default async function MemberInbox() {
  const cookieHeader = (await cookies())
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  return <Inbox role={await memberRole(cookieHeader)} />;
}
