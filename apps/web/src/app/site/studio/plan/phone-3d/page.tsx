import { tokens } from '@tatva/tokens';
import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { Phone3DPage } from '@/components/plan-studio/phone3d/Phone3DPage';
import { readAppFeatures } from '@/lib/site-features';
import { phone3dOn } from '@/lib/web-features';

/**
 * AHS-P08.2 (D-AHS-08, provisional): the page the phone app shows in a WebView for a plan's 3D tab.
 * It mounts Plan Studio's own 3D view and draws only the plan the app hands it over the message
 * bridge (`@tatva/contracts` `Phone3DToPage`). The address carries nothing: no plan id, no token,
 * no cookie is read. Behind the phone's own switch `phone_3d` (C9): 404 while it is off. Never
 * indexed (under `/studio/plan`).
 */
export const metadata: Metadata = {
  title: { absolute: 'Plan in 3D | Tatva' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // The WebView fills the phone screen; pinch belongs to the 3D view, not the page.
  maximumScale: 1,
  userScalable: false,
  themeColor: tokens.semantic.bg.page,
  viewportFit: 'cover',
};

export const dynamic = 'force-dynamic';

export default async function PhonePlan3DPage() {
  if (!phone3dOn((await readAppFeatures())?.flags.phone_3d?.state ?? null, process.env)) notFound();
  return <Phone3DPage testHook={process.env.APP_ENV === 'test'} />;
}
