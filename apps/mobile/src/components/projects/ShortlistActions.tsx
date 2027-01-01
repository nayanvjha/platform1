import type { Approval } from '@tatva/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ListRow } from '@/components/Display';
import { Button } from '@/components/Button';
import { useToast } from '@/components/Overlays';
import { useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { signInFlow } from '@/lib/sign-in-flow';
import { featureOn, useFeatures } from '@/lib/features';
import { SHORTLIST_COPY as C, shortlistApi, shortlistOn } from '@/lib/shortlist';
import { t } from '@/lib/t';
import { spineApi } from '@/lib/project-spine';
import { space } from '@/theme';

/** The member's current project: the most recently active one they can edit. */
const currentProject = async () =>
  (await spineApi.projects()).data.find(
    (p) => p.invite_id === null && (p.role === 'owner' || p.role === 'editor'),
  );

/**
 * Someone a guest asked to add, kept in memory while they sign in, so they need not press again.
 * It is used once, and forgotten after ten minutes so a much later sign-in adds nobody.
 */
let waiting: { id: string; at: number } | null = null;
const WAIT_MS = 10 * 60_000;
const takeWaiting = (id: string) => {
  if (waiting?.id !== id) return false;
  const fresh = Date.now() - waiting.at < WAIT_MS;
  waiting = null;
  return fresh;
};

/** The list "Add to shortlist" adds to: a project's id, or '' for the saved list, and who is on it. */
export interface MyShortlist {
  project: string;
  ids: ReadonlySet<string>;
}

/** Read again each time the page comes back to the front, so a removal made on the list shows here. */
export function useMyShortlist(wanted: boolean): MyShortlist | null {
  const on = shortlistOn(useFeatures());
  const read = useAuth().state.kind === 'signed_in' && on && wanted;
  const [mine, setMine] = useState<MyShortlist | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!read) return;
      let live = true;
      void (async () => {
        const project = await currentProject();
        const list = project ? await shortlistApi.list(project.id) : await shortlistApi.saved();
        if (live)
          setMine({
            project: project?.id ?? '',
            ids: new Set(list.entries.map((e) => e.professional_id)),
          });
      })().catch(() => undefined); // Not known: the button still adds, and adding twice changes nothing.
      return () => {
        live = false;
      };
    }, [read]),
  );
  return read ? mine : null;
}

/** The button on one professional's own page. */
export function ProfileShortlist(p: {
  professionalId: string;
  own: boolean;
  returnTo: string;
  compact?: boolean;
}) {
  return <AddToShortlist {...p} mine={useMyShortlist(!p.own)} />;
}

/**
 * HZ-08 FR-1: "Add to shortlist" on a professional's profile. It adds to the member's current
 * project (the most recently active one they can edit). A member with no project is told to start
 * one; there is no second list. Someone already on that project's shortlist is shown as such, and a
 * guest signs in first, comes back, and the person they chose is added. Renders nothing while `mvx_shortlist` is off, or for the
 * professional's own profile.
 */
