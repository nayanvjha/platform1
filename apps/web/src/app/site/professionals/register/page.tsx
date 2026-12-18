import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProRegistration } from '@/components/pro-registration/ProRegistration';
import { readAppFeatures } from '@/lib/site-features';
import { proRegistrationWebOn } from '@/lib/web-features';

/**
 * HZ-01 (FR-9): professional registration on the web. A new route behind the web switch
 * `mvx_pro_registration_web` (which needs registration v2) and web sign-in: 404 while either is
 * off. A professional's own draft, so never indexed. The API is the guard on every read and save.
 */
export const metadata: Metadata = {
  title: { absolute: 'Work with Tatva as a professional | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ step?: string | string[] }>;
}) {
  const state = (await readAppFeatures())?.flags.mvx_pro_registration_web?.state ?? null;
  if (!proRegistrationWebOn(state, process.env)) notFound();
  const step = (await searchParams).step;
  return <ProRegistration initialStep={Array.isArray(step) ? step[0] : step} />;
}
