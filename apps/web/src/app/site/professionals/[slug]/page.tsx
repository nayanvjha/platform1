import { MEMBER_SESSION_COOKIE } from '@tatva/contracts';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound, permanentRedirect } from 'next/navigation';
import { preload } from 'react-dom';
import { AddToShortlist } from '@/components/directory/AddToShortlist';
import { firstName, monogram, PROFILE } from '@/components/public/copy';
import { ActionBar, ActionCard } from '@/components/public/OpenInApp';
import { ProfessionalExtras } from '@/components/public/ProfessionalExtras';
import { TrustBadges } from '@/components/public/TrustBadges';
import { ProfileHeader } from '@/components/public/ProfileHeader';
import {
  BandsSection,
  ClaimsSection,
  HeaderFacts,
  ReportAndHelp,
  ReviewsSection,
} from '@/components/public/ProfilePageV2';
import { VerificationSection } from '@/components/public/VerificationSection';
import { WorkGrid } from '@/components/public/WorkGrid';
import { buttonClass } from '@/components/ui/button-class';
import { publicOrigin, storeLinks } from '@/lib/public-api';
import {
  cspNonce,
  isDesktop,
  loadClaims,
  loadBadges,
  loadExtras,
  loadProfile,
  loadProfilePage,
  loadReviews,
} from '@/lib/public-pages';
import { signedIn } from '@/lib/signed-in';
import { readAppFeatures, siteFeatures } from '@/lib/site-features';
import {
  NOT_AVAILABLE_TITLE,
  profileDescription,
  profileGraph,
  profilePath,
  profileTitle,
  projectPath,
  serializeJsonLd,
  shareImage,
} from '@/lib/seo';
import styles from '../profile.module.css';

type Params = { params: Promise<{ slug: string }> };

/** SEO-003 to SEO-005; a page that is not available carries only the generic title (SEO-004 rule 4). */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const read = await loadProfile(slug);
  if (read.kind !== 'ok')
    return {
      title: { absolute: NOT_AVAILABLE_TITLE },
      robots: { index: false, follow: false },
      openGraph: { siteName: 'Tatva' },
    };
  const p = read.data;
  const origin = publicOrigin();
  const url = `${origin}${profilePath(p.slug)}`;
  const title = profileTitle(p);
  const description = profileDescription(p);
  const image = shareImage(origin, p.cover);
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    openGraph: {
      siteName: 'Tatva',
      type: 'website',
      locale: 'en_IN',
      title,
      description,
      url,
      images: [image],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [{ url: image.url, alt: image.alt }],
    },
  };
}

/**
 * WEB-PROFILE (P8.4-02; SEO-001, SEO-010): server-rendered from `GET /professionals/{slug}`,
 * readable without script. A previous slug redirects permanently to the current one; every cause
 * of "not available" renders the same 404 (SEO-009). The cover is preloaded as the largest image.
 */
