import { TaxonomyKind, type TaxonomyNode } from '@tatva/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { CollectionsGate } from '@/components/collections/CollectionsGate';
import { CoverGrid } from '@/components/collections/CoverGrid';
import { ErrorState, Skeleton } from '@/components/States';
import { track } from '@/lib/analytics';
import { FAMILY_TITLES, loadCovers, loadTree } from '@/lib/collections';
import { space } from '@/theme';

/** G-08 COL-02: a family's live nodes; deep link `tatva://collections/{family}`. */
export default function FamilyRoute() {
  const { family = '' } = useLocalSearchParams<{ family: string }>();
  const kind = TaxonomyKind.safeParse(family);
  const [nodes, setNodes] = useState<TaxonomyNode[] | null>(null);
  const [covers, setCovers] = useState<ReadonlyMap<string, string>>(new Map());
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!kind.success) return;
    void loadCovers().then(setCovers);
    loadTree().then(
      (t) => {
        setNodes(t.data.filter((n) => n.kind === kind.data));
        track('collection_viewed', { kind: 'family' }, 'COL-02');
      },
      () => setFailed(true),
    );
  }, [family, attempt]); // eslint-disable-line react-hooks/exhaustive-deps
  const title = kind.success ? FAMILY_TITLES[kind.data] : '';
  return (
    <CollectionsGate title={title}>
      <ScrollView contentContainerStyle={styles.body}>
        {failed ? (
          <ErrorState
            title="Something went wrong"
            message="We couldn't load this."
            onRetry={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          />
        ) : null}
        {!failed && !nodes ? <Skeleton preset="row" /> : null}
        <CoverGrid
          entries={(nodes ?? []).map((n) => ({ path: n.path, title: n.title }))}
          covers={covers}
        />
      </ScrollView>
    </CollectionsGate>
  );
}

const styles = StyleSheet.create({
  body: { padding: space[16], gap: space[12] },
});
