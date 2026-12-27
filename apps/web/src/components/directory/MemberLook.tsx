'use client';

import {
  CLIENT_FEATURE,
  HEADER,
  type EnquiryLookInput,
  LookResults,
  type LookQuery,
} from '@tatva/contracts';
import { useCallback, useEffect, useState } from 'react';
import { lookOf } from '@/lib/enquiry-look';
import { memberFetch } from '@/lib/member-api';
import styles from '@/app/site/professionals/professionals.module.css';
import { AddToShortlist } from './AddToShortlist';
import { LookRequest } from './LookRequest';
import { LookConsult, LookView } from './LookView';

/** The signed-in read: their board, their blocks, their shortlist. */
export function MemberLook({
  query,
  source,
  shortlistOn,
  consultationOn,
}: {
  query: LookQuery;
  source: EnquiryLookInput['source'];
  shortlistOn: boolean;
  consultationOn: boolean;
}) {
  const [city, setCity] = useState(query.city ?? null);
  const [data, setData] = useState<LookResults | null>(null);
  const [results, setResults] = useState<LookResults['results']>([]);
  const [failed, setFailed] = useState(false);
  const key = JSON.stringify({ ...query, city: city ?? undefined });

  const read = useCallback(
    async (offset: number) => {
      const r = await memberFetch('/professionals/for-look', LookResults, {
        method: 'POST',
        headers: { [HEADER.clientFeatures]: CLIENT_FEATURE.lookNearby },
        body: { ...(JSON.parse(key) as LookQuery), ...(offset ? { offset } : {}) },
      });
      setFailed(!r.ok);
      if (!r.ok) return;
      setData(r.data);
      setResults((l) => (offset ? [...l, ...r.data.results] : r.data.results));
    },
    [key],
  );
  useEffect(() => {
    // Another city or style: the old answer goes before the new one is read.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setData(null);
    void read(0);
  }, [read]);

  if (failed && !data)
    return (
      <p role="alert">
        We could not find professionals for this look.{' '}
        <button type="button" className={styles.more} onClick={() => void read(0)}>
          Try again
        </button>
      </p>
    );
  if (!data) return <p role="status">Loading professionals...</p>;
  return (
    <LookView
      data={data}
      results={results}
      // Another look or city is another request.
      need={<LookRequest key={JSON.stringify(data.applied)} applied={data.applied} />}
      cityPicker={
        <div role="group" aria-label="City">
          {[{ slug: null, name: 'Any city' }, ...data.cities].map((c) => (
            <button
              key={c.name}
              type="button"
              className={styles.more}
              aria-pressed={city === c.slug}
              onClick={() => setCity(c.slug)}
            >
              {c.name}
            </button>
          ))}
        </div>
      }
      more={
        data.next_offset !== null ? (
          <button
            type="button"
            className={styles.more}
            onClick={() => void read(data.next_offset!)}
          >
            Show more professionals
          </button>
        ) : null
      }
      action={
        shortlistOn || consultationOn
          ? (p) => (
              <>
                {consultationOn ? (
                  <LookConsult
                    slug={p.slug}
                    name={p.display_name}
                    look={lookOf(source, data)}
                    concept={query.concept_id}
                  />
                ) : null}
                {shortlistOn ? (
                  <AddToShortlist professionalId={p.id} name={p.display_name} />
                ) : null}
              </>
            )
          : undefined
      }
    />
  );
}
