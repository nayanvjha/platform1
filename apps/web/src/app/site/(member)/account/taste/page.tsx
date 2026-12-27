import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { YourTaste } from '@/components/member/YourTaste';
import { readAppFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Your taste | Tatva' } };

/** PT-01 FR-4: the member's own picks. There only while `mvx_taste_onboarding` is on. */
export default async function MemberTaste({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const flags = (await readAppFeatures())?.flags;
  if (flags?.mvx_taste_onboarding?.state !== 'on') notFound();
  return <YourTaste editing={(await searchParams).edit === '1'} />;
}
