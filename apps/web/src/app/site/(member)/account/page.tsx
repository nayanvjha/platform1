import type { Metadata } from 'next';
import { AccountPage } from '@/components/plan-studio/account/AccountPages';
import { accessibilityOn } from '@/lib/accessibility-server';

export const metadata: Metadata = { title: { absolute: 'Account | Tatva' } };

/** G-03: the member's account and web sessions (moved from `/studio/plan/account`). */
export default async function MemberAccount() {
  return <AccountPage accessibility={await accessibilityOn()} />;
}
