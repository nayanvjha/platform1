import type { AdaptResultV2, DesignSceneV2, RoomType } from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { canLayOut, formatMm, quantities } from '@tatva/design';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Disclosure, Divider, FilterChip, ListRow } from '@/components/Display';
import { Dialog } from '@/components/Overlays';
import { PushedScreen } from '@/components/PushedScreen';
import { ApproximateBanner } from './ApproximateBanner';
import { PlanLinkBanner } from './PlanLinkBanner';
import { Banner, ErrorState, Skeleton } from '@/components/States';
import { TextField } from '@/components/TextField';
import { Text } from '@/components/Text';
import { ApiError, NetworkError } from '@/lib/api';
import { useCopyLink } from '@/lib/copy-link';
import { designApi, shareLink, useLoad } from '@/lib/design';
import { featureOn, useFeatures } from '@/lib/features';
import { editedAgo } from '@/lib/me-home';
import { openRoomReal } from '@/lib/room-visual';
import { shareLink as openShareSheet } from '@/lib/share';
import { workspaceApi } from '@/lib/workspace';
import { color, size, space } from '@/theme';
import { CORNER_LABEL, DS, READINESS_LABEL, STATE_LABEL, saveErrorText } from './copy';
import { Arrives } from './Arrives';
import { Findings } from './Findings';
import { LayoutCandidates } from './LayoutCandidates';
import { PlanView } from './PlanView';
import { REAL } from './real-copy';
import { RoomForm } from './RoomForm';
import { FromThisDesignLinks } from '../ai-workspace/Plan3d';

const ROOMS: RoomType[] = [
  'bedroom',
  'master_bedroom',
  'kids_bedroom',
  'living',
  'kitchen',
  'bathroom',
  'study',
  'dining',
];

/**
 * A photo redesign and a room layout share one list of designs, so a card for a redesign (Home's
 * "Continue", the list below) used to open an empty room form and the pictures looked lost. A
 * design with no room yet is asked for as a redesign first, and opens there when it is one.
 */
function useOpensAsRedesign(id: string, noRoomYet: boolean): boolean {
  const [checkedId, setCheckedId] = useState<string | null>(null);
  useEffect(() => {
    if (!noRoomYet) return;
    const ctl = new AbortController();
    void workspaceApi.get(id, { signal: ctl.signal }).then((r) => {
      if (ctl.signal.aborted) return;
      if (r.ok)
        router.replace({ pathname: '/ai/workspace/[projectId]', params: { projectId: id } });
      else setCheckedId(id);
    });
    return () => ctl.abort();
  }, [id, noRoomYet]);
  return noRoomYet && checkedId !== id;
}

/** DS-01: the member's room designs. */
export function DesignProjectsScreen() {
  const { data, error, reload } = useLoad(() => designApi.list(), 'list');
  // Back from a room: it may have been changed or deleted there.
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current) reload();
      seen.current = true;
    }, [reload]),
  );
  // A photo redesign is in this list too, with no size yet: those sit apart, with when they changed,
  // so the measured rooms are not lost among rows that read the same.
  const sized = data?.items.filter((p) => p.version > 0) ?? [];
  const unsized = data?.items.filter((p) => p.version === 0) ?? [];
  return (
    <PushedScreen title={DS.listTitle}>
      <Text variant="eyebrow" tone="tertiary">
        {DS.preview}
      </Text>
      <Text variant="body" tone="secondary">
        {DS.listLead}
      </Text>
      <Button label={DS.newProject} onPress={() => router.push('/design/new')} />
      {error ? (
        <ErrorState
          title="Couldn't load your designs"
          message={
            error instanceof NetworkError ? DS.offlineList : 'Check your connection and try again.'
          }
          onRetry={reload}
        />
      ) : null}
      {!data && !error ? <Skeleton lines={3} /> : null}
      {data && data.items.length === 0 ? (
        <Text variant="small" tone="tertiary">
          {DS.empty}
        </Text>
      ) : null}
      {sized.length > 0 ? (
        <View>
          {sized.map((p) => (
            <View key={p.id}>
              <ListRow
                title={p.title}
                supporting={`${ROOM_LABEL[p.room_type]} · ${p.readiness ? READINESS_LABEL[p.readiness] : DS.sizeNeeded}${p.errors ? ` · ${p.errors} to fix` : ''}`}
                onPress={() => router.push(`/design/${p.id}`)}
              />
              <Divider />
            </View>
          ))}
        </View>
      ) : null}
      {unsized.length > 0 ? (
        <View testID="designs-unsized">
          <Text variant="title2" accessibilityRole="header">
            {DS.unsizedTitle}
          </Text>
          {unsized.map((p) => (
            <View key={p.id}>
              <ListRow
                title={p.title}
                supporting={`${DS.sizeNeeded} · ${editedAgo(p.updated_at)}`}
                onPress={() => router.push(`/design/${p.id}`)}
              />
              <Divider />
            </View>
          ))}
        </View>
      ) : null}
    </PushedScreen>
  );
}

