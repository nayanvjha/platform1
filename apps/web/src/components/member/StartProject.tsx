'use client';

import { buttonClass } from '@tatva/ui-web';
import { Sheet } from '@tatva/ui-web/kit/Sheet';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useOnline } from '@/components/ui/useOnline';
import { NewProject, PROJECT_CHIP } from './ProjectContextChip';

/**
 * Starts a home project and opens it (UX-02 FR-4, UX-08): a name in a sheet, as the phone asks for
 * it. `fromAddress` also opens the sheet for `?new=1`, where the Create menu's "Start a project" goes,
 * and takes the request out of the address, so it opens again when it is asked for again.
 */
export function StartProject({
  label = PROJECT_CHIP.newProject,
  variant = 'secondary',
  fromAddress = false,
}: {
  label?: string;
  variant?: 'primary' | 'secondary';
  fromAddress?: boolean;
}) {
  const router = useRouter();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const asked = useSearchParams().get('new') === '1' && fromAddress;
  useEffect(() => {
    if (!asked) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a one-time request in the address
    setOpen(true);
    window.history.replaceState(null, '', window.location.pathname);
  }, [asked]);
  return (
    <>
      <button
        type="button"
        className={buttonClass(variant, 'md')}
        disabled={!online}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        data-testid="start-project"
      >
        {label}
      </button>
      {online ? null : <span role="status">Needs a connection.</span>}
      {open ? (
        <Sheet open title={PROJECT_CHIP.newProject} onClose={() => setOpen(false)}>
          <NewProject onMade={(p) => router.push(`/projects/${encodeURIComponent(p.id)}`)} />
        </Sheet>
      ) : null}
    </>
  );
}
