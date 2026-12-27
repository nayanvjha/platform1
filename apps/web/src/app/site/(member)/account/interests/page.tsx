import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ChangeInterests } from '@/components/member/ChangeInterests';
import { WELCOME_COPY } from '@/content/site/welcome';
import { readAppFeatures } from '@/lib/site-features';

export const metadata: Metadata = {
  title: { absolute: `${WELCOME_COPY.intent.changeRow} | Tatva` },
};

/** UX-05 FR-8: the first answers, changed later. There only while `mvx_onboarding_intent` is on. */
export default async function MemberInterests() {
  const flags = (await readAppFeatures())?.flags;
  if (flags?.mvx_onboarding_intent?.state !== 'on') notFound();
  return <ChangeInterests taste={flags.mvx_taste_onboarding?.state === 'on'} />;
}