/** DS-02: name the room and say which kind it is; dimensions can come later. */
export function NewDesignProject({ ideaId }: { ideaId?: string }) {
  const [title, setTitle] = useState('');
  const [room, setRoom] = useState<RoomType>('bedroom');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = async () => {
    if (!title.trim()) {
      setError('Give the room a name');
      return;
    }
    setSaving(true);
    try {
      const p = await designApi.create({
        title: title.trim(),
        room_type: room,
        source_idea_id: ideaId ?? null,
      });
      router.replace(`/design/${p.id}`);
    } catch (e) {
      setError(
        e instanceof NetworkError
          ? DS.offlineCreate
          : e instanceof ApiError && e.code === 'DESIGN_LIMIT_REACHED'
            ? 'You have reached the number of room designs for now.'
            : "Couldn't create it. Try again.",
      );
    } finally {
      setSaving(false);
    }
  };
  return (
    <PushedScreen title={DS.newProject}>
      {ideaId ? (
        <Banner
          tone="info"
          title="Starting from an idea"
          message="The idea's styles and finishes guide the layout. Its sizes are never copied: your room's sizes are used."
        />
      ) : null}
      <TextField
        label={DS.title}
        value={title}
        onChangeText={setTitle}
        maxLength={80}
        error={error}
        testID="design-title"
      />
      <Text variant="label">{DS.roomType}</Text>
      <View style={styles.chips}>
        {ROOMS.map((r) => (
          <FilterChip
            key={r}
            single
            label={ROOM_LABEL[r]}
            selected={room === r}
            onPress={() => setRoom(r)}
          />
        ))}
      </View>
      <Text variant="caption" tone="tertiary">
        {DS.bedroomsOnly}
      </Text>
      <Button
        label={DS.create}
        loading={saving}
        loadingLabel="Creating"
        onPress={() => void create()}
      />
    </PushedScreen>
  );
}

/**
 * DS-03: one room project. Room size with its measurement state, then "Adapt to my room" (rule
 * based candidates the person picks from), then the editor; share and quantities at the end.
 */
