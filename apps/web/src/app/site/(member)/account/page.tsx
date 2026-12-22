import type { Metadata } from 'next';
import { MemberAccount } from '@/components/member/MemberAccount';
import { accessibilityOn } from '@/lib/accessibility-server';

export const metadata: Metadata = { title: { absolute: 'Account | Tatva' } };

/** G-03 and UX-08: the member's account and web sessions, in sections. */
export default async function MemberAccountPage() {
  const site = process.env.WEBSITE_URL?.replace(/\/+$/, '');
  return (
    <MemberAccount
      accessibility={await accessibilityOn()}
      privacyHref={site ? `${site}/legal#privacy` : null}
    />
  );
}