export function AddToShortlist({
  professionalId,
  own,
  returnTo,
  mine,
  compact = false,
}: {
  professionalId: string;
  own: boolean;
  /** Read once for the whole page (`useMyShortlist`), never once per card. */
  mine: MyShortlist | null;
  /** This profile's own address, for a guest who signs in here. */
  returnTo: string;
  /** One button only, for the profile's sticky bar: the toast then carries the way to the list. */
  compact?: boolean;
}) {
  const on = shortlistOn(useFeatures());
  const toast = useToast();
  const offline = useOffline();
  const [busy, setBusy] = useState(false);
  /** The project it went to, or '' for the member's saved list. Null until added. */
  const [done, setDone] = useState<string | null>(null);
  /** The list as it was read when this person was taken off it; a newer read counts again. */
  const [undone, setUndone] = useState<MyShortlist | null>(null);
  const read = useRef(mine);
  const signedIn = useAuth().state.kind === 'signed_in';
  const latest = useRef<() => Promise<void>>(() => Promise.resolve());
  // Only once this page is in front again: sign-in and its consent steps come first.
  useFocusEffect(
    useCallback(() => {
      if (signedIn && on && !own && takeWaiting(professionalId))
        void Promise.resolve().then(() => latest.current());
    }, [signedIn, on, own, professionalId]),
  );
  useEffect(() => {
    latest.current = add;
    read.current = mine;
  });
  if (!on || own) return null;
  const openList = (project: string) =>
    router.push({ pathname: '/home-projects/shortlist', params: { project } });

  // The project is passed in: the toast's Undo is pressed after this render.
  async function undo(from: string) {
    if (busy) return;
    setBusy(true);
    try {
      if (from) await shortlistApi.remove(from, professionalId);
      else await shortlistApi.unsave(professionalId);
      setUndone(read.current);
      setDone(null);
    } catch {
      toast('Could not remove. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    if (busy) return;
    if (!signedIn) {
      waiting = { id: professionalId, at: Date.now() };
      signInFlow.startGated(C.signIn, returnTo);
      router.push('/sign-in');
      return;
    }
    setBusy(true);
    try {
      const project = await currentProject();
      if (project) await shortlistApi.put(project.id, professionalId);
      else await shortlistApi.save(professionalId);
      const target = project?.id ?? '';
      setDone(target);
      // FR-1: the toast lies over this button, so it carries the Undo and the way to the list.
      toast(project ? C.addedTo(project.name) : C.noProject, [
        { label: C.undo, onPress: () => void undo(target) },
        { label: C.viewList, onPress: () => openList(target) },
      ]);
    } catch (e) {
      toast(
        e instanceof ApiError && e.status === 409
          ? C.full
          : 'Could not add to your shortlist. Try again.',
      );
    } finally {
      setBusy(false);
    }
  }

  const listed =
    mine !== undone && mine?.ids.has(professionalId) && done === null ? mine.project : null;
  if (listed !== null || (compact && done !== null))
    return (
      <View style={!compact && styles.root}>
        <Button
          label={C.added}
          variant="secondary"
          icon="check"
          accessibilityHint={C.viewList}
          onPress={() => openList(listed ?? done ?? '')}
          testID="on-shortlist"
        />
      </View>
    );
  return (
    <View style={!compact && [styles.root, done !== null && styles.after]}>
      <Button
        label={done !== null ? C.undoAdd : C.add}
        variant="secondary"
        icon={done !== null ? 'check' : 'add'}
        loading={busy}
        disabled={offline}
        reason={offline ? C.offline : undefined}
        onPress={() => void (done !== null ? undo(done) : add())}
        testID="add-to-shortlist"
      />
      {done !== null ? (
        // Beside the button just pressed, so the page's bottom bar never covers it.
        <Button label={C.viewList} variant="tertiary" onPress={() => openList(done)} />
      ) : null}
    </View>
  );
}

/**
 * HZ-08: the project hub row that opens the shortlist, with how many are on it. Nothing while the
 * switch is off.
 */
export function HubShortlist({
  projectId,
  pulls = 0,
  onSettled,
}: {
  projectId: string;
  /** Goes up each time the page is pulled down, so the count is read again. */
  pulls?: number;
  /** Called once it is known whether there is something to show. */
  onSettled?: (shows: boolean) => void;
}) {
  const on = shortlistOn(useFeatures());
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
  }, [on, projectId, pulls]);
  const settled = !on || count === null ? 'none' : count === undefined ? null : 'some';
  useEffect(() => {
    if (settled) onSettled?.(settled === 'some');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when what is known changes
  }, [settled]);
  if (!on || count == null) return null;
  return (
    <View style={styles.hub} testID="project-shortlist">
      <Text variant="title3" accessibilityRole="header">
        {C.title}
      </Text>
      <ListRow
        icon="people"
        title={C.title}
        supporting={count === 0 ? C.empty : C.count(count)}
        onPress={() =>
          router.push({ pathname: '/home-projects/shortlist', params: { project: projectId } })
        }
      />
    </View>
  );
}

/**
 * The room design approved last on the project, still approved. Rows come newest first; approving
 * another version also writes a `superseded` row, which says nothing about the design itself.
 */
export function selectedConcept(approvals: readonly Approval[]): string | undefined {
  const seen = new Set<string>();
  for (const a of approvals) {
    if (a.subject_kind !== 'redesign' || a.decision === 'superseded') continue;
    if (seen.has(a.subject_id)) continue;
    if (a.decision === 'approved') return a.subject_id;
    seen.add(a.subject_id);
  }
  return undefined;
}

/**
 * INT-03: professionals for this project, behind `mvx_look_search` alone. It starts from the
 * concept the household approved; with none, from the project's city and budget only.
 */
export function HubFindPros({
  projectId,
  approvals,
}: {
  projectId: string;
  approvals: readonly Approval[];
}) {
  const on = featureOn(useFeatures(), 'mvx_look_search');
  if (!on) return null;
  const concept = selectedConcept(approvals);
  return (
    <ListRow
      icon="search"
      title={t('journey.find_pros')}
      supporting={concept ? t('journey.find_pros.design') : undefined}
      onPress={() =>
        router.push({
          pathname: '/discover/look',
          params: { project: projectId, ...(concept ? { concept } : {}) },
        })
      }
      testID="project-find-pros"
    />
  );
}

const styles = StyleSheet.create({
  root: { paddingVertical: space[8] },
  after: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  hub: { gap: space[8] },
});
