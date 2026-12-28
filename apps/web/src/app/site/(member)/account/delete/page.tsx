import type { Metadata } from 'next';
import { DELETE_COPY, DeleteAccount } from '@/components/member/DeleteAccount';

export const metadata: Metadata = { title: { absolute: `${DELETE_COPY.title} | Tatva` } };

export default function MemberDeleteAccount() {
  return <DeleteAccount />;
}