export default async function ProfilePage({ params }: Params) {
  const { slug } = await params;
  const read = await loadProfile(slug);
  if (read.kind === 'moved') permanentRedirect(profilePath(read.slug));
  if (read.kind === 'gone') notFound();
  if (read.kind === 'failed') throw new Error('profile_unavailable');
  const p = read.data;
  // HZ-07: the page v2 reads run side by side; any one failing hides only its own section.
  const [extras, page, reviews, claims, badges] = await Promise.all([
    loadExtras(p.slug),
    loadProfilePage(p.slug),
    loadReviews(p.slug),
    loadClaims(p.slug),
    loadBadges(p.slug),
  ]);
  // The page v2 is on exactly when its facts route answers (404 while `mvx_profile_v2` is off).
  const v2 = page !== null;
  const origin = publicOrigin();
  const nonce = await cspNonce();
  const desktop = await isDesktop();
  // HZ-09: only while `mvx_consultation` is on; else the page is exactly as before.
  const [features, app, jar] = await Promise.all([siteFeatures(), readAppFeatures(), cookies()]);
  const consultation = features.consultation === true;
  // PT-10: members report the person or a review here, as on the phone.
  const member = await signedIn(features);
  // HZ-08: signed-in members only, while `mvx_shortlist` is on.
  const shortlist =
    features.memberShell &&
    app?.flags.mvx_shortlist?.state === 'on' &&
    !!jar.get(MEMBER_SESSION_COOKIE);
  const stores = storeLinks();
  const first = firstName(p.display_name);
  const open = `tatva://professionals/${p.slug}`;
  const share = `${origin}${profilePath(p.slug)}`;
  // The cover is the largest image: its fresh signed link saves the redirect hop on a page that is
  // never stored (D-P8-118); shares and structured data keep the stable route.
  if (p.cover) preload(p.cover.url, { as: 'image', fetchPriority: 'high' });

  // HZ-07 FR-6 asks for a rating in the structured data from 3 reviews; D-P8-43 forbids
  // `aggregateRating`, so none is emitted until the founder settles it (EVIDENCE/HZ-07/WALK.md).
  const about = p.bio ? (
    <section className={styles.section} aria-labelledby="about-title">
      <h2 id="about-title" className="t-title-2">
        About
      </h2>
      <p className={`${styles.prose} t-body-lg`}>{p.bio}</p>
    </section>
  ) : null;
  const services =
    p.services.length > 0 ? (
      <section className={styles.section} aria-labelledby="services-title">
        <h2 id="services-title" className="t-title-2">
          Services
        </h2>
        <ul className={styles.tags}>
          {p.services.map((s) => (
            <li key={s.id} className={styles.tag}>
              {s.name}
            </li>
          ))}
        </ul>
      </section>
    ) : null;

  return (
    <article className={styles.page}>
      {/* HZ-07 section 6: past the shell's "Skip to content", the actions are the next stop. The app
          card is drawn from 768 px; a phone has the fixed bar instead (profile.module.css). */}
      <a className={`skip-link ${styles.skipWide}`} href="#profile-actions">
        {PROFILE.skipActions}
      </a>
      {desktop ? null : (
        <a className={`skip-link ${styles.skipNarrow}`} href="#open-in-app">
          {PROFILE.skipActions}
        </a>
      )}
      <script
        type="application/ld+json"
        nonce={nonce}
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(profileGraph(origin, p)) }}
      />
      <div className={`${styles.cover} ${p.cover ? '' : styles.monogram}`}>
        {p.cover ? (
          // eslint-disable-next-line @next/next/no-img-element -- stable re-signing route, sizes from the payload
          <img
            src={p.cover.url}
            alt={p.cover.alt}
            width={p.cover.width ?? undefined}
            height={p.cover.height ?? undefined}
            fetchPriority="high"
          />
        ) : (
          <span aria-hidden="true">{monogram(p.primary_category.name)}</span>
        )}
      </div>
      <div className={styles.layout}>
        <div className={styles.side}>
          {/* One verified mark: HZ-11's badge takes it over when it is shown. */}
          <ProfileHeader profile={p} mark={!badges.some((b) => b.code === 'verified')} />
          <TrustBadges badges={badges} />
          {v2 ? (
            <HeaderFacts
              summary={reviews?.summary ?? null}
              page={page}
              firstReplyMedianS={p.first_reply_median_s}
            />
          ) : null}
          <div
            id="profile-actions"
            role="group"
            aria-label={PROFILE.actions}
            tabIndex={-1}
            className={`${styles.sideCard} ${consultation || shortlist ? styles.sideWeb : ''}`}
          >
            {consultation ? (
              <a
                className={buttonClass('primary', 'md', true)}
                href={`${profilePath(p.slug)}/enquire`}
              >
                Request a consultation
              </a>
            ) : null}
            {shortlist ? <AddToShortlist professionalId={p.id} name={p.display_name} /> : null}
            <div className={styles.sideApp}>
              <ActionCard
                href={open}
                firstName={first}
                shareUrl={share}
                stores={stores}
                desktop={desktop}
              />
            </div>
          </div>
        </div>
        <div className={styles.main}>
          {v2 && !p.is_sample ? <VerificationSection verification={p.verification} /> : null}
          {v2 ? <ClaimsSection claims={claims} /> : null}
          {about}
          {services}
          {v2 ? <BandsSection page={page} /> : null}
          <ProfessionalExtras extras={extras} profile={p} />
          <WorkGrid
            projects={p.projects}
            hrefFor={(id) => projectPath(p.slug, id)}
            limit={v2 ? 6 : undefined}
          />
          {/* HZ-05: reviews show whenever their own switch is on (the route answers). */}
          <ReviewsSection reviews={reviews} canReport={member} />
          {v2 || p.is_sample ? null : <VerificationSection verification={p.verification} />}
          <ActionCard
            href={open}
            firstName={first}
            shareUrl={share}
            stores={stores}
            desktop={desktop}
            outlined
            heading
          />
          {v2 || member ? (
            <ReportAndHelp
              appHref={open}
              person={member ? { id: p.id, name: p.display_name } : null}
            />
          ) : null}
        </div>
      </div>
      {desktop ? null : <ActionBar href={open} firstName={first} />}
    </article>
  );
}
