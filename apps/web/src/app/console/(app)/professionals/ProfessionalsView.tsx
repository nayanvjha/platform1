'use client';

import {
  AdminProfessionalList,
  AdminProfessionalSummary,
  type AdminProfessionalListItem,
  type AdminProfessionalStage,
  type ProfileMinimumCode,
} from '@tatva/contracts';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { FilterTabs } from '@/components/admin/FilterTabs';
import styles from '@/components/admin/operations.module.css';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Field, SelectField } from '@/components/ui/Field';
import { StatusPill } from '@/components/ui/Status';
import { useOnline } from '@/components/ui/useOnline';
import { Tag } from '@/components/verification/Parts';
import { adminRead, adminSend, isSignedOut } from '@/lib/admin-client';
import { hrefWith, longDate } from '@/lib/admin-list';
import {
  MINIMUM_CODES,
  MINIMUM_WORD,
  REGISTER_COPY,
  STAGE_PILL,
  STAGE_WORD,
  STAGES,
} from '@/lib/professionals-register';

export interface RegisterFilters {
  stage?: AdminProfessionalStage;
  category?: string;
  area?: string;
  /** HZ-02: an item of the published minimum the profile misses. */
  missing?: ProfileMinimumCode;
}
type Named = { id: string; name: string };

/** New registrations and decisions by colleagues show without a reload. */
export const REGISTER_REFRESH_MS = 15_000;

export function StagePill({ stage }: { stage: AdminProfessionalStage }) {
  return <StatusPill {...STAGE_PILL[stage]} label={STAGE_WORD[stage]} />;
}

const areasText = (r: AdminProfessionalListItem) =>
  r.areas.length === 0
    ? 'None yet'
    : r.areas.join(', ') +
      (r.area_count > r.areas.length ? ` and ${r.area_count - r.areas.length} more` : '');

export const REGISTER_COLUMNS: Column<AdminProfessionalListItem>[] = [
  { key: 'name', label: 'Name', wrap: true, render: (r) => r.display_name },
  {
    key: 'business',
    label: 'Business',
    wrap: true,
    render: (r) => (
      <>
        {r.business_name ?? 'None'} {r.is_sample ? <Tag>Sample</Tag> : null}
      </>
    ),
  },
  { key: 'trade', label: 'Trade', render: (r) => r.primary_category.name },
  { key: 'areas', label: 'Areas', wrap: true, wide: true, render: areasText },
  { key: 'stage', label: 'Stage', render: (r) => <StagePill stage={r.stage} /> },
  { key: 'live', label: 'In marketplace', render: (r) => (r.live ? 'Yes' : 'No') },
  {
    key: 'joined',
    label: 'Registered',
    align: 'end',
    wide: true,
    render: (r) => longDate(r.registered_at),
  },
];

/**
 * The register: a tab per stage with its count, a name search, trade and area filters, and the list
 * newest first. It reads again every 15 seconds while the page is in view, without clearing what is
 * on screen.
 */
