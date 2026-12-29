import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ListRow } from '@/components/Display';
import { Text } from '@/components/Text';
import { spineApi } from '@/lib/project-spine';
import { SHORTLIST_COPY as C, shortlistApi } from '@/lib/shortlist';
import { space } from '@/theme';

/** Projects read for their shortlist, the one changed last first. */
const MOST = 6;

/**
 * The people shortlisted for a project, one row to each project that has some. The Professionals tab
 * used to say they were "on that project" and gave no way there (29 Dec 2026). A project that could
 * not be read is left out: this only points the way.
 */
export function ProjectShortlists() {
  const [rows, setRows] = useState<{ id: string; name: string; count: number }[]>([]);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      void (async () => {
        const { data } = await spineApi.projects();
        const mine = data
          .filter((p) => p.invite_id === null)
          .sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at))
          .slice(0, MOST);
        const read = await Promise.all(
          mine.map((p) =>
            shortlistApi.list(p.id).then(
              (l) => ({ id: p.id, name: p.name, count: l.entries.length }),
              () => null,
            ),
          ),
        );
        if (live) setRows(read.flatMap((r) => (r && r.count > 0 ? [r] : [])));
      })().catch(() => undefined);
      return () => {
        live = false;
      };
    }, []),
  );
  if (rows.length === 0) return null;
  return (
    <View style={styles.root} testID="project-shortlists">
      <Text variant="title3" accessibilityRole="header">
        {C.byProject}
      </Text>
      {rows.map((r) => (
        <ListRow
          key={r.id}
          title={r.name}
          supporting={C.count(r.count)}
          onPress={() =>
            router.push({ pathname: '/home-projects/shortlist', params: { project: r.id } })
          }
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ root: { gap: space[8] } });
