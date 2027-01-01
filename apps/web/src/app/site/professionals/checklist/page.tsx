import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProChecklist } from '@/components/pro-checklist/ProChecklist';
import { checklistItemFrom } from '@/lib/checklist-path';
import { readAppFeatures } from '@/lib/site-features';
import { memberSignInOn } from '@/lib/web-features';

/**
 * HZ-02 on the web: the professional's profile checklist and "Preview as client". A new route
 * behind `mvx_pro_completeness` and web sign-in (404 while either is off). The owner's own draft,
 * so never indexed; the API is the guard on every read.
 */
export const metadata: Metadata = {
  title: { absolute: 'Your profile checklist | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const flags = (await readAppFeatures())?.flags;
  const state = flags?.mvx_pro_completeness?.state ?? null;
  if (!memberSignInOn(process.env) || state !== 'on') notFound();
  return (
    <ProChecklist
      importOn={flags?.mvx_portfolio_import?.state === 'on'}
      startAt={checklistItemFrom((await searchParams).item)}
    />
  );
}
