'use client';

import { StudioSuggestList, StudioSuggestQuery } from '@tatva/contracts';
import { Combobox, type ComboboxOption } from '@tatva/ui-web';
import { SEARCH_COPY as C } from '@/content/site/search';

/**
 * SMC-07: Tatva's own word lists for what is typed (`GET /studio/search/suggest`, the route the
 * phone uses). Only letters, spaces and hyphens are ever sent, so a phone number never is; any
 * refusal or failure reads as no suggestions, because the box works without them.
 */
export async function suggestFor(
  text: string,
  signal: AbortSignal,
): Promise<readonly ComboboxOption[]> {
  const q = StudioSuggestQuery.safeParse({ q: text });
  if (!q.success) return [];
  const res = await fetch(`/api/v1/studio/search/suggest?q=${encodeURIComponent(q.data.q)}`, {
    headers: { accept: 'application/json' },
    credentials: 'same-origin',
    signal,
  });
  if (!res.ok) return [];
  const list = StudioSuggestList.safeParse(await res.json());
  return list.success
    ? list.data.data.map((s) => ({ id: `${s.kind}:${s.slug}`, label: s.label }))
    : [];
}

/** The search page's box with suggestions; its form and field name stay the page's own. */
export function SiteSearchBox({
  id,
  defaultValue,
  maxLength,
  className,
}: {
  id: string;
  defaultValue: string;
  maxLength: number;
  className?: string;
}) {
  return (
    <Combobox
      id={id}
      name="q"
      defaultValue={defaultValue}
      maxLength={maxLength}
      placeholder={C.placeholderSuggest}
      className={className}
      listLabel={C.suggest.title}
      countLabel={C.suggest.count}
      load={suggestFor}
    />
  );
}
