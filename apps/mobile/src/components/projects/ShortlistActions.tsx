import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ListRow } from '@/components/Display';
import { Button } from '@/components/Button';
import { useToast } from '@/components/Overlays';
import { useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { ApiError } from '@/lib/api';
import { featureOn, useFeatures } from '@/lib/features';
import { SHORTLIST_COPY as C, shortlistApi, shortlistOn } from '@/lib/shortlist';
import { spineApi } from '@/lib/project-spine';
import { space } from '@/theme';

/**
 * HZ-08 FR-1: "Add to shortlist" on a professional's profile. It adds to the member's current
 * project (the most recently active one they can edit). A member with no project is told to start
 * one; there is no second list. Renders nothing while `mvx_shortlist` is off, or for the
 * professional's own profile.
 */
export function AddToShortlist({ professionalId, own }: { professionalId: string; own: boolean }) {
  const on = shortlistOn(useFeatures());
  const toast = useToast();
  const offline = useOffline();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  if (!on || own) return null;

  const add = async () => {
    if (busy || done) return;
    setBusy(true);
    try {
      const mine = await spineApi.projects();
      const project = mine.data.find(
        (p) => p.invite_id === null && (p.role === 'owner' || p.role === 'editor'),
      );
      if (!project) {
        toast(C.noProject);
        return;
      }
      await shortlistApi.put(project.id, professionalId);
      setDone(true);
      toast(C.addedToast, {
        label: C.view,
        onPress: () =>
          router.push({ pathname: '/home-projects/shortlist', params: { project: project.id } }),
      });
    } catch (e) {
      toast(
        e instanceof ApiError && e.status === 409
          ? C.full
          : 'Could not add to your shortlist. Try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <Button
        label={done ? C.added : C.add}
        variant="secondary"
        icon={done ? 'check' : 'add'}
        loading={busy}
        disabled={offline || done}
        reason={offline ? C.offline : undefined}
        onPress={() => void add()}
        testID="add-to-shortlist"
      />
    </View>
  );
}

/**
 * HZ-08: the project hub row that opens the shortlist, with how many are on it. Nothing while the
 * switch is off.
 */
export function HubShortlist({ projectId }: { projectId: string }) {
  const features = useFeatures();
  const on = shortlistOn(features);
  const lookOn = featureOn(features, 'mvx_look_search');
  // undefined while reading, null when this member has no shortlist to open (or it cannot be read).
  const [count, setCount] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    if (!on) return;
    let live = true;
    shortlistApi
      .list(projectId)
      .then((l) => live && setCount(l.entries.length))
      .catch(() => live && setCount(null));
    return () => {
      live = false;
    };
  }, [on, projectId]);
  if (!on || count == null) return null;
  return (
    <View style={styles.hub} testID="project-shortlist">
      <Text variant="title3" accessibilityRole="header">
        {C.title}
      </Text>
      <ListRow
        icon="people"
        title={C.title}
        supporting={count === 0 ? C.empty : `${count} professionals`}
        onPress={() =>
          router.push({ pathname: '/home-projects/shortlist', params: { project: projectId } })
        }
      />
      {lookOn ? (
        <ListRow
          icon="search"
          title="Find professionals for this project"
          onPress={() =>
            router.push({ pathname: '/discover/look', params: { project: projectId } })
          }
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { paddingVertical: space[8] },
  hub: { gap: space[8] },
});
