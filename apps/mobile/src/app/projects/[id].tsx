import type { ResolvedProject } from '@tatva/contracts';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ProjectScreen } from '@/components/discovery/ProjectScreen';
import { Skeleton } from '@/components/States';
import { useAuth } from '@/lib/auth';
import { jobHref, projectHref } from '@/lib/project-routes';
import { resolveProject, useProjectWords } from '@/lib/project-words';
import { color, size } from '@/theme';

/** A slow answer must not hold a shared link: after this the public page opens (UX-07 AC-6). */
const RESOLVE_WAIT_MS = 2500;

/**
 * UX-07 FR-3: an old `/projects/<id>` link opens whichever record the id is. Portfolio work opens
 * at once for a visitor, while the switch is off, and whenever the answer is late, refused or
 * offline; its own screen then says when the page is not available.
 */
export default function ProjectLinkRoute() {
  const {
    id = '',
    image,
    from,
  } = useLocalSearchParams<{ id: string; image?: string; from?: string }>();
  const words = useProjectWords();
  const { state } = useAuth();
  // `image` is only ever on a portfolio link, so there is nothing to ask.
  const ask = words && state.kind === 'signed_in' && !!id && !image;
  const [answer, setAnswer] = useState<{ id: string; found: ResolvedProject | null } | null>(null);

  useEffect(() => {
    if (!ask) return;
    let live = true;
    const done = (found: ResolvedProject | null) => {
      if (live) setAnswer((a) => (a?.id === id ? a : { id, found }));
    };
    const late = setTimeout(() => done(null), RESOLVE_WAIT_MS);
    resolveProject(id).then(done, () => done(null));
    return () => {
      live = false;
      clearTimeout(late);
    };
  }, [ask, id]);

  if (ask && answer?.id !== id) {
    return (
      <SafeAreaView style={styles.safe} testID="project-link-wait">
        <View style={styles.pad}>
          <Skeleton preset="lines" lines={6} />
        </View>
      </SafeAreaView>
    );
  }
  const kind = ask ? answer?.found?.kind : undefined;
  if (kind === 'project') return <Redirect href={projectHref(id)} />;
  if (kind === 'job') return <Redirect href={jobHref(id)} />;
  return <ProjectScreen id={id} image={image} from={from} />;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  pad: { padding: size.gutter },
});
