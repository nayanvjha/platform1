import type { ImportableJob, ImportableJobPhoto } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/Display';
import { EmptyState } from '@/components/EmptyState';
import { Stack } from '@/components/Layout';
import { useToast } from '@/components/Overlays';
import { Screen } from '@/components/Screen';
import { Banner, ErrorState, Skeleton, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { ApiError } from '@/lib/api';
import { useLoad } from '@/lib/design';
import { useFeatures, useFeaturesLoaded } from '@/lib/features';
import {
  IMPORT_COPY,
  importRefusal,
  portfolioImportApi,
  portfolioImportOn,
  shortDay,
} from '@/lib/portfolio-import';
import { usePortfolioWords } from '@/lib/portfolio-words';
import { portfolioErrorCopy, readProjectAhead } from '@/lib/portfolio';
import { color, radius, size, space } from '@/theme';

/**
 * HZ-04 (SCR-63, "Import from a finished job"): choose a handed-over or closed job, then the photos
 * to show (none chosen for you), name it, and import. The draft opens in the portfolio editor, where
 * the professional asks the client for permission before publishing. Behind `mvx_portfolio_import`.
 */
export function ImportJobScreen() {
  const features = useFeatures();
  const loaded = useFeaturesLoaded();
  const on = portfolioImportOn(features);
  const [job, setJob] = useState<ImportableJob | null>(null);

  if (loaded && !on) {
    return (
      <Screen title={IMPORT_COPY.importRow} appBar={{ variant: 'back' }}>
        <ErrorState
          variant="not-available"
          title="Not available yet"
          message="Importing a finished job is not open yet."
        />
      </Screen>
    );
  }
  return job ? (
    <PhotoStep job={job} onBack={() => setJob(null)} />
  ) : (
    <JobStep enabled={on} onPick={setJob} />
  );
}

/** The server's own words for "you have not started a professional profile". */
const noProfessionalProfile = (e: unknown): boolean =>
  e instanceof ApiError &&
  e.code === 'NOT_FOUND' &&
  (e.details as { reason?: string } | undefined)?.reason === 'not_started';

function JobStep({ enabled, onPick }: { enabled: boolean; onPick: (j: ImportableJob) => void }) {
  const jobs = useLoad(
    async () => (enabled ? (await portfolioImportApi.jobs()).data : null),
    `importable-jobs:${enabled}`,
  );
  let body;
  // Someone without a professional profile is refused, however good the connection is.
  if (noProfessionalProfile(jobs.error)) {
    body = (
      <ErrorState
        variant="not-available"
        title={IMPORT_COPY.prosOnlyTitle}
        message={IMPORT_COPY.prosOnlyBody}
      />
    );
  } else if (!jobs.data && jobs.error) {
    body = (
      <ErrorState
        title={IMPORT_COPY.loadFailed}
        message="Check your connection and try again."
        error={jobs.error}
        onRetry={jobs.reload}
      />
    );
  } else if (!jobs.data) {
    body = (
      <Stack gap={12}>
        <Skeleton preset="row" />
        <Skeleton preset="row" />
        <Skeleton preset="row" />
      </Stack>
    );
  } else if (jobs.data.length === 0) {
    body = (
      <EmptyState icon="project" title={IMPORT_COPY.noJobsTitle} body={IMPORT_COPY.noJobsBody} />
    );
  } else {
    body = (
      <View>
        {jobs.data.map((j) => (
          <ListRow
            key={j.id}
            title={j.title}
            supporting={IMPORT_COPY.jobMeta(j.city, shortDay(j.closed_at), j.photo_count)}
            icon="project"
            onPress={() => onPick(j)}
            testID={`import-job-${j.id}`}
          />
        ))}
      </View>
    );
  }
  return (
    <Screen
      title={IMPORT_COPY.pickJobTitle}
      appBar={{ variant: 'back' }}
      refreshing={false}
      onRefresh={jobs.reload}
    >
      <Text variant="body" tone="secondary">
        {IMPORT_COPY.pickJobIntro}
      </Text>
      {body}
    </Screen>
  );
}

function PhotoStep({ job, onBack }: { job: ImportableJob; onBack: () => void }) {
  const toast = useToast();
  const w = usePortfolioWords();
  const offline = useOffline();
  const { width } = useWindowDimensions();
  const photos = useLoad(
    async () => (await portfolioImportApi.photos(job.id)).data,
    `importable-photos:${job.id}`,
  );
  const [chosen, setChosen] = useState<string[]>([]);
  const [title, setTitle] = useState(job.title.length >= 3 ? job.title : '');
  const [importing, setImporting] = useState(false);
  const list = photos.data ?? [];
  const columns = width >= 600 ? 4 : 3;
  const tile = Math.floor(
    (Math.min(width, 720) - 2 * size.gutter - (columns - 1) * space[8]) / columns,
  );

  const toggle = (p: ImportableJobPhoto) =>
    setChosen((c) =>
      c.includes(p.file_id) ? c.filter((x) => x !== p.file_id) : [...c, p.file_id],
    );

  async function run() {
    setImporting(true);
    try {
      const res = await portfolioImportApi.import({
        job_id: job.id,
        image_file_ids: chosen,
        ...(title.trim().length >= 3 ? { title: title.trim() } : {}),
      });
      readProjectAhead(res.portfolio_project_id);
      router.replace(`/pro/portfolio/${res.portfolio_project_id}?step=3`);
    } catch (err) {
      toast(w(importRefusal(err) ?? portfolioErrorCopy(err)));
    } finally {
      setImporting(false);
    }
  }

  let grid;
  if (!photos.data && photos.error) {
    grid = (
      <ErrorState
        title={IMPORT_COPY.photosLoadFailed}
        message="Check your connection and try again."
        error={photos.error}
        onRetry={photos.reload}
      />
    );
  } else if (!photos.data) {
    grid = <Skeleton preset="image" />;
  } else if (list.length === 0) {
    grid = <Banner tone="info" title={IMPORT_COPY.noPhotos} />;
  } else {
    grid = (
      <View style={styles.grid}>
        {list.map((p, i) => {
          const on = chosen.includes(p.file_id);
          return (
            <Pressable
              key={p.file_id}
              onPress={() => toggle(p)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={IMPORT_COPY.photoLabel(i + 1, list.length, on)}
              style={[styles.tile, { width: tile, height: tile }, on ? styles.tileOn : null]}
              testID={`import-photo-${p.file_id}`}
            >
              {p.thumb_url ? (
                <Image
                  source={{ uri: p.thumb_url }}
                  resizeMode="cover"
                  style={StyleSheet.absoluteFill}
                  accessibilityIgnoresInvertColors
                />
              ) : null}
              <View style={[styles.check, on ? styles.checkOn : null]}>
                {on ? <Icon name="check" size={size.iconSm} color={color.textOnAction} /> : null}
              </View>
            </Pressable>
          );
        })}
      </View>
    );
  }

  return (
    <Screen
      title={IMPORT_COPY.pickPhotosTitle}
      appBar={{ variant: 'back', title: job.title, onBack }}
    >
      <Text variant="body" tone="secondary">
        {IMPORT_COPY.pickPhotosIntro}
      </Text>
      {list.length > 0 ? (
        <Text variant="label" accessibilityLiveRegion="polite" testID="import-counter">
          {IMPORT_COPY.counter(chosen.length, list.length)}
        </Text>
      ) : null}
      {grid}
      <TextField
        label={w(IMPORT_COPY.titleLabel)}
        value={title}
        maxLength={80}
        onChangeText={setTitle}
      />
      <Button
        label={chosen.length > 0 ? IMPORT_COPY.importButton(chosen.length) : 'Choose photos first'}
        loading={importing}
        loadingLabel={IMPORT_COPY.importing}
        disabled={chosen.length === 0 || offline || title.trim().length < 3}
        reason={offline ? IMPORT_COPY.offline : undefined}
        onPress={() => void run()}
        testID="import-run"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  tile: {
    borderRadius: radius.tile,
    overflow: 'hidden',
    backgroundColor: color.bgSunken,
    borderWidth: size.indicator,
    borderColor: 'transparent',
  },
  tileOn: { borderColor: color.borderSelected },
  check: {
    position: 'absolute',
    top: space[8],
    right: space[8],
    width: size.target / 2,
    height: size.target / 2,
    borderRadius: size.target / 4,
    borderWidth: size.indicator,
    borderColor: color.textOnInverse,
    backgroundColor: color.scrim,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: color.actionPrimary, borderColor: color.actionPrimary },
});
