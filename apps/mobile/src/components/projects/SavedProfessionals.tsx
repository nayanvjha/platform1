import type { ShortlistEntry } from '@tatva/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/Display';
import { useToast } from '@/components/Overlays';
import { Text } from '@/components/Text';
import { SHORTLIST_COPY as C, shortlistApi } from '@/lib/shortlist';
import { space } from '@/theme';
import { ratingWords, sampleWord, ShortlistPhoto, useShortlistFaces } from './ShortlistFace';

/**
 * HZ-08 FR-1: professionals saved before there was a project. With a project, each can be moved
 * onto its shortlist. Draws nothing when there are none, unless `showEmpty`.
 */
export function SavedProfessionals({
  projectId,
  showEmpty = false,
  onAdded,
}: {
  projectId?: string;
  showEmpty?: boolean;
  onAdded?: () => void;
}) {
  const toast = useToast();
  const [entries, setEntries] = useState<ShortlistEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    shortlistApi
      .saved()
      .then((l) => {
        setEntries(l.entries);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, []);
  useFocusEffect(load);
  const faces = useShortlistFaces('', entries);

  const unsave = async (e: ShortlistEntry) => {
    try {
      await shortlistApi.unsave(e.professional_id);
      toast(C.savedRemoved, {
        label: C.undo,
        onPress: () => void shortlistApi.save(e.professional_id).then(load),
      });
      load();
    } catch {
      toast('Could not remove. Try again.');
    }
  };
  const move = async (e: ShortlistEntry) => {
    try {
      await shortlistApi.put(projectId!, e.professional_id);
      await shortlistApi.unsave(e.professional_id);
      load();
      onAdded?.();
    } catch {
      toast('Could not add to your shortlist. Try again.');
    }
  };

  if (failed && showEmpty)
    return (
      <View style={styles.root}>
        <Text variant="small">Could not load your saved professionals.</Text>
        <Button label="Try again" variant="tertiary" size="sm" onPress={load} />
      </View>
    );
  if (!entries?.length)
    return showEmpty && entries ? <Text variant="body">{C.savedEmpty}</Text> : null;
  return (
    <View style={styles.root} testID="saved-professionals">
      <Text variant="title3" accessibilityRole="header">
        {C.savedTitle}
      </Text>
      <Text variant="small" tone="secondary">
        {C.savedMoves}
      </Text>
      {entries.map((e) => {
        const name = e.available ? (e.business_name ?? e.display_name ?? '') : C.unavailable;
        return (
          <View key={e.professional_id}>
            <ListRow
              title={name}
              leading={<ShortlistPhoto name={name} face={faces.get(e.professional_id)} />}
              supporting={
                e.available
                  ? [
                      sampleWord(faces.get(e.professional_id)),
                      e.trade,
                      ratingWords(faces.get(e.professional_id)),
                    ]
                      .filter(Boolean)
                      .join(' · ') || undefined
                  : undefined
              }
              onPress={
                e.available && e.slug
                  ? () =>
                      router.push({ pathname: '/professionals/[slug]', params: { slug: e.slug! } })
                  : undefined
              }
            />
            <View style={styles.row}>
              {projectId && e.available ? (
                <Button
                  label={C.addSaved}
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  accessibilityLabel={`${C.addSaved}: ${name}`}
                  onPress={() => void move(e)}
                />
              ) : null}
              <Button
                label={C.remove}
                variant="tertiary"
                size="sm"
                fullWidth={false}
                accessibilityLabel={`${C.remove} ${name} from saved`}
                onPress={() => void unsave(e)}
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: space[8] },
  row: { flexDirection: 'row', gap: space[8] },
});