export function DesignProjectScreen({ id }: { id: string }) {
  const { data: project, error, reload, setData } = useLoad(() => designApi.get(id), id);
  const [editingRoom, setEditingRoom] = useState(false);
  const [saving, setSaving] = useState(false);
  const [adapt, setAdapt] = useState<AdaptResultV2 | null>(null);
  const [adapting, setAdapting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<'ask' | 'busy' | 'failed' | 'offline' | null>(null);
  const copy = useCopyLink();
  const canReal = featureOn(useFeatures(), 'room_visualise');
  const checking = useOpensAsRedesign(id, !!project && project.version === 0 && !project.scene);

  if (error)
    return (
      <PushedScreen title={DS.listTitle}>
        <ErrorState
          title="Couldn't open this design"
          message={error instanceof NetworkError ? DS.offlineOne : 'It may have been deleted.'}
          onRetry={reload}
        />
      </PushedScreen>
    );
  if (!project || checking)
    return (
      <PushedScreen title={DS.listTitle}>
        <Skeleton lines={4} />
      </PushedScreen>
    );

  const saveScene = async (scene: DesignSceneV2, then?: () => void) => {
    setSaving(true);
    try {
      const saved = await designApi.save(project.id, project.version, scene);
      setData(saved);
      setEditingRoom(false);
      setAdapt(null);
      then?.();
    } catch (e) {
      setNotice(
        e instanceof NetworkError
          ? DS.offlineSave
          : e instanceof ApiError
            ? saveErrorText(e.code, e.details)
            : saveErrorText(null),
      );
    } finally {
      setSaving(false);
    }
  };

  const runAdapt = async () => {
    setAdapting(true);
    try {
      const out = await designApi.adapt(project.id);
      setAdapt(out);
      if (!out.candidates.length) setNotice(DS.nothingFits);
    } catch (e) {
      setNotice(
        e instanceof NetworkError ? DS.offlineAdapt : "Couldn't lay out the room. Try again.",
      );
    } finally {
      setAdapting(false);
    }
  };

  const share = async (on: boolean) => {
    try {
      const r = await designApi.share(project.id, on ? 'link' : 'private');
      setToken(r.token);
      setData({ ...project, visibility: r.visibility });
      if (r.token) await copy(shareLink(r.token));
    } catch (e) {
      setNotice(
        e instanceof NetworkError ? DS.offlineShare : "Couldn't change sharing. Try again.",
      );
    }
  };

  const scene = project.scene;
  const room = scene?.room;
  // Atelier Refined: one filled button. The room form's Save while it is open, else the next step.
  const lead = !scene
    ? null
    : editingRoom
      ? 'form'
      : canReal && scene.objects.length
        ? 'picture'
        : scene.objects.length || !canLayOut(scene.room.room_type)
          ? 'editor'
          : 'adapt';
  return (
    <PushedScreen title={project.title}>
      {notice ? <Banner tone="warning" title={notice} onDismiss={() => setNotice(null)} /> : null}
      <PlanLinkBanner projectId={project.id} version={project.version} />
      <ApproximateBanner scene={project.scene} />
      {/* T2-7d: the moodboard made from the same design as this 3D room (nothing when none). */}
      {project.scene?.origin.kind === 'from_photo' ? (
        <FromThisDesignLinks by={{ design_project_id: project.id }} self={project.id} />
      ) : null}
      {project.attribution ? (
        <Text variant="caption" tone="tertiary" testID="attribution">
          {project.attribution.line}
        </Text>
      ) : null}

      <View style={styles.group}>
        <Text variant="title2" accessibilityRole="header">
          {DS.room}
        </Text>
        {room && !editingRoom ? (
          <View style={styles.facts}>
            <Text variant="body" testID="room-summary">
              {formatMm(room.width.value_mm)} × {formatMm(room.depth.value_mm)}, ceiling{' '}
              {formatMm(room.ceiling_height.value_mm)}
            </Text>
            <Text variant="caption" tone="tertiary">
              {STATE_LABEL[room.width.state]} (± {room.width.uncertainty_mm} mm) ·{' '}
              {room.openings.length} openings
            </Text>
            {room.notches.length ? (
              <Text variant="caption" tone="tertiary" testID="room-shape-summary">
                {DS.lShape}, cut out at{' '}
                {room.notches
                  .map(
                    (n) =>
                      `${CORNER_LABEL[n.corner].toLowerCase()} (${formatMm(n.width.value_mm)} × ${formatMm(n.depth.value_mm)})`,
                  )
                  .join(', ')}
              </Text>
            ) : null}
            <Button
              label={DS.editRoom}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              onPress={() => setEditingRoom(true)}
            />
          </View>
        ) : (
          <>
            {!room ? (
              <Text variant="small" tone="secondary">
                {DS.noRoomYet}
              </Text>
            ) : null}
            <RoomForm
              scene={scene}
              name={project.title}
              roomType={project.room_type}
              saving={saving}
              onSave={(s) => void saveScene(s)}
            />
          </>
        )}
      </View>

      {scene ? (
        <>
          <Divider />
          <PlanView scene={scene} report={project.validation} interactive={false} />
          {/* An empty room is furnished first; its picture comes after. */}
          {canReal && scene.objects.length ? (
            <>
              <Button
                label={REAL.visualise}
                variant={lead === 'picture' ? 'primary' : 'secondary'}
                onPress={() => openRoomReal(project.id, project.version, 'picture')}
                testID="design-real"
              />
              <Button
                label={REAL.view3d}
                variant="secondary"
                onPress={() => openRoomReal(project.id, project.version, '3d')}
                testID="design-view3d"
              />
            </>
          ) : null}
          {canLayOut(scene.room.room_type) ? (
            <Button
              label={DS.adapt}
              variant={lead === 'adapt' ? 'primary' : 'secondary'}
              loading={adapting}
              loadingLabel={DS.adapting}
              onPress={() => void runAdapt()}
            />
          ) : (
            <Text variant="caption" tone="tertiary">
              {DS.bedroomsOnly}
            </Text>
          )}
          <Button
            label={DS.openEditor}
            variant={lead === 'editor' ? 'primary' : 'secondary'}
            onPress={() => router.push(`/design/${project.id}/edit`)}
          />
          {adapt?.candidates.length ? (
            <Arrives key={adapt.candidates.map((c) => c.strategy).join()}>
              <LayoutCandidates
                candidates={adapt.candidates}
                lead={DS.ruleBased}
                saving={saving}
                onUse={(c) => void saveScene(c, () => router.push(`/design/${project.id}/edit`))}
                onReal={
                  canReal
                    ? (c, what) => openRoomReal(project.id, project.version, what, c)
                    : undefined
                }
              />
            </Arrives>
          ) : null}

          {/* An empty measured room has nothing to check, so it is not called ready for a review. */}
          {project.validation &&
          (scene.objects.length || project.validation.readiness !== 'ready_for_review') ? (
            <>
              <Divider />
              <Findings report={project.validation} />
            </>
          ) : null}

          <Divider />
          <Disclosure title={DS.quantities}>
            {quantities(scene).map((q) => (
              <Text key={q.id} variant="caption" tone="secondary">
                {q.item}: {q.quantity} {q.unit} ({q.formula})
                {q.depends_on_state ? ` · ${STATE_LABEL[q.depends_on_state]}` : ''}
              </Text>
            ))}
            <Text variant="caption" tone="tertiary">
              {DS.noRates}
            </Text>
          </Disclosure>

          <Divider />
          {project.visibility === 'link' ? (
            <View style={styles.group}>
              {token ? (
                <Arrives>
                  <Text variant="caption" tone="secondary" selectable testID="share-link">
                    {shareLink(token)}
                  </Text>
                  <Button
                    label={DS.sendLink}
                    icon="share"
                    variant="secondary"
                    onPress={() =>
                      void openShareSheet(project.title, shareLink(token)).catch(() => undefined)
                    }
                  />
                </Arrives>
              ) : (
                <Text variant="small" tone="secondary">
                  {DS.sharedNow}
                </Text>
              )}
              <Button
                label={DS.stopSharing}
                variant="secondary"
                onPress={() => void share(false)}
              />
            </View>
          ) : (
            <Button label={DS.share} variant="secondary" onPress={() => void share(true)} />
          )}
        </>
      ) : null}
      <Button
        label={DS.deleteRoom}
        variant="tertiary"
        onPress={() => setDeleting('ask')}
        testID="design-delete"
      />
      <Dialog
        visible={deleting !== null}
        title={DS.deleteAsk}
        body={DS.deleteBody}
        confirmLabel="Delete"
        submittingLabel="Deleting"
        destructive
        submitting={deleting === 'busy'}
        error={
          deleting === 'offline'
            ? DS.offlineDelete
            : deleting === 'failed'
              ? DS.deleteFailed
              : undefined
        }
        onConfirm={() => {
          setDeleting('busy');
          designApi
            .remove(project.id)
            .then(() => (router.canGoBack() ? router.back() : router.replace('/design')))
            .catch((e) => setDeleting(e instanceof NetworkError ? 'offline' : 'failed'));
        }}
        onCancel={() => setDeleting(null)}
      />
    </PushedScreen>
  );
}

/** DS-05: a link holder's read-only view (no owner identity, no history). */
export function SharedDesignScreen({ token }: { token: string }) {
  const { data, error, reload } = useLoad(() => designApi.shared(token), token);
  return (
    <PushedScreen title={DS.sharedTitle}>
      {error ? (
        <ErrorState
          title="This link doesn't work"
          message={
            error instanceof NetworkError ? DS.offlineOne : 'The owner may have stopped sharing it.'
          }
          onRetry={reload}
        />
      ) : null}
      {!data && !error ? <Skeleton lines={3} /> : null}
      {data ? (
        <>
          <Text variant="title2">{data.title}</Text>
          <Text variant="caption" tone="tertiary">
            {DS.sharedNote}
          </Text>
          {data.attribution ? (
            <Text variant="caption" tone="tertiary">
              {data.attribution.line}
            </Text>
          ) : null}
          <PlanView scene={data.scene} report={data.validation} interactive={false} />
          <Findings report={data.validation} />
        </>
      ) : null}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[12] },
  facts: {
    gap: space[4],
    paddingVertical: space[12],
    borderTopWidth: size.hairline,
    borderBottomWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
