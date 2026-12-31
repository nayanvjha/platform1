import { LOOK_REQUEST_COPY, LookQuery, LookResults, MEMBER_SESSION_COOKIE } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LookConsult, LookView } from '@/components/directory/LookView';
import { MemberLook } from '@/components/directory/MemberLook';
import { signInHref } from '@/components/sharing/return-path';
import { lookOf } from '@/lib/enquiry-look';
import { publicPost } from '@/lib/public-api';
import { readAppFeatures, siteFeatures } from '@/lib/site-features';
import styles from '../professionals.module.css';

export const metadata: Metadata = {
  title: { absolute: 'Professionals for this look | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

const one = (v: string | string[] | undefined) => (typeof v === 'string' ? v : undefined);

/** INT-03: professionals for a photo, a board, a Tatva AI concept or a style (404 while `mvx_look_search` is off). */
export default async function LookPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const [app, features] = await Promise.all([readAppFeatures(), siteFeatures()]);
  if (app?.flags.mvx_look_search?.state !== 'on') notFound();
  // Ids and a city slug only; anything else is refused by the contract.
  const style = one(params.style);
  const parsed = LookQuery.safeParse({
    ...(params.board ? { board_id: one(params.board) } : {}),
    ...(params.image ? { portfolio_image_id: one(params.image) } : {}),
    ...(params.concept ? { concept_id: one(params.concept) } : {}),
    ...(style ? { style_ids: [style] } : {}),
    ...(params.city ? { city: one(params.city) } : {}),
    ...(params.offset ? { offset: Number(one(params.offset)) } : {}),
  });
  if (!parsed.success) notFound();
  const query = parsed.data;
  const member = features.memberShell && !!(await cookies()).get(MEMBER_SESSION_COOKIE);
  // A board and a concept are read as the member; without a session there is nothing to show.
  const source = query.board_id ? 'board' : query.portfolio_image_id ? 'idea' : 'concept';
  const res = member ? null : await publicPost('/professionals/for-look', query, LookResults);
  if (res?.kind === 'gone') notFound();
  if (res?.kind === 'failed') throw new Error(`for-look ${res.status}`);
  const href = (city: string | null, offset?: number) => {
    const q = new URLSearchParams();
    for (const k of ['board', 'image', 'concept', 'style', 'design'] as const) {
      const v = one(params[k]);
      if (v) q.set(k, v);
    }
    if (city) q.set('city', city);
    if (offset) q.set('offset', String(offset));
    return `/professionals/look?${q.toString()}`;
  };
  return (
    <section className={styles.page} aria-labelledby="look-title">
      <h1 id="look-title" className="t-title-1">
        Professionals for this look
      </h1>
      {/* PT-07 FR-6: a library picture carries no style, so nothing here claims a style match. */}
      {one(params.design) ? (
        <p>This picture has no style recorded, so these are matched by trade and city.</p>
      ) : null}
      {member ? (
        <MemberLook
          query={query}
          source={source}
          shortlistOn={app.flags.mvx_shortlist?.state === 'on'}
          consultationOn={features.consultation === true}
        />
      ) : res?.kind === 'ok' ? (
        <LookView
          data={res.data}
          results={res.data.results}
          need={
            // Only where a sign-in leads back to the member's own page, which holds the form.
            features.memberShell ? (
              <Link
                className={buttonClass('secondary', 'md')}
                href={signInHref(href(query.city ?? null))}
              >
                {LOOK_REQUEST_COPY.open}
              </Link>
            ) : undefined
          }
          action={
            features.consultation
              ? (p) => (
                  <LookConsult
                    slug={p.slug}
                    name={p.display_name}
                    look={lookOf(source, res.data)}
                  />
                )
              : undefined
          }
          cityPicker={
            <nav aria-label="City">
              {[{ slug: null, name: 'Any city' }, ...res.data.cities].map((c) => (
                <Link
                  key={c.name}
                  className={styles.more}
                  href={href(c.slug)}
                  aria-current={(query.city ?? null) === c.slug ? 'true' : undefined}
                >
                  {c.name}
                </Link>
              ))}
            </nav>
          }
          more={
            res.data.next_offset !== null ? (
              <Link className={styles.more} href={href(query.city ?? null, res.data.next_offset)}>
                Next professionals
              </Link>
            ) : null
          }
        />
      ) : null}
    </section>
  );
}
