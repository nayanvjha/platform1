'use client';

import { AdminFileLink } from '@tatva/contracts';
import { useEffect, useState, type ReactNode } from 'react';
import { adminRead } from '@/lib/admin-client';

/**
 * One private image, opened through `GET /admin/files/{id}` under the access reason already given
 * (D-P7-29). Nothing shows until the signed link arrives; `failed` takes its place when it does not.
 */
export function StaffFileImage({
  fileId,
  reason,
  className,
  alt,
  failed,
}: {
  fileId: string;
  reason: string | null;
  className?: string;
  alt: string;
  failed?: ReactNode;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    if (!reason) return;
    let live = true;
    adminRead(`/files/${fileId}`, AdminFileLink, { accessReason: reason })
      .then((l) => {
        if (live) setSrc(l.url);
      })
      .catch(() => {
        if (live) setBroken(true);
      });
    return () => {
      live = false;
    };
  }, [fileId, reason]);
  if (broken && failed) return failed;
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element -- a short-lived private link, never optimised or cached
    <img className={className} src={src} alt={alt} onError={() => setBroken(true)} />
  ) : (
    <span className={className} aria-hidden="true" />
  );
}
