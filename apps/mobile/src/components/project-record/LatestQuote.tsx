import { router } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppBar } from '@/components/AppBar';
import { Skeleton } from '@/components/States';
import { projectRecordApi } from '@/lib/project-record';
import { jobHref } from '@/lib/project-routes';
import { color, size } from '@/theme';
import { useRecordCopy } from './job-words-copy';

/**
 * INT-08 (PT-F41): a quote notice carries only its Job, which every installed app can open. This
 * finds the Job's newest quote and opens it; with none, or when it cannot be read, the Job opens.
 */
export function LatestQuote({ id }: { id: string }) {
  const copy = useRecordCopy();
  useEffect(() => {
    let live = true;
    const open = (version?: number) =>
      live && router.replace(jobHref(id, version ? ['estimate', version] : []));
    projectRecordApi.get(id).then(
      (p) => open(p.current_estimate?.version),
      () => open(),
    );
    return () => {
      live = false;
    };
  }, [id]);
  return (
    <SafeAreaView style={styles.safe}>
      <AppBar
        variant="back"
        title={copy.ESTIMATE.title}
        onBack={() => (router.canGoBack() ? router.back() : router.replace(jobHref(id)))}
      />
      <View style={styles.pad}>
        <Skeleton preset="lines" lines={8} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  pad: { padding: size.gutter },
});
