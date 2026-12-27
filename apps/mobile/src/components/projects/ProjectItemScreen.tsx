import { AI_PICTURE_LEVEL, type ProjectAsset } from '@tatva/contracts';
import { File, Paths } from 'expo-file-system';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { imageUri } from '@/lib/collections';
import { useOfflineGate } from '@/lib/connection';
import { formatDay } from '@/lib/dates';
import { featureOn, useFeatures } from '@/lib/features';
import { fetchPrivateLink } from '@/lib/private-link-fetch';
import { assetMeta, assetRoute, pictureOfAsset, SPINE_COPY, spineApi } from '@/lib/project-spine';
import { color, radius, space } from '@/theme';
import { AITag } from '../ai/AITag';
import { REDESIGN } from '../ai/redesign-copy';
import { OutputLevelBadge } from '../ai/OutputLevelBadge';
import { PrivateImage } from '../ai/PrivateImage';
import { Button } from '../Button';
import { EmptyState } from '../EmptyState';
import { Dialog } from '../Overlays';
import { PushedScreen } from '../PushedScreen';
import { Banner, ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { projectHref } from '@/lib/project-routes';

type State =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'gone' }
  | { kind: 'ready'; asset: ProjectAsset; canEdit: boolean; professional: boolean };

/** The item, from the project's own list (there is no read of one item). */
async function findItem(projectId: string, itemId: string): Promise<State> {
  let cursor: string | null = null;
  do {
    const r = await spineApi.assets(
      projectId,
      `limit=60${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    const asset = r.data.find((a) => a.id === itemId);
    if (asset)
      return {
        kind: 'ready',
        asset,
        canEdit: r.viewer_role === 'owner' || r.viewer_role === 'editor',
        professional: r.viewer_role === 'professional',
      };
    cursor = r.next_cursor;
  } while (cursor);
  return { kind: 'gone' };
}

/**
 * 024: one thing saved in a home project (a board, plan or product without the picture): the picture, where it came from, who added it, a copy
 * for the phone, and taking it off the project (the picture itself is kept where it was made).
 */
export function ProjectItemScreen({ projectId, itemId }: { projectId: string; itemId: string }) {
  const gate = useOfflineGate();
  const lookOn = featureOn(useFeatures(), 'mvx_look_search');
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [tick, setTick] = useState(0);
  // The frame takes the picture's own shape, so nothing is cut off.
  const [ratio, setRatio] = useState<number | null>(null);
  const [busy, setBusy] = useState<'download' | 'remove' | null>(null);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    findItem(projectId, itemId).then(
      (s) => live && setState(s),
      () => live && setState({ kind: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [projectId, itemId, tick]);

  if (state.kind !== 'ready')
    return (
      <PushedScreen title={SPINE_COPY.item}>
        {state.kind === 'loading' ? <Skeleton lines={4} /> : null}
        {state.kind === 'gone' ? (
          <EmptyState icon="library" title={SPINE_COPY.itemGone} body={SPINE_COPY.itemGoneBody} />
        ) : null}
        {state.kind === 'failed' ? (
          <ErrorState
            title={SPINE_COPY.itemFailed}
            message="Check your connection and try again."
            onRetry={() => {
              setState({ kind: 'loading' });
              setTick((n) => n + 1);
            }}
          />
        ) : null}
      </PushedScreen>
    );

  const { asset: a, canEdit, professional } = state;
  const picture = pictureOfAsset(a);
  const opens = assetRoute(a);
  const via = `/home-projects/${projectId}/assets/${a.id}/link`;

  const download = async () => {
    if (!picture) return;
    setBusy('download');
    setFailed(null);
    const copy = new File(Paths.cache, `tatva-${a.id}.jpg`);
    try {
      const url =
        picture === 'public'
          ? imageUri(a.file_id!, 'display')
          : (await fetchPrivateLink(a.file_id!, 'display', via)).url;
      if (!url) throw new Error('no_address');
      if (copy.exists) copy.delete();
      await File.downloadFileAsync(url, copy);
      await Sharing.shareAsync(copy.uri, { mimeType: 'image/jpeg', dialogTitle: a.title });
    } catch {
      setFailed(SPINE_COPY.downloadFailed);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy('remove');
    setFailed(null);
    try {
      await spineApi.removeAsset(projectId, a.id);
      setAsking(false);
      if (router.canGoBack()) router.back();
      else router.replace(projectHref(projectId, { view: 'files' }));
    } catch {
      setAsking(false);
      setFailed(SPINE_COPY.removeFailed);
    } finally {
      setBusy(null);
    }
  };

  return (
    <PushedScreen title={picture ? SPINE_COPY.item : SPINE_COPY.itemOther}>
      {picture ? (
        <View>
          {picture === 'public' ? (
            <Image
              source={{ uri: imageUri(a.file_id!, 'display') ?? undefined }}
              style={styles.picture}
              accessibilityLabel={a.title}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <PrivateImage
              fileId={a.file_id!}
              via={via}
              style={[styles.picture, ratio ? { aspectRatio: ratio } : null]}
              onSize={(w, h) => setRatio(w / h)}
              label={a.title}
              states={{ failed: SPINE_COPY.pictureFailed, retry: SPINE_COPY.pictureRetry }}
            />
          )}
          {/* 024 V2: said with the picture, in its caption line (nothing is written over a photo). */}
          {a.made_with_ai ? (
            <Text variant="caption" tone="secondary" testID="item-concept-note">
              {SPINE_COPY.conceptNote}
            </Text>
          ) : null}
        </View>
      ) : null}
      <Text variant="title1" accessibilityRole="header">
        {a.title}
      </Text>
      {a.made_with_ai ? <AITag /> : null}
      <View>
        <Text variant="small" tone="secondary">
          {SPINE_COPY.addedBy(a.added_by_first_name, formatDay(a.created_at))}
        </Text>
        <Text variant="small" tone="secondary">
          {assetMeta(a)}
        </Text>
        {a.made_with_ai ? (
          <>
            {picture ? null : (
              <Text variant="small" tone="secondary">
                {SPINE_COPY.conceptNote}
              </Text>
            )}
            <OutputLevelBadge level={1} reason={AI_PICTURE_LEVEL.output_level_reason} />
          </>
        ) : null}
      </View>
      {failed ? <Banner tone="danger" title={failed} /> : null}
      {lookOn && !professional && a.kind === 'redesign_version' && a.made_with_ai && a.ref_id ? (
        <Button
          label={REDESIGN.findPros}
          variant="secondary"
          icon="search"
          onPress={() =>
            router.push({
              pathname: '/discover/look',
              params: {
                concept: a.ref_id!,
                project: projectId,
                ...(a.file_id ? { picture: a.file_id, asset: a.id } : {}),
              },
            })
          }
          testID="item-find-pros"
        />
      ) : null}
      {picture ? (
        <Button
          label={SPINE_COPY.download}
          variant="secondary"
          icon="download"
          loading={busy === 'download'}
          loadingLabel={SPINE_COPY.downloading}
          disabled={gate.disabled}
          reason={gate.reason}
          onPress={() => void download()}
          testID="item-download"
        />
      ) : null}
      {!picture && opens ? (
        <Button
          label={SPINE_COPY.itemOpen}
          variant="secondary"
          onPress={() => router.push(opens)}
          testID="item-open"
        />
      ) : null}
      {canEdit ? (
        <Button
          label={SPINE_COPY.itemRemove}
          variant="tertiary"
          icon="close"
          disabled={gate.disabled || busy !== null}
          onPress={() => setAsking(true)}
          testID="item-remove"
        />
      ) : null}
      <Dialog
        visible={asking}
        title={SPINE_COPY.itemRemoveTitle}
        body={SPINE_COPY.itemRemoveBody}
        confirmLabel={SPINE_COPY.remove}
        destructive
        submitting={busy === 'remove'}
        submittingLabel={SPINE_COPY.removing}
        onCancel={() => setAsking(false)}
        onConfirm={() => void remove()}
      />
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  picture: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
    marginBottom: space[8],
  },
});
