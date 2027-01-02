import type { Metadata } from 'next';
import { DeleteAccount } from '@/components/member/DeleteAccount';
import { DELETE_COPY } from '@/components/member/delete-account-copy';

export const metadata: Metadata = { title: { absolute: `${DELETE_COPY.title} | Tatva` } };

export default function MemberDeleteAccount() {
  return <DeleteAccount />;
}
