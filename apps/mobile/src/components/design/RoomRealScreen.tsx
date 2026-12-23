import {
  ROOM_LIGHT_LABEL,
  ROOM_VISUAL_LABEL,
  ROOM_VISUAL_STAGES,
  ROOM_VISUAL_STAGE_LABEL,
  RoomLight,
  type DesignSceneV2,
  type RoomCameraView,
  type RoomChangeResult,
  type RoomVisualItem,
  type RoomVisualList,
} from '@tatva/contracts';
import {
  applyChange,
  dressScene,
  freeCameraProblem,
  libraryMaterial,
  materialsFor,
  ROOM_CAMERA_LABEL,
  viewsOf,
} from '@tatva/design';
import { File, Paths } from 'expo-file-system';
import { router } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AIConsentSheet } from '@/components/ai/AIConsentSheet';
import { aiFailureLine } from '@/components/ai/copy';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { useWorkspaceAi } from '@/components/ai-workspace/WorkspaceScreens';
import { Button } from '@/components/Button';
import { Disclosure, Divider, FilterChip } from '@/components/Display';
import { ImageViewer } from '@/components/ImageViewer';
import { Dialog } from '@/components/Overlays';
import { Timeline } from '@/components/ProgressSteps';
import { useAttachToProject } from '@/components/projects/SaveToProject';
import { PushedScreen } from '@/components/PushedScreen';
import { BlockReportSheet } from '@/components/safety/BlockReportSheet';
import { SegmentTabs } from '@/components/SegmentTabs';
import { Banner, ErrorState, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { aiApi } from '@/lib/ai';
import { ApiError, NetworkError } from '@/lib/api';
import { useIsOffline } from '@/lib/connection';
import { designApi, useLoad } from '@/lib/design';
import { fetchPrivateLink } from '@/lib/private-link-fetch';
import {
  checkLine,
  draftLayout,
  hasPicture,
  isWorking,
  pictureFrom,
  roomVisualApi,
  setDraftLayout,
  type DraftLayout,
} from '@/lib/room-visual';
import { color, radius, size, space } from '@/theme';
import { DS, saveErrorText } from './copy';
import { CompareSlider } from './CompareSlider';
import { PART_STATE, REAL } from './real-copy';
import { Room3D } from './Room3D';

/** Under "Explore different angles" the place alone says enough: "Bottom right", "The door". */
const angleLabel = (id: keyof typeof ROOM_CAMERA_LABEL) => {
  const place = ROOM_CAMERA_LABEL[id].replace(/^From /, '').replace(/^the (.*) corner$/, '$1');
  return place.charAt(0).toUpperCase() + place.slice(1);
};

type Tab = 'picture' | 'room' | 'compare';
type Notice = { tone: 'info' | 'success' | 'warning' | 'danger'; title: string; message?: string };
type SavedScene = { id: string; version: number; title: string; scene: DesignSceneV2 | null };

const POLL_MS = 3_000;
const SLOW_MS = 240_000;

/**
 * "Visualise in Real Life" (DS-07): one room in 3D from its stored sizes, and Tatva AI visual ideas
 * of it. Every picture is made from the stored room, so another angle is another look at the same
 * room. A change of finish or place is made to the room first, checked by code, and only then
 * pictured again.
 */
export function RoomRealScreen({
  id,
  startNow = false,
  openOn = null,
}: {
  id: string;
  /** Opened from "Visualise in Real Life": start at once. */
  startNow?: boolean;
  openOn?: Tab | null;
}) {
  const project = useLoad(() => designApi.get(id), id);
  const list = useLoad(() => roomVisualApi.list(id), `visuals:${id}`);
  const [draft, setDraft] = useState<DraftLayout | null>(() => draftLayout(id));
  const saved: SavedScene | null = project.data ?? null;
  const scene = draft?.scene ?? saved?.scene ?? null;
  if (project.error || list.error)
    return (
      <PushedScreen title={REAL.title}>
        <ErrorState
          title={REAL.loadFailed}
          message={
            project.error instanceof NetworkError || list.error instanceof NetworkError
              ? DS.offlineOne
              : 'Check your connection and try again.'
          }
          onRetry={() => {
            project.reload();
            list.reload();
          }}
        />
      </PushedScreen>
    );
  if (!saved || !list.data)
    return (
      <PushedScreen title={REAL.title}>
        <Skeleton lines={4} />
      </PushedScreen>
    );
  if (!scene || saved.version < 1)
    return (
      <PushedScreen title={REAL.title}>
        <Text variant="body" tone="secondary">
          {REAL.empty}
        </Text>
        <Button label={REAL.openRoom} onPress={() => router.replace(`/design/${id}`)} />
      </PushedScreen>
    );
  return (
    <RoomReal
      saved={saved}
      scene={scene}
      draft={draft}
      list={list.data}
      startNow={startNow}
      openOn={openOn}
      onList={(l) => list.setData(l)}
      onRoom={(p) => project.setData(p)}
      reloadRoom={async () => {
        const p = await designApi.get(id);
        project.setData(p);
        return p;
      }}
      onDraft={(d) => {
        setDraftLayout(id, d);
        setDraft(d);
      }}
    />
  );
}

function RoomReal({
  saved,
  scene,
  draft,
  list,
  startNow,
  openOn,
  onList,
  onRoom,
  reloadRoom,
  onDraft,
}: {
  saved: SavedScene;
  scene: DesignSceneV2;
  draft: DraftLayout | null;
  list: RoomVisualList;
  startNow: boolean;
  openOn: Tab | null;
  onList: (l: RoomVisualList) => void;
  onRoom: (p: Awaited<ReturnType<typeof designApi.get>>) => void;
  reloadRoom: () => Promise<Awaited<ReturnType<typeof designApi.get>>>;
  onDraft: (d: DraftLayout | null) => void;
}) {
  const id = saved.id;
  const ai = useWorkspaceAi();
  const offline = useIsOffline();
  const keep = useAttachToProject();
  const views = useMemo(() => viewsOf(scene).map((v) => v.camera), [scene]);
  const newest = draft ? null : (list.items.find((i) => hasPicture(i) && i.current) ?? null);
  const [shownId, setShownId] = useState<string | null>(newest?.run_id ?? null);
  const [camera, setCamera] = useState<RoomCameraView>(newest?.camera ?? views[0]!);
  const [light, setLight] = useState<RoomLight | null>(newest?.light ?? null);
  const [tab, setTab] = useState<Tab>(openOn ?? (newest ? 'picture' : 'room'));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [asking, setAsking] = useState(false);
  const [words, setWords] = useState('');
  const [changing, setChanging] = useState(false);
  const [heard, setHeard] = useState<RoomChangeResult | null>(null);
  // What was asked when Tatva AI answered with a question: the next words are read with it.
  const [asked, setAsked] = useState<string | null>(null);
  const [target, setTarget] = useState<string>('floor');
  const [draftThen, setDraftThen] = useState<(() => void) | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [full, setFull] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [slow, setSlow] = useState(false);
  // The room and the picture stand at the top: a choice made further down brings them back.
  const [top, setTop] = useState(0);
  const toTop = () => setTop((n) => n + 1);

  const working = list.items.find(isWorking) ?? null;
  const shown = list.items.find((i) => i.run_id === shownId && hasPicture(i)) ?? null;
  const left = list.left;

  // While a picture is being made: ask how far it is, and show it when it is there.
  const refresh = useCallback(
    () =>
      roomVisualApi.list(id).then(
        (l) => {
          onList(l);
          return l;
        },
        () => null,
      ),
    [id, onList],
  );
  const latestRefresh = useRef(refresh);
  useEffect(() => {
    latestRefresh.current = refresh;
  }, [refresh]);
  const workingId = working?.run_id ?? null;
  useEffect(() => {
    if (!workingId) return;
    const from = Date.now();
    const t = setInterval(() => {
      setSlow(Date.now() - from > SLOW_MS);
      void latestRefresh.current().then((l) => {
        const now = l?.items.find((i) => i.run_id === workingId);
        if (!now || isWorking(now)) return;
        if (hasPicture(now)) {
          setShownId(now.run_id);
          setCamera(now.camera);
          setTab('picture');
          setNotice(null);
        } else setNotice({ tone: 'danger', title: REAL.failed });
      });
    }, POLL_MS);
    return () => clearInterval(t);
  }, [workingId]);

  const problem = (err: unknown, otherwise: string = REAL.failed): Notice => {
    if (err instanceof ApiError && err.code === 'DESIGN_VERSION_CONFLICT')
      return { tone: 'warning', title: REAL.old };
    return { tone: 'danger', title: aiFailureLine(err) ?? otherwise };
  };

  const make = async (
    o: {
      again?: boolean;
      camera?: RoomCameraView;
      light?: RoomLight | null;
      version?: number;
      layout?: DesignSceneV2 | null;
    } = {},
  ) => {
    const layout = o.layout === undefined ? (draft?.scene ?? null) : o.layout;
    const useLight = o.light === undefined ? light : o.light;
    setAsking(true);
    setNotice(null);
    setSlow(false);
    // Nothing from this angle yet: the 3D room stays in view until its picture is ready.
    if (!pictureFrom(list.items, (o.camera ?? camera).id, useLight)) setTab('room');
    try {
      const r = await roomVisualApi.make(id, {
        version: o.version ?? saved.version,
        ...(layout ? { layout } : {}),
        camera: o.camera ?? camera,
        ...(useLight ? { light: useLight } : {}),
        again: o.again ?? false,
      });
      await refresh();
      if (r.status === 'done') {
        setShownId(r.run_id);
        setTab('picture');
      }
    } catch (err) {
      setNotice(problem(err));
      if (err instanceof ApiError && err.code === 'DESIGN_VERSION_CONFLICT')
        await reloadRoom().catch(() => undefined);
    } finally {
      setAsking(false);
    }
  };
  const start = (o?: Parameters<typeof make>[0]) => ai.withConsent(() => void make(o));

  // "Visualise in Real Life" was already pressed on the page before this one.
  const begun = useRef(false);
  const aiReady = ai.status !== null;
  useEffect(() => {
    if (!startNow || begun.current || !aiReady || working) return;
    begun.current = true;
    start();
  });

  const pickCamera = (c: RoomCameraView) => {
    toTop();
    setCamera(c);
    const there = draft ? null : pictureFrom(list.items, c.id, light);
    setShownId(there?.run_id ?? null);
    setTab(there ? 'picture' : 'room');
  };

  /** A change is made to a saved room only. */
  const withSavedRoom = (then: (version: number, s: DesignSceneV2) => void) => {
    if (!draft) return then(saved.version, scene);
    setDraftThen(() => () => {
      setSavingDraft(true);
      designApi
        .save(id, saved.version, draft.scene)
        .then(
          (p) => {
            onRoom(p);
            onDraft(null);
            setDraftThen(null);
            void refresh();
            if (p.scene) then(p.version, p.scene);
          },
          (err) => {
            setDraftThen(null);
            setNotice({
              tone: 'danger',
              title:
                err instanceof ApiError
                  ? saveErrorText(err.code, err.details)
                  : saveErrorText(null),
            });
          },
        )
        .finally(() => setSavingDraft(false));
    });
  };

  const pickMaterial = (materialId: string) =>
    withSavedRoom((version, s) => {
      const out = applyChange(s, [{ do: 'material', target, material_id: materialId }]);
      if (!out.ok || !out.changed) return;
      toTop();
      setChanging(true);
      designApi
        .save(id, version, out.scene as DesignSceneV2)
        .then(
          (p) => {
            onRoom(p);
            setHeard(null);
            setNotice({ tone: 'success', title: out.done.join(' ') });
            setTab('room');
            setShownId(null);
            void refresh();
          },
          (err) =>
            setNotice({
              tone: 'danger',
              title:
                err instanceof ApiError
                  ? saveErrorText(err.code, err.details)
                  : saveErrorText(null),
            }),
        )
        .finally(() => setChanging(false));
    });

  const send = () => {
    const text = words.trim();
    if (text.length < 2 || changing) return;
    withSavedRoom((version) =>
      ai.withConsent(() => {
        toTop();
        setChanging(true);
        setNotice(null);
        setHeard(null);
        roomVisualApi
          .change(id, {
            base_version: version,
            text,
            camera,
            ...(asked && heard
              ? { earlier: { text: asked, reply: heard.reply.slice(0, 400) } }
              : {}),
          })
          .then(
            async (r) => {
              setHeard(r);
              setAsked(r.outcome === 'unclear' ? text : null);
              if (r.outcome === 'refused') return;
              setWords('');
              if (r.outcome === 'unclear') return;
              const p = r.outcome === 'changed' ? await reloadRoom() : null;
              const nextLight = r.light ?? light;
              const nextScene = p?.scene ?? scene;
              const nextCamera =
                viewsOf(nextScene).find((v) => v.camera.id === r.camera_id)?.camera ?? camera;
              setLight(nextLight);
              setCamera(nextCamera);
              // The person asked to see it: the changed room is pictured from the same place.
              await make({
                camera: nextCamera,
                light: nextLight,
                version: r.version,
                layout: null,
              });
            },
            async (err) => {
              setNotice(problem(err, REAL.askFailed));
              if (err instanceof ApiError && err.code === 'DESIGN_VERSION_CONFLICT')
                await reloadRoom().catch(() => undefined);
            },
          )
          .finally(() => setChanging(false));
      }),
    );
  };

  const keepPicture = async (i: RoomVisualItem) => {
    if (!i.output_id) return false;
    if (!i.saved) {
      await aiApi.updateOutput(i.run_id, i.output_id, { kept: true });
      await refresh();
    }
    return true;
  };
  const saveToProject = async (i: RoomVisualItem) => {
    try {
      if (!(await keepPicture(i))) return;
      setNotice({ tone: 'success', title: REAL.saved });
      keep.open({
        kind: 'ai_output',
        ai_run_output_id: i.output_id!,
        title: `${saved.title}, ${i.camera.label.toLowerCase()}`.slice(0, 80),
      });
    } catch {
      setNotice({ tone: 'danger', title: REAL.saveFailed });
    }
  };
  const share = async (i: RoomVisualItem) => {
    if (!i.file_id) return;
    setSharing(true);
    const copy = new File(Paths.cache, `tatva-room-${i.run_id}.jpg`);
    try {
      const { url } = await fetchPrivateLink(i.file_id, 'display');
      if (copy.exists) copy.delete();
      await File.downloadFileAsync(url, copy);
      await Sharing.shareAsync(copy.uri, {
        mimeType: 'image/jpeg',
        dialogTitle: `${saved.title}: ${ROOM_VISUAL_LABEL}`,
      });
    } catch {
      setNotice({ tone: 'danger', title: REAL.shareFailed });
    } finally {
      setSharing(false);
    }
  };
  const open = (i: RoomVisualItem) =>
    void fetchPrivateLink(i.file_id!, 'display').then(
      ({ url }) => setFull(url),
      () => setNotice({ tone: 'danger', title: REAL.imageFailed }),
    );

  const dressed = useMemo(
    () =>
      shown?.direction && (shown.current || draft) ? dressScene(scene, shown.direction) : scene,
    [scene, shown, draft],
  );
  const above = camera.id === 'above' || camera.eye[2] > scene.room.ceiling_height.value_mm;
  const ownProblem = camera.id === 'free' && !above ? freeCameraProblem(scene, camera) : null;
  const cannotPicture = !!ownProblem;
  const turned = (c: RoomCameraView) => {
    if (c.eye[2] > scene.room.ceiling_height.value_mm) return;
    setCamera(c);
    setShownId(null);
  };
  const stageNow = working?.stage ?? ROOM_VISUAL_STAGES[0];
  const at = ROOM_VISUAL_STAGES.indexOf(stageNow);
  const busy = asking || working !== null;
  const verdict = shown ? checkLine(shown) : null;
  const targets = [
    { id: 'floor', label: 'Floor' },
    { id: 'wall', label: 'Walls' },
    { id: 'ceiling', label: 'Ceiling' },
    ...scene.objects.map((o) => ({ id: o.id, label: o.label })),
  ].filter((t) => materialsFor(scene, t.id).length > 0);
  const recorded =
    target === 'floor'
      ? scene.room.floor_material_id
      : target === 'wall'
        ? scene.room.wall_material_id
        : target === 'ceiling'
          ? null
          : scene.objects.find((o) => o.id === target)?.material_id;

  return (
    <PushedScreen
      title={REAL.title}
      topOn={top}
      footerEdge
      // While a picture is made nothing can be asked, and its six steps need the room.
      footer={
        working ? null : (
          <View style={s.footer}>
            <View style={s.flex}>
              <TextField
                label={REAL.ask}
                value={words}
                onChangeText={setWords}
                placeholder={
                  scene.objects.some((o) => o.category === 'sofa')
                    ? REAL.askPlaceholder
                    : REAL.askPlaceholderPlain
                }
                maxLength={400}
                readOnly={changing}
                onSubmitEditing={send}
                returnKeyType="send"
                testID="real-ask"
              />
            </View>
            <Button
              label={REAL.send}
              size="md"
              variant="secondary"
              fullWidth={false}
              loading={changing}
              disabled={words.trim().length < 2 || offline || busy}
              onPress={send}
              testID="real-send"
            />
          </View>
        )
      }
    >
      <View style={s.tight}>
        <Text variant="title2" accessibilityRole="header">
          {saved.title}
        </Text>
        {draft ? (
          <>
            <Text variant="small" tone="secondary" testID="real-draft">
              {REAL.draft(draft.title)}
            </Text>
            <Button
              label={REAL.useDraft}
              variant="tertiary"
              size="sm"
              fullWidth={false}
              onPress={() => withSavedRoom(() => undefined)}
            />
          </>
        ) : null}
      </View>

      {notice ? (
        <Banner
          tone={notice.tone}
          title={notice.title === REAL.saved && keep.note ? keep.note : notice.title}
          message={notice.message}
          onDismiss={() => setNotice(null)}
        />
      ) : null}

      <SegmentTabs<Tab>
        items={[
          { id: 'picture', label: REAL.tabs.picture },
          { id: 'room', label: REAL.tabs.room },
          { id: 'compare', label: REAL.tabs.compare },
        ]}
        value={tab}
        onChange={setTab}
      />
      <View style={s.stage} testID={`real-stage-${tab}`}>
        {tab === 'room' ? (
          <Room3D
            scene={dressed}
            camera={camera}
            label={`${saved.title} in 3D, ${camera.label.toLowerCase()}`}
            onTurned={turned}
          />
        ) : shown && tab === 'compare' && shown.reference_file_id ? (
          <CompareSlider
            leftId={shown.reference_file_id}
            rightId={shown.file_id!}
            leftLabel="Exact 3D drawing"
            rightLabel={ROOM_VISUAL_LABEL}
            label={REAL.compareSlider}
            states={{ failed: REAL.imageFailed, retry: REAL.retry }}
          />
        ) : shown ? (
          <Pressable
            style={s.flex}
            accessibilityRole="button"
            accessibilityLabel={`${ROOM_VISUAL_LABEL}, ${shown.camera.label.toLowerCase()}. Open it full screen`}
            onPress={() => open(shown)}
            testID="real-picture"
          >
            <PrivateImage
              fileId={shown.file_id!}
              style={s.fill}
              label={ROOM_VISUAL_LABEL}
              states={{ failed: REAL.imageFailed, retry: REAL.retry }}
            />
          </Pressable>
        ) : (
          <View style={s.none}>
            <Text variant="small" tone="secondary">
              {REAL.noPicture}
            </Text>
          </View>
        )}
      </View>
      {/* The answer to what was asked stands right under the room, where it is seen. */}
      {changing ? (
        <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
          {REAL.changing}
        </Text>
      ) : heard ? (
        <View style={s.said} accessibilityLiveRegion="polite" testID="real-heard">
          <Text variant="body">{heard.reply}</Text>
          {heard.done.map((d) => (
            <Text key={d} variant="small" tone="secondary">
              {d}
            </Text>
          ))}
          {heard.findings.length ? (
            <>
              <Text variant="label">{REAL.checksNow}</Text>
              {heard.findings.map((f) => (
                <Text key={f} variant="small" tone="secondary">
                  {f}
                </Text>
              ))}
            </>
          ) : null}
        </View>
      ) : null}
      <View style={s.tight}>
        {shown && tab !== 'room' ? (
          <>
            <Text variant="label">{ROOM_VISUAL_LABEL}</Text>
            {verdict ? (
              <Text
                variant="small"
                style={{
                  color: verdict.tone === 'success' ? color.successText : color.warningText,
                }}
                testID="real-verdict"
              >
                {verdict.line}
              </Text>
            ) : null}
            <Text variant="caption" tone="tertiary">
              {tab === 'compare' ? REAL.compareNote : REAL.pictureNote}
              {shown.current || draft ? '' : ` ${REAL.older}.`}
            </Text>
          </>
        ) : tab === 'room' ? (
          <Text variant="caption" tone="tertiary">
            {camera.label}. {above ? `${REAL.gestureAbove} ${REAL.aboveTurned}` : REAL.gesture}
          </Text>
        ) : null}
        {ownProblem ? (
          <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
            {REAL.notInside}
          </Text>
        ) : null}
      </View>

      {shown && tab !== 'room' ? (
        <View style={s.tight}>
          <View style={s.pair}>
            <View style={s.flex}>
              <Button
                label={REAL.saveToProject}
                size="md"
                disabled={offline}
                onPress={() => void saveToProject(shown)}
                testID="real-save"
              />
            </View>
            <Button
              label={REAL.share}
              icon="share"
              size="md"
              variant="secondary"
              fullWidth={false}
              loading={sharing}
              disabled={offline}
              onPress={() => void share(shown)}
              testID="real-share"
            />
          </View>
        </View>
      ) : null}

      {working ? (
        <View style={s.group} accessibilityLiveRegion="polite" testID="real-progress">
          <Timeline
            steps={ROOM_VISUAL_STAGES.map((k, i) => ({
              title: ROOM_VISUAL_STAGE_LABEL[k],
              state: i < at ? 'done' : i === at ? 'current' : 'upcoming',
            }))}
          />
          {slow ? (
            <Text variant="small" tone="secondary">
              {REAL.tooLong}
            </Text>
          ) : null}
        </View>
      ) : (
        <View style={s.tight}>
          <Button
            label={shown ? REAL.again : camera.id === 'free' ? REAL.angle : REAL.visualise}
            variant={shown ? 'secondary' : 'primary'}
            loading={asking}
            disabled={offline || cannotPicture || left === 0 || changing}
            onPress={() => start({ again: shown !== null })}
            testID="real-make"
          />
          {left !== null ? (
            <Text variant="caption" tone="tertiary" testID="real-left">
              {REAL.left(left)}
            </Text>
          ) : null}
        </View>
      )}

      <Divider />
      <View style={s.group}>
        <Text variant="title2" accessibilityRole="header">
          {REAL.angles}
        </Text>
        <View style={s.chips}>
          {views.map((c) => (
            <FilterChip
              key={c.id}
              single
              label={angleLabel(c.id)}
              selected={camera.id === c.id}
              onPress={() => pickCamera(c)}
              testID={`real-camera-${c.id}`}
            />
          ))}
          {camera.id === 'free' ? (
            <FilterChip single label={camera.label} selected onPress={() => setTab('room')} />
          ) : null}
        </View>
      </View>

      <View style={s.group}>
        <Text variant="title2" accessibilityRole="header">
          {REAL.light}
        </Text>
        <View style={s.chips}>
          <FilterChip
            single
            label={REAL.lightAuto}
            selected={light === null}
            onPress={() => setLight(null)}
          />
          {RoomLight.options.map((l) => (
            <FilterChip
              key={l}
              single
              label={ROOM_LIGHT_LABEL[l]}
              selected={light === l}
              onPress={() => {
                setLight(l);
                toTop();
                if (shown?.light === l) return;
                const there = draft ? null : pictureFrom(list.items, camera.id, l);
                setShownId(there?.run_id ?? null);
                setTab(there ? 'picture' : 'room');
              }}
              testID={`real-light-${l}`}
            />
          ))}
        </View>
      </View>

      <View style={s.group}>
        <Text variant="title2" accessibilityRole="header">
          {REAL.materials}
        </Text>
        <Text variant="small" tone="secondary">
          {REAL.materialsLead}
        </Text>
        <View style={s.chips}>
          {targets.map((t) => (
            <FilterChip
              key={t.id}
              single
              label={t.label}
              selected={target === t.id}
              onPress={() => setTarget(t.id)}
              testID={`real-target-${t.id}`}
            />
          ))}
        </View>
        <Text variant="caption" tone="tertiary" testID="real-material-now">
          {recorded
            ? REAL.materialNow(libraryMaterial(recorded)?.label ?? recorded)
            : REAL.materialNone}
        </Text>
        <View style={s.chips}>
          {materialsFor(scene, target).map((m) => (
            <Pressable
              key={m.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: m.id === recorded, disabled: changing || busy }}
              accessibilityLabel={m.label}
              disabled={changing || busy}
              onPress={() => pickMaterial(m.id)}
              style={[s.finish, m.id === recorded && s.finishOn]}
              testID={`real-finish-${m.id}`}
            >
              <View style={[s.swatch, { backgroundColor: m.swatch_hex }]} />
              <Text variant="small" style={s.finishText}>
                {m.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {shown ? (
        <>
          <Divider />
          {shown.checks ? (
            <Disclosure title={REAL.compareTitle}>
              {shown.checks.parts.map((p) => (
                <Text key={p.id} variant="small" tone="secondary">
                  {p.label}: {PART_STATE[p.state]}
                  {p.note ? `. ${p.note}` : ''}
                </Text>
              ))}
              <Text variant="small" tone="secondary">
                Walls and ceiling:{' '}
                {
                  PART_STATE[
                    shown.checks.structure.state === 'changed'
                      ? 'changed'
                      : shown.checks.structure.state
                  ]
                }
                {shown.checks.structure.note ? `. ${shown.checks.structure.note}` : ''}
              </Text>
              {shown.checks.extras.length ? (
                <Text variant="small" tone="secondary">
                  {REAL.extras}: {shown.checks.extras.join(', ')}
                </Text>
              ) : null}
              {shown.checks.materials.length ? (
                <Text variant="small" tone="secondary">
                  {REAL.finishesOff}: {shown.checks.materials.join(', ')}
                </Text>
              ) : null}
            </Disclosure>
          ) : null}
          {shown.direction ? (
            <Disclosure title={REAL.chose}>
              <Text variant="body">{shown.direction.title}</Text>
              <Text variant="small" tone="secondary">
                {shown.direction.source === 'code' ? REAL.code : shown.direction.summary}
              </Text>
              <Text variant="small" tone="secondary">
                {ROOM_LIGHT_LABEL[shown.direction.light]}
                {shown.direction.light_why ? `. ${shown.direction.light_why}` : ''}
              </Text>
              {shown.direction.materials.map((m) => (
                <Text key={m.target} variant="small" tone="secondary">
                  {m.target_label}: {m.material_label}
                  {m.why ? `. ${m.why}` : ''}
                </Text>
              ))}
              {shown.direction.concerns.length ? (
                <>
                  <Text variant="label">{REAL.concerns}</Text>
                  {shown.direction.concerns.map((c) => (
                    <Text key={c} variant="small" tone="secondary">
                      {c}
                    </Text>
                  ))}
                </>
              ) : null}
            </Disclosure>
          ) : null}
          {shown.assumptions.length ? (
            <Disclosure title={REAL.assumptions}>
              {shown.assumptions.map((a) => (
                <Text key={a} variant="small" tone="secondary">
                  {a}
                </Text>
              ))}
            </Disclosure>
          ) : null}
          <View style={s.group}>
            <Button
              label={REAL.report}
              variant="tertiary"
              disabled={offline}
              onPress={() => setReporting(true)}
            />
          </View>
        </>
      ) : null}

      {list.items.some(hasPicture) ? (
        <View style={s.group}>
          <Divider />
          <Text variant="title2" accessibilityRole="header">
            {REAL.earlier}
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.row}
          >
            {list.items.filter(hasPicture).map((i) => (
              <Pressable
                key={i.run_id}
                accessibilityRole="button"
                accessibilityState={{ selected: i.run_id === shownId }}
                accessibilityLabel={`${i.camera.label}${i.light ? `, ${ROOM_LIGHT_LABEL[i.light]}` : ''}${i.current ? '' : `, ${REAL.older}`}`}
                onPress={() => {
                  toTop();
                  setShownId(i.run_id);
                  setCamera(i.camera);
                  setLight(i.light);
                  setTab('picture');
                }}
                style={s.thumb}
                testID={`real-item-${i.run_id}`}
              >
                <PrivateImage
                  fileId={i.file_id!}
                  variant="thumb"
                  style={[s.thumbImage, i.run_id === shownId && s.finishOn]}
                  label={i.camera.label}
                />
                <Text variant="caption" numberOfLines={1}>
                  {i.camera.label}
                </Text>
                {i.current ? null : (
                  <Text variant="caption" tone="tertiary" numberOfLines={1}>
                    {REAL.olderShort}
                  </Text>
                )}
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : (
        <Text variant="caption" tone="tertiary">
          {REAL.lead}
        </Text>
      )}

      <Dialog
        visible={draftThen !== null}
        title={REAL.useDraftTitle}
        body={REAL.useDraftBody}
        confirmLabel={REAL.useDraft}
        submitting={savingDraft}
        onConfirm={() => draftThen?.()}
        onCancel={() => setDraftThen(null)}
      />
      <ImageViewer
        visible={full !== null}
        images={full ? [{ key: full, uri: full, alt: ROOM_VISUAL_LABEL }] : []}
        index={0}
        onClose={() => setFull(null)}
      />
      {reporting && shown ? (
        <BlockReportSheet
          visible
          target={{
            kind: 'message',
            first: 'Tatva AI',
            quote: `${ROOM_VISUAL_LABEL}, ${shown.camera.label.toLowerCase()}`,
          }}
          offline={offline}
          promise={null}
          onClose={() => setReporting(false)}
          onReport={async (reason, note) => {
            try {
              await aiApi.report(shown.run_id, {
                output_id: shown.output_id!,
                reason,
                ...(note ? { note } : {}),
              });
              setNotice({ tone: 'success', title: REAL.reported });
              return 'ok';
            } catch (err) {
              return err instanceof ApiError && err.status === 409 ? 'already' : 'failed';
            }
          }}
          onBlock={() => Promise.resolve('failed')}
        />
      ) : null}
      {keep.sheet}
      <AIConsentSheet {...ai.sheet} />
    </PushedScreen>
  );
}

const THUMB = 144;
const s = StyleSheet.create({
  flex: { flex: 1 },
  fill: { width: '100%', height: '100%' },
  footer: { flexDirection: 'row', gap: space[8], alignItems: 'flex-end' },
  tight: { gap: space[8] },
  group: { gap: space[12] },
  stage: {
    width: '100%',
    aspectRatio: 3 / 2,
    borderRadius: radius.img,
    overflow: 'hidden',
    backgroundColor: color.bgSunken,
  },
  none: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space[16] },
  said: {
    gap: space[8],
    paddingVertical: space[12],
    borderTopWidth: size.hairline,
    borderBottomWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  pair: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  finish: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    minHeight: size.target,
    paddingHorizontal: space[8],
    borderRadius: radius.ctl,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  finishOn: { borderWidth: size.indicator, borderColor: color.actionPrimary },
  finishText: { flexShrink: 1 },
  swatch: {
    width: size.iconLg,
    height: size.iconLg,
    borderRadius: radius.round,
    borderWidth: size.hairline,
    borderColor: color.borderStrong,
  },
  row: { gap: space[12] },
  thumb: { width: THUMB, gap: space[4] },
  thumbImage: {
    width: THUMB,
    height: (THUMB * 2) / 3,
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
  },
});
