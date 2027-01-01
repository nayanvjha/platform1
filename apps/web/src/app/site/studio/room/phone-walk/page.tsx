import { tokens } from '@tatva/tokens';
import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { PhoneWalk } from '@/components/room/PhoneWalk';
import { readAppFeatures } from '@/lib/site-features';

/**
 * The page the phone app shows in a WebView to walk through a planned room. It draws only what the
 * app hands it (`PhoneWalkToPage`); its address carries nothing. 404 while `lab_room_walk` is off,
 * and never indexed (under `/studio/room`).
 */
export const metadata: Metadata = {
  title: { absolute: 'Your room | Tatva' },
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Two fingers would otherwise zoom the buttons and not the room.
  maximumScale: 1,
  userScalable: false,
  themeColor: tokens.semantic.bg.page,
  viewportFit: 'cover',
};
export const dynamic = 'force-dynamic';

export default async function Page() {
  if ((await readAppFeatures())?.flags.lab_room_walk?.state !== 'on') notFound();
  return <PhoneWalk />;
}