export function ProfessionalsView({
  filters,
  trades,
  areas,
}: {
  filters: RegisterFilters;
  trades: Named[];
  areas: Named[];
}) {
  const router = useRouter();
  const online = useOnline();
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [summary, setSummary] = useState<AdminProfessionalSummary | null>(null);
  const [list, setList] = useState<{ key: string; rows: AdminProfessionalListItem[] } | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const seq = useRef(0);
  /** Pages added with "Show more": the quiet refresh leaves a longer list alone. */
  const extended = useRef(false);

  const { stage, category, area, missing } = filters;
  const key = JSON.stringify([stage, category, area, missing, name]);
  const page = useCallback(
    (cursor?: string) =>
      adminSend(
        'POST',
        '/professionals/search',
        {
          ...(name ? { name } : {}),
          ...(stage ? { stage } : {}),
          ...(category ? { category_id: category } : {}),
          ...(area ? { locality_id: area } : {}),
          ...(missing ? { missing } : {}),
          ...(cursor ? { cursor } : {}),
        },
        AdminProfessionalList,
      ),
    [name, stage, category, area, missing],
  );

  const load = useCallback(async () => {
    const my = ++seq.current;
    extended.current = false;
    try {
      const [counts, first] = await Promise.all([
        adminRead('/professionals/summary', AdminProfessionalSummary),
        page(),
      ]);
      if (my !== seq.current) return;
      setSummary(counts);
      setList({ key, rows: first.data });
      setNext(first.next_cursor);
      setFailed(false);
      setMoreFailed(false);
    } catch (err) {
      if (my === seq.current && !isSignedOut(err)) setFailed(true);
    }
  }, [page, key]);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && !extended.current) void load();
    }, REGISTER_REFRESH_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [load]);

  async function more() {
    if (!next) return;
    // Takes over from a quiet refresh still on its way: this cursor belongs to the rows on screen.
    const my = ++seq.current;
    extended.current = true;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const res = await page(next);
      if (my !== seq.current) return;
      setList((l) => (l ? { ...l, rows: [...l.rows, ...res.data] } : l));
      setNext(res.next_cursor);
    } catch (err) {
      if (!isSignedOut(err)) setMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  function search(e: FormEvent) {
    e.preventDefault();
    const q = text.trim();
    if (q.length === 1) {
      setNameError('Type at least 2 letters.');
      return;
    }
    setNameError(null);
    setName(q);
  }

  const href = (patch: Partial<RegisterFilters>) =>
    hrefWith('/professionals', { ...filters, ...patch });
  const current = list?.key === key ? list.rows : null;
  const narrowed = Boolean(name || category || area || missing);
  const clear = () => {
    setText('');
    setName('');
    router.push(hrefWith('/professionals', { stage }));
  };
  const tryAgain = (
    <Button variant="secondary" size="sm" onClick={() => void load()}>
      Try again
    </Button>
  );

  return (
    <div className={styles.stack}>
      <p className={styles.small}>{REGISTER_COPY.intro}</p>
      <div className={styles.search}>
        <form className={styles.searchField} role="search" onSubmit={search} noValidate>
          <Field
            label="Name or business"
            value={text}
            autoComplete="off"
            maxLength={80}
            disabled={!online}
            error={nameError}
            onChange={(e) => {
              setText(e.target.value);
              setNameError(null);
              if (e.target.value === '') setName('');
            }}
          />
          <span className={styles.searchButton}>
            <Button type="submit" size="sm" disabled={!online}>
              Search
            </Button>
          </span>
        </form>
      </div>
      <div className={styles.filters}>
        <SelectField
          label="Trade"
          value={category ?? ''}
          disabled={!online}
          onChange={(e) => router.push(href({ category: e.target.value || undefined }))}
        >
          <option value="">All</option>
          {trades.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Area"
          value={area ?? ''}
          disabled={!online}
          onChange={(e) => router.push(href({ area: e.target.value || undefined }))}
        >
          <option value="">All</option>
          {areas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Missing from the profile"
          value={missing ?? ''}
          disabled={!online}
          onChange={(e) => {
            const code = MINIMUM_CODES.find((c) => c === e.target.value);
            router.push(href({ missing: code }));
          }}
        >
          <option value="">Any</option>
          {MINIMUM_CODES.map((c) => (
            <option key={c} value={c}>
              {MINIMUM_WORD[c].charAt(0).toUpperCase() + MINIMUM_WORD[c].slice(1)}
            </option>
          ))}
        </SelectField>
        {narrowed ? (
          <Button variant="tertiary" size="sm" onClick={clear}>
            Clear filters
          </Button>
        ) : null}
      </div>
      <FilterTabs
        label="Stage"
        wrap
        current={stage ?? 'all'}
        tabs={[
          {
            href: href({ stage: undefined }),
            label: 'All',
            value: 'all',
            count: summary?.registered,
          },
          ...STAGES.map((s) => ({
            href: href({ stage: s }),
            label: STAGE_WORD[s],
            value: s,
            count: summary?.[s],
          })),
        ]}
      />
      <DataTable
        caption="Professionals, newest first"
        columns={REGISTER_COLUMNS}
        rows={current ?? []}
        rowKey={(r) => r.id}
        rowHref={(r) => (online ? `/professionals/${r.id}` : null)}
        state={current ? 'ready' : failed ? 'error' : 'loading'}
        empty={
          narrowed
            ? {
                kind: 'filtered',
                title: REGISTER_COPY.noMatch,
                action: (
                  <Button size="sm" onClick={clear}>
                    Clear filters
                  </Button>
                ),
              }
            : { kind: 'filtered', title: REGISTER_COPY.none }
        }
        error={{
          kind: 'error',
          title: REGISTER_COPY.loadFailed,
          line: REGISTER_COPY.loadFailedLine,
          action: tryAgain,
        }}
      />
      {current && failed ? (
        <p className={styles.small} role="status">
          {REGISTER_COPY.loadFailed} This is the last list that loaded. {tryAgain}
        </p>
      ) : null}
      {current && next ? (
        <div className={styles.inline}>
          <Button variant="secondary" size="sm" loading={loadingMore} onClick={() => void more()}>
            Show more
          </Button>
          {moreFailed ? <span role="alert">We couldn&apos;t load more. Try again.</span> : null}
        </div>
      ) : null}
    </div>
  );
}
