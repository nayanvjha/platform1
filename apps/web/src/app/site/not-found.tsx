import { headers } from 'next/headers';
import Link from 'next/link';
import { PublicShell } from '@/components/public/PublicShell';
import { NotAvailable } from '@/components/states/NotAvailable';
import { isMemberShellPath } from '@/lib/member-shell';

export default async function SiteNotFound() {
  const page = (
    <NotAvailable
      title="This page is not available"
      code="NOT_FOUND"
      action={<Link href="/">Go to Tatva</Link>}
    >
      The link may be old, or the page may have been removed or no longer be public.
    </NotAvailable>
  );
  // The site's layout leaves its frame out for the member pages, whose own layout draws one. A
  // missing page there has neither, so it brings the public frame with it.
  const path = (await headers()).get('x-tatva-path') ?? '/';
  return isMemberShellPath(path) ? <PublicShell>{page}</PublicShell> : page;
}
