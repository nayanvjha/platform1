import { StyleSlug } from '@tatva/contracts';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DesignerPage } from '@/components/ai-workspace/DesignerPages';
import { memberSignInOn } from '@/lib/web-features';
import { z } from 'zod';

/**
 * AI-01 "Redesign my room" on the web: five steps (`?sample=<file>` starts from a sample room,
 * `?resume=1` reopens the last one, `?brief=1` brings the sentence typed on Home). Signed out it works with a sample room. Never indexed.
 */
export const metadata: Metadata = {
  title: { absolute: 'Redesign my room | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!memberSignInOn(process.env)) notFound();
  const q = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  return (
    <DesignerPage
      sample={one(q.sample)}
      resume={one(q.resume) === '1'}
      ideaId={z.uuid().safeParse(one(q.idea)).data ?? null}
      libraryId={z.uuid().safeParse(one(q.library)).data ?? null}
      moodboardId={z.uuid().safeParse(one(q.moodboard)).data ?? null}
      brief={one(q.brief) === '1'}
      homeProject={z.uuid().safeParse(one(q.project)).data ?? null}
      look={StyleSlug.safeParse(one(q.look)).data ?? null}
    />
  );
}
