import type { CollectionSummary } from '@tatva/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { CollectionList } from '@/components/collections/CollectionList';
import { CollectionsGate } from '@/components/collections/CollectionsGate';
import { COLLECTIONS } from '@/components/collections/copy';
import { ErrorState, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { track } from '@/lib/analytics';
import { namedCollection } from '@/lib/collections';

/** G-08 COL-04: an editorial or seasonal collection; deep link `tatva://collections/c/{slug}`. */
export default function NamedCollectionRoute() {
  const { slug = '', find } = useLocalSearchParams<{ slug: string; find?: string }>();
  const [c, setC] = useState<CollectionSummary | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'gone' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    namedCollection(slug).then(
      (hit) => {
        if (!hit) return setState('gone');
        setC(hit);
        setState('ready');
        track('collection_viewed', { kind: 'collection' }, 'COL-04');
      },
      () => setState('error'),
    );
  }, [slug, attempt]);
  return (
    <CollectionsGate title={c?.title ?? COLLECTIONS.title}>
      {state === 'loading' ? <Skeleton preset="card" /> : null}
      {state === 'gone' ? <Text>{COLLECTIONS.noLonger}</Text> : null}
      {state === 'error' ? (
        <ErrorState
          title="Something went wrong"
          message="We couldn't load this."
          onRetry={() => {
            setState('loading');
            setAttempt((n) => n + 1);
          }}
        />
      ) : null}
      {state === 'ready' && c ? (
        <CollectionList
          collection={c}
          title={c.title}
          initial={{}}
          find={find === '1'}
          returnTo={`/collections/c/${slug}`}
        />
      ) : null}
    </CollectionsGate>
  );
}
