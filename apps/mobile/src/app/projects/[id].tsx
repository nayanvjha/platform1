import type { ResolvedProject } from '@tatva/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ProjectScreen } from '@/components/discovery/ProjectScreen';
import { Skeleton } from '@/components/States';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFeaturesLoaded } from '@/lib/features';
import { isKnownProject } from '@/lib/known-projects';
import { jobHref, projectHref } from '@/lib/project-routes';
import { resolveProject, useProjectWords } from '@/lib/project-words';
import { color, size } from '@/theme';

/** A slow answer must not hold a shared link: after this the public page opens (UX-07 AC-6). */
const RESOLVE_WAIT_MS = 2500;
/** One more try when the first got no answer (a busy start of the app), not when it was refused. */
const TRY_AGAIN_MS = 1500;

/**
 * UX-07 FR-3: an old `/projects/<id>` link opens whichever record the id is. Portfolio work opens
 * at once for a visitor, while the switch is off, and whenever the answer is late, refused or
 * offline; its own screen then says when the page is not available. An answer that comes after the
 * wait still opens the member's own Project or Job: the public page has nothing for either.
 */
export default function ProjectLinkRoute() {
  const {
    id = '',
    image,
    from,
  } = useLocalSearchParams<{ id: string; image?: string; from?: string }>();
  const words = useProjectWords();
  const loaded = useFeaturesLoaded();
  const { state } = useAuth();
  // `image` is only ever on a portfolio link, so there is nothing to ask.
  const mine = state.kind === 'signed_in' && !!id && !image;
  // One of the member's own projects, already read on this phone: open it without asking.
  const known = words && mine && isKnownProject(id);
  const ask = words && mine && !known;
  // The switches are not read yet, just after the app opens: wait a moment for them too.
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (loaded || !mine) return;
    const t = setTimeout(() => setWaited(true), RESOLVE_WAIT_MS);
    return () => clearTimeout(t);
  }, [loaded, mine]);
  const [answer, setAnswer] = useState<{ id: string; found: ResolvedProject | null } | null>(null);

  useEffect(() => {
    if (!ask) return;
    let live = true;
    const done = (found: ResolvedProject | null) => {
      if (live) setAnswer((a) => (a?.id === id && !found ? a : { id, found }));
    };
    const late = setTimeout(() => done(null), RESOLVE_WAIT_MS);
    let again: ReturnType<typeof setTimeout> | undefined;
    resolveProject(id).then(done, (e: unknown) => {
      if (e instanceof ApiError && e.status < 500 && e.status !== 429) return done(null);
      again = setTimeout(() => {
        if (live) resolveProject(id).then(done, () => done(null));
      }, TRY_AGAIN_MS);
    });
    return () => {
      live = false;
      clearTimeout(late);
      clearTimeout(again);
    };
  }, [ask, id]);

  // Once the wait for the switches is over the page is open; the question goes on behind it.
  if (!waited && ((ask && answer?.id !== id) || (mine && !loaded))) {
    return (
      <SafeAreaView style={styles.safe} testID="project-link-wait">
        <View style={styles.pad}>
          <Skeleton preset="lines" lines={6} />
        </View>
      </SafeAreaView>
    );
  }
  const kind = known ? 'project' : ask ? answer?.found?.kind : undefined;
  if (kind === 'project') return <Redirect href={projectHref(id)} />;
  if (kind === 'job') return <Redirect href={jobHref(id)} />;
  return <ProjectScreen id={id} image={image} from={from} />;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  pad: { padding: size.gutter },
});
