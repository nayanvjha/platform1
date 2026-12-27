import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { safeReturnPath } from '@/components/sharing/return-path';
import { WelcomeFlow } from '@/components/welcome/WelcomeFlow';
import { WELCOME_COPY } from '@/content/site/welcome';
import { PRO_REGISTER_PATH } from '@/lib/pro-registration';
import { requireEditorial } from '@/lib/site-editorial';
import { readAppFeatures } from '@/lib/site-features';
import { proRegistrationWebOn } from '@/lib/web-features';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { absolute: `${WELCOME_COPY.metaTitle} | Tatva` },
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

/**
 * G-04 task 7: web onboarding. Needs the editorial site and web sign-in. Ends on the member Home
 * (G-03 shell) when that is on, otherwise on the editorial home; `?next=` (the page that asked for
 * the sign-in, UX-06 FR-8) comes before both.
 */
export default async function WelcomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const f = await requireEditorial();
  if (!f.signIn) notFound();
  const flags = (await readAppFeatures())?.flags;
  const interests =
    flags?.mvx_onboarding_intent?.state === 'on' && flags.mvx_taste_onboarding?.state === 'on';
  const next = safeReturnPath((await searchParams).next);
  // Never back to this page: it would send a finished member round and round.
  const back = next === '/' || /^\/welcome(?=[/?#]|$)/.test(next) ? null : next;
  return (
    <WelcomeFlow
      doneHref={back ?? (f.memberShell ? '/home' : '/')}
      interests={interests}
      registerHref={
        proRegistrationWebOn(flags?.mvx_pro_registration_web?.state, process.env)
          ? PRO_REGISTER_PATH
          : null
      }
    />
  );
}
