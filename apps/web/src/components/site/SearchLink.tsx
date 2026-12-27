'use client';

import { Icon } from '@tatva/icons/web';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { scopeOfPath, searchHref } from '@/lib/search-scope';

/** PT-06 FR-1: the header's search, which starts on the scope of the page it was opened from. */
export function SearchLink({ className }: { className?: string }) {
  return (
    <Link
      href={searchHref(scopeOfPath(usePathname()))}
      className={className}
      aria-label="Search"
      prefetch={false}
    >
      <Icon name="search" size={20} />
    </Link>
  );
}
