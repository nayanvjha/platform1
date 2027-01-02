import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { RoomPage } from '@/components/room/RoomPage';
import { WalkSwitch } from '@/components/room/walk-switch';
import { signedIn } from '@/lib/signed-in';
import { readAppFeatures, siteFeatures } from '@/lib/site-features';
import { z } from 'zod';

/** One bedroom as a picture, a plan and a price, changed in the person's own words. */
export const metadata: Metadata = {
  title: { absolute: 'Your room | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ room?: string | string[] }>;
}) {
  const flags = (await readAppFeatures())?.flags;
  if (flags?.lab_room_page?.state !== 'on') notFound();
  const features = await siteFeatures();
  const room = z.uuid().safeParse((await searchParams).room);
  return (
    <WalkSwitch on={flags.lab_room_walk?.state === 'on'}>
      <RoomPage
        account={features.keptRooms === true}
        signedIn={await signedIn(features)}
        room={room.data}
        send={features.sendRoom === true}
        quotation={features.quoteCheck === true}
        looks={flags.lab_room_looks?.state === 'on'}
        designs={flags.lab_room_designs?.state === 'on'}
        furnish={flags.lab_room_furnish?.state === 'on'}
        picture={flags.lab_room_picture?.state === 'on'}
        ideas={flags.lab_room_ideas?.state === 'on'}
      />
    </WalkSwitch>
  );
}
