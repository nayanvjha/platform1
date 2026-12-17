import { PHONE_3D_PATH } from '@tatva/contracts';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { PublicShell } from '@/components/public/PublicShell';
import { isMemberShellPath } from '@/lib/member-shell';

/**
 * The public host frame. G-03: the member shell's routes (`(member)/layout.tsx`) draw their own
 * frame, so the public header and footer are left out for them. AHS-P08.2: so is the phone 3D
 * viewer's page, which fills the phone app's WebView.
 */
export default async function SiteLayout({ children }: { children: ReactNode }) {
  const path = (await headers()).get('x-tatva-path') ?? '/';
  if (isMemberShellPath(path) || path.split('?')[0] === PHONE_3D_PATH) return children;
  return <PublicShell>{children}</PublicShell>;
}
