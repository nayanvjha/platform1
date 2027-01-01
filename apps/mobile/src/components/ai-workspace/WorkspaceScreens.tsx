/*
 * 02-SCREEN-SPECS.md sections 1 "Workspace home" and 2 "Workspace (project)" on the phone, with
 * every state of 03-FLOWS-AND-STATES.md that applies to the app driven by a real API answer: the
 * project payload, its runs and stages, the features, the AI status and the refusals of the
 * generate route. Nothing is shown as a result that the server did not send ("Not set up yet" when
 * there is no image key). Mirrors the web pages (04A `WorkspacePages.tsx`) with native pieces.
 */

import {
  AI_SELECTION_COPY,
  SAVE_SHARE_COPY,
  removeRefusal,
  workspaceReadingState,
  type AiCapabilityStatus,
  type AiStatus,
  type RedesignVersion,
  type WorkspaceConcept,
  type WorkspacePhotoFlow,
  type WorkspaceProject,
  type WorkspaceProjectSummary,
  type WorkspaceRun,
  type WorkspaceSettings,
  type WorkspaceUses,
  jobCaption,
  AI_FAILURE_COPY,
  AI_USAGE_COPY,
  REFERENCE_COPY,
  limitLine,
  partHeldLine,
  runFailureLine,
  chatMadeVersions,
  showsChatMade,
  designInUse,
} from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Icon } from '@tatva/icons/native';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AIConsentSheet } from '@/components/ai/AIConsentSheet';
import { reportAiOutput } from '@/components/ai/report-output';
import { useBlockReport } from '@/components/safety/useBlockReport';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { RedesignExportSheet } from '@/components/ai/RedesignExportSheet';
import { RedesignShareSheet } from '@/components/ai/RedesignShareSheet';
import { useAiConsent } from '@/components/ai/useAiConsent';
import { NotSetUp } from '@/components/NotSetUp';
import { BottomSheet, Dialog, useToast } from '@/components/Overlays';
import { ProjectChip } from '@/components/projects/ProjectChip';
import { useAttachToProject } from '@/components/projects/SaveToProject';
import { UseInProject } from '@/components/projects/UseInProject';
import { aiRecordsOn } from '@/lib/ai-selections';
import { Skeleton } from '@/components/States';
import { aiApi, useAiAllowance, useAiStatus, useTypicalSeconds } from '@/lib/ai';
import { useIsOffline } from '@/lib/connection';
import { featureOn, featureState, useFeatures, type Features } from '@/lib/features';
import {
  isUuid,
  useWorkspaceData,
  useWorkspaceProject,
  useWorkspaceProjects,
  workspaceApi,
  type Selection,
  useLooks,
} from '@/lib/workspace';
import { useReadingControls } from '@/lib/workspace-reading';
import { radius, size, space, typography } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { ApproximateRoomEntry, ApproximateRoomSheet } from './ApproximateRoomSheet';
import { sceneReading, sceneVersionId } from './approximate-model';
import { prefilledSizes } from './plan3d-model';
import { ChatComposer, ChatPanel, ChatThread, useChat } from './ChatPanel';
import { useProjectMemory } from './MemoryList';
import { SpecPanel, useDesignSpec } from './SpecPanel';
import { ChecksPanel } from './ChecksPanel';
import { FurniturePanel } from './FurniturePanel';
import { chatAction, chatFirst, retryWords } from './chat-model';
import { ConceptStrip, stripItems } from './ConceptStrip';
import { ConceptWhy } from './ConceptWhy';
import { DesignChanges } from './DesignChanges';
import { DesignCanvas, type CanvasImage } from './DesignCanvas';
import { GenerateBar } from './GenerateBar';
import { HeldDesignCard } from './HeldDesignCard';
import { IdeaEntry } from './IdeaEntry';
import { PictureTools, toolsOn } from './PictureTools';
import { StudioMoreStarts, StudioSteps } from './StudioSteps';
import { UX_COPY as STUDIO_UX, spineFacts, spineSteps, studioUxOn } from './studio-ux';
import { IntakeStatus, PhotoIntake, usePhotoIntake } from './PhotoIntake';
import { WORKSPACE_SAMPLES } from './samples';
import { ReadingPanel } from './ReadingPanel';
import { ReferenceSection } from './ReferenceSlots';
import { BasedOn } from './ReferenceTools';
import { useRegionEdit } from './RegionEdit';
import { useObjectEdit } from './ObjectEdit';
import { useSurfaceEdit } from './SurfaceEdit';
import { ResultThumbs } from './ResultThumbs';
import { RoomVerdict } from './RoomChip';
import { ResultActionRow } from './ResultActions';
import { RESULTS_COPY, ResultsRefine } from './ResultsRefine';
import { proposalCost } from './proposal';
import { SaveShareSheet, saveShareRows } from './SaveShareSheet';
import { SendToBoardSheet } from './SendToBoardSheet';
import { ShopTheLookSheet } from './ShopTheLook';
import { DesignDetailsSheet } from './DesignDetails';
import { DesignStatusChip, useDesignStatuses } from './DesignStatusChip';
import { SettingsPanel, type ImproveFn } from './SettingsPanel';
import { FlowEntry, useFirstPassRun } from './FlowEntry';
import {
  FLOW_WORDS,
  PassBar,
  flowNextLine,
  flowRequest,
  generateStep,
  isTwoPass,
  type FlowStep,
} from './PhotoFlows';
import { ideaStep, photoToolsOn } from './photo-tools';
import { useRoomOptions } from './useRoomOptions';
import { KeepPartsSheet } from './KeepPartsSheet';
import { keptLine, lockRefusalOf, type LockRefusal } from './lock-model';
import { useLocks } from './useLocks';
import { HoldPageStill, ShowPicture } from './page-scroll';
import { Passing, StageIndicator, StageStarting } from './StageIndicator';
import { VersionHistory, VersionList } from './VersionList';
import { RESULT_CANVAS_SHARE, WorkspaceShell, WorkspaceTopBar } from './WorkspaceShell';
import { t } from './workspace-copy';
import {
  type Refusal,
  activeRunOf,
  askedConcepts,
  conceptCap,
  effectiveConcepts,
  errorLine,
  generateRequest,
  generateState,
  isActiveRun,
  madeConcepts,
  newestRunOf,
  refusalOf,
  resultActions,
  resultTarget,
  reviewOf,
  runErrorLine,
  runView,
  shortDate,
  startedRuns,
  successShown,
  versionTitle,
} from './workspace-model';
import { WsButton, WsNote, WsSegmented, WsText } from './ws-kit';

export const workspaceHref = (id: string) =>
  ({ pathname: '/ai/workspace/[projectId]', params: { projectId: id } }) as const;

export function leave() {
  if (router.canGoBack()) router.back();
  else router.replace('/ai');
}

export const needsConsent = (s: AiStatus | null) =>
  s !== null && (s.consent.required || !s.consent.given_at);

/** `GET /ai/status` uses for room redesign, in the payload's shape (omitted fields stay omitted). */
function usesFromStatus(s: AiCapabilityStatus | null | undefined): WorkspaceUses | null {
  if (!s || s.remaining === undefined || s.remaining === null) return null;
  return { remaining: s.remaining, ...(s.reset_at ? { reset_at: s.reset_at } : {}) };
}

const notSetUpFlag = (f: Features) =>
  featureState(f, 'ai_workspace') === 'not_set_up' ||
  featureState(f, 'ai_redesign') === 'not_set_up';

/**
 * AI consent for a workspace screen: `withConsent(run)` runs at once when consent is given, else
 * opens the consent sheet and runs after "Agree and continue" (and only then). ARD 06:
 * `askConsent(run, onCancel)` always opens the sheet (the server said 403 `AI_CONSENT_REQUIRED`
 * while the status read said given), and `onCancel` runs when the sheet closes without agreeing.
 */
export function useWorkspaceAi() {
  const { status, reload } = useAiStatus();
  const pending = useRef<(() => void) | null>(null);
  const pendingCancel = useRef<(() => void) | null>(null);
  const consent = useAiConsent({
    status,
    role: 'homeowner',
    onChanged: () => {
      reload();
      const run = pending.current;
      pending.current = null;
      pendingCancel.current = null;
      run?.();
    },
    onSettled: () => {
      const cancel = pending.current ? pendingCancel.current : null;
      pending.current = null;
      pendingCancel.current = null;
      cancel?.();
    },
  });
  const askConsent = useCallback(
    (run: () => void, onCancel?: () => void) => {
      pendingCancel.current?.();
      pending.current = run;
      pendingCancel.current = onCancel ?? null;
      consent.openFirstUse();
    },
    [consent],
  );
  const withConsent = useCallback(
    (run: () => void) => {
      if (status === null || needsConsent(status)) {
        askConsent(run);
        return;
      }
      run();
    },
    [status, askConsent],
  );
  return { status, reload, withConsent, askConsent, sheet: consent.sheet };
}

/**
 * RR-2: the photo intake that starts a new design: the saved room becomes a project (with any
 * settings chosen before it existed), then the project opens. One upload path for the home screen
 * and the new design screen (`usePhotoIntake` holds the consent-checked pick, upload and check).
 */
function useStartIntake(
  draft: { current: WorkspaceSettings } | null,
  open: 'push' | 'replace',
  /** AHS-P08.5: the photo tools intake (2,048 px, stage words, pause and resume). */
  photoTools = false,
) {
  return usePhotoIntake(
    async (setId) => {
      const created = await workspaceApi.create({ source_photo_set_id: setId });
      if (!created.ok) return refusalOf(created).text;
      const settings = draft?.current ?? {};
      if (Object.keys(settings).length > 0) await workspaceApi.patch(created.data.id, { settings });
      if (open === 'push') router.push(workspaceHref(created.data.id));
      else router.replace(workspaceHref(created.data.id));
    },
    { idleAfterReady: open === 'push', photoTools },
  );
}

export function WsScreen({ children, testID }: { children: ReactNode; testID?: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[st.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      testID={testID}
    >
      {children}
    </View>
  );
}

// ---- home -------------------------------------------------------------------------------------

/**
 * Screen 1 (RR-2): "Let's redesign your space" with "Upload room photo" and "Take a photo" on the
 * first screen, "Try an example" with the sample rooms, then "Your designs".
 */
export function WorkspaceHome() {
  const offline = useIsOffline();
  const toast = useToast();
  const ai = useWorkspaceAi();
  const intake = useStartIntake(null, 'push', photoToolsOn(useFeatures()));
  const list = useWorkspaceProjects();
  const [menu, setMenu] = useState<WorkspaceProjectSummary | null>(null);
  const [renaming, setRenaming] = useState<WorkspaceProjectSummary | null>(null);
  const [name, setName] = useState('');
  const [deleting, setDeleting] = useState<WorkspaceProjectSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const readOnly = offline || list.cachedAt !== null;

  const header = (
    <View style={st.homeHead}>
      <PhotoIntake intake={intake} disabled={readOnly} withConsent={ai.withConsent} page />
      {/* AI3-07: "Start from an idea" while text to image is not off. */}
      <IdeaEntry />
      {/* AHS-P06.6: the guided photo designs, while the photo tools are on. */}
      <FlowEntry disabled={readOnly} />
      {/* AI3-14: with the Studio layout, the room designer and the moodboards as starts. */}
      <StudioMoreStarts />
      {offline ? <WsNote title={t('ws.state.offline')} /> : null}
      {note ? <WsNote tone="danger" title={note} /> : null}
      <WsText variant="eyebrow" tone="secondary" header>
        {t('ws.home.recent')}
      </WsText>
      {list.status === 'loading' ? <Skeleton lines={3} /> : null}
      {list.status === 'failed' ? (
        <WsNote
          tone="danger"
          title={t('ws.home.load_error')}
          action={
            <WsButton
              label={t('ws.state.refresh_resume')}
              variant="secondary"
              small
              onPress={() => void list.reload()}
            />
          }
        />
      ) : null}
      {list.status === 'ready' && list.items.length === 0 ? (
        <View style={st.emptyHome} testID="ws-home-empty">
          <WsText variant="title2">{t('ws.home.empty_title')}</WsText>
          <WsText variant="body" tone="secondary">
            {t('ws.home.empty_body')}
          </WsText>
        </View>
      ) : null}
    </View>
  );

  return (
    <WsScreen testID="ws-home">
      <WorkspaceTopBar
        title={<WsText variant="title3">{t('ws.home.title')}</WsText>}
        onBack={leave}
      />
      <FlatList
        data={list.status === 'ready' ? list.items : []}
        keyExtractor={(p) => p.id}
        ListHeaderComponent={header}
        contentContainerStyle={st.homeList}
        renderItem={({ item }) => (
          <View style={st.projectRow}>
            <Pressable
              testID={`ws-project-${item.id}`}
              accessibilityRole="button"
              accessibilityLabel={[
                item.title,
                t('ws.home.edited', { date: shortDate(item.updated_at) }),
                item.active_run ? t('ws.home.running') : null,
              ]
                .filter(Boolean)
                .join(', ')}
              onPress={() => router.push(workspaceHref(item.id))}
              style={st.projectMain}
            >
              {item.thumbnail_file_id ? (
                <PrivateImage
                  fileId={item.thumbnail_file_id}
                  variant="thumb"
                  style={st.thumb}
                  label={t('ws.home.thumb_alt', { name: item.title })}
                />
              ) : (
                <View style={st.thumb} />
              )}
              <View style={st.projectText}>
                <WsText variant="label" numberOfLines={1}>
                  {item.title}
                </WsText>
                <WsText variant="caption" tone="secondary">
                  {t('ws.home.edited', { date: shortDate(item.updated_at) })}
                </WsText>
                {item.active_run ? (
                  <WsText variant="caption" tone="secondary">
                    {t('ws.home.running')}
                  </WsText>
                ) : null}
              </View>
            </Pressable>
            {readOnly ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t('ws.home.rename')}, ${t('ws.home.delete')}: ${item.title}`}
                onPress={() => setMenu(item)}
                style={st.more}
              >
                <Icon name="more" size={size.iconMd} color={c.textSecondary} />
              </Pressable>
            )}
          </View>
        )}
        ListFooterComponent={
          list.next ? (
            <WsButton
              label={t('ws.home.more')}
              variant="tertiary"
              busy={list.more}
              onPress={() => void list.loadMore()}
            />
          ) : null
        }
      />

      <BottomSheet visible={menu !== null} onClose={() => setMenu(null)} title={menu?.title ?? ''}>
        <WsButton
          label={t('ws.home.rename')}
          variant="secondary"
          onPress={() => {
            setName(menu?.title ?? '');
            setRenaming(menu);
            setMenu(null);
          }}
        />
        {menu && !menu.active_run ? (
          <WsButton
            label={t('ws.home.delete')}
            variant="tertiary"
            onPress={() => {
              setDeleting(menu);
              setMenu(null);
            }}
          />
        ) : null}
      </BottomSheet>
      <Dialog
        visible={renaming !== null}
        title={t('ws.home.rename')}
        confirmLabel={t('ws.home.rename')}
        submitting={busy}
        onCancel={() => setRenaming(null)}
        onConfirm={() => {
          const next = name.trim();
          if (!renaming || !next || next.length > 80 || /[<>]/.test(next)) return setRenaming(null);
          setBusy(true);
          void list.rename(renaming.id, next).then((r) => {
            setBusy(false);
            setRenaming(null);
            setNote(r.ok ? null : refusalOf(r).text);
          });
        }}
      >
        <TextInput
          accessibilityLabel={t('ws.shell.title_label')}
          value={name}
          maxLength={80}
          onChangeText={setName}
          style={st.field}
        />
      </Dialog>
      <Dialog
        visible={deleting !== null}
        title={t('ws.home.delete_title')}
        body={t('ws.home.delete_body')}
        confirmLabel={t('ws.home.delete_yes')}
        cancelLabel={t('ws.home.delete_no')}
        destructive
        submitting={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return;
          setBusy(true);
          void list.remove(deleting.id).then((r) => {
            setBusy(false);
            setDeleting(null);
            if (r.ok) toast(t('ws.home.deleted'));
            else setNote(refusalOf(r).text);
          });
        }}
      />
      <AIConsentSheet {...ai.sheet} />
    </WsScreen>
  );
}

// ---- a new design, before the project exists ---------------------------------------------------

/** "New design" or a sample: the empty canvas, the settings held here until the project exists. */
export function WorkspaceStart({
  sample,
  flow = null,
}: {
  sample: string | null;
  /** AHS-P06.6: the guided photo design chosen on home. */
  flow?: WorkspacePhotoFlow | null;
}) {
  const offline = useIsOffline();
  const features = useFeatures();
  const looks = useLooks(featureOn(features, 'mvx_ai_looks'));
  const ai = useWorkspaceAi();
  const { roomTypes, styleLoad } = useWorkspaceData();
  const photoTools = photoToolsOn(features);
  const [draft, setDraft] = useState<WorkspaceSettings>(() =>
    // Saved with the first settings of the new design; a server with the switch off drops it.
    flow ? { photo_flow: flow } : {},
  );
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  const intake = useStartIntake(draftRef, 'replace', photoTools);

  // A sample chosen on home goes in at once (consent first).
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !sample || ai.status === null) return;
    const s = WORKSPACE_SAMPLES.find((x) => x.file === sample);
    if (!s) return;
    started.current = true;
    ai.withConsent(() => void intake.sample(s));
  }, [sample, ai, intake]);

  const cap = conceptCap(null, features);
  const busy = ['uploading', 'checking', 'saving', 'queued'].includes(intake.state.k);
  const gen = {
    ...generateState({
      guest: false,
      hasPhoto: false,
      online: !offline,
      running: false,
      sending: false,
      notSetUp: notSetUpFlag(features),
      paused: !!ai.status && (ai.status.paused || !ai.status.enabled),
      runElsewhere: false,
      limit: null,
      consentNeeded: needsConsent(ai.status),
      lastFailed: false,
      uses: usesFromStatus(ai.status?.capabilities.room_redesign),
    }),
    ...(busy
      ? {
          line:
            intake.state.k === 'uploading' ? t('ws.photo.uploading_plain') : t('ws.photo.checking'),
        }
      : {}),
  };
  return (
    <>
      <WorkspaceShell
        topBar={
          <WorkspaceTopBar
            title={<WsText variant="title3">{t('ws.home.untitled')}</WsText>}
            onBack={leave}
          />
        }
        canvas={
          <DesignCanvas
            image={null}
            beforeFileId={null}
            compare={false}
            empty={
              <PhotoIntake
                intake={intake}
                disabled={offline}
                withConsent={ai.withConsent}
                flow={photoTools ? flow : null}
              />
            }
          />
        }
        notes={
          <>
            {offline ? <WsNote title={t('ws.state.offline')} /> : null}
            {notSetUpFlag(features) ? <NotSetUp need="ai_key" /> : null}
          </>
        }
        settings={({ openFull }) => (
          <SettingsPanel
            draft={draft}
            onChange={setDraft}
            roomState={photoTools}
            flow={
              flow && photoTools
                ? {
                    flow,
                    concepts: effectiveConcepts(draft, cap),
                    firstPass: true,
                    onFirstPass: null,
                  }
                : null
            }
            roomTypes={roomTypes}
            styleLoad={styleLoad}
            looks={looks}
            cap={cap}
            promptMax={1000}
            seedShown={false}
            disabled={offline}
            onPromptFocus={openFull}
            photo={
              busy ? (
                <IntakeStatus intake={intake} />
              ) : (
                <WsText variant="small" tone="secondary">
                  {t('ws.gen.need_photo')}
                </WsText>
              )
            }
          />
        )}
        generate={<GenerateBar state={gen} onPress={() => undefined} />}
      />
      <AIConsentSheet {...ai.sheet} />
    </>
  );
}

// ---- one project -------------------------------------------------------------------------------

export function WorkspaceNotFound() {
  return (
    <WsScreen testID="ws-not-found">
      <WorkspaceTopBar title={null} onBack={() => router.replace('/ai/workspace')} />
      <View style={st.missing}>
        <WsText variant="title2" header>
          {t('ws.shell.not_found_title')}
        </WsText>
        <WsText variant="body" tone="secondary">
          {t('ws.shell.not_found_body')}
        </WsText>
        <WsButton
          label={t('ws.shell.back')}
          variant="secondary"
          onPress={() => router.replace('/ai/workspace')}
        />
      </View>
    </WsScreen>
  );
}

/** A professional's side of the account may not use the workspace: said before a photo is chosen. */
export function WorkspaceHomeownerOnly() {
  return (
    <WsScreen testID="ws-homeowner-only">
      <WorkspaceTopBar
        title={<WsText variant="title3">{t('ws.home.title')}</WsText>}
        onBack={leave}
      />
      <View style={st.missing}>
        <WsNote title={t('ws.err.needs_homeowner')} />
      </View>
    </WsScreen>
  );
}

/** Screen 2 for one project id (a non-uuid id is the not-found state without a request). */
export function WorkspaceProjectRoute({ projectId }: { projectId: string | undefined }) {
  if (!isUuid(projectId)) return <WorkspaceNotFound />;
  return <WorkspaceProjectScreen key={projectId} projectId={projectId} />;
}

/** AI-09: the concept's picture for the shop sheet, with the objects found in it when there are any. */
function shopPicture(p: WorkspaceProject, outputId: string) {
  const c = p.runs.flatMap((r) => r.concepts).find((x) => x.output_id === outputId);
  if (!c?.file_id) return null;
  const s = p.segments;
  const found = s?.state === 'ready' && c.version_id && s.version_id === c.version_id;
  return { outputId, fileId: c.file_id, segments: found ? s.items : [] };
}

/** The design as it was last seen, to look at while the page is read. Nothing in it can be pressed. */
function SavedLook({ project, looks }: { project: WorkspaceProject; looks: boolean }) {
  const sel = resolveSelection(project, null);
  const outputId = sel.kind === 'concept' ? sel.outputId : null;
  const versionId = sel.kind === 'version' ? sel.version.id : null;
  // A held picture is never fetched.
  const held = reviewOf(project, { outputId, versionId }) === 'held';
  return (
    <View pointerEvents="none" testID="ws-saved-look">
      <DesignCanvas image={held ? null : sel.image} beforeFileId={null} compare={false} />
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <ConceptStrip
          project={project}
          selectedOutputId={outputId}
          onSelect={() => undefined}
          looks={looks}
        />
      </View>
    </View>
  );
}

export function WorkspaceProjectScreen({ projectId }: { projectId: string }) {
  const offline = useIsOffline();
  const features = useFeatures();
  const looks = useLooks(featureOn(features, 'mvx_ai_looks'));
  const resultsOn = featureOn(features, 'mvx_ai_results');
  const referencesOn = featureOn(features, 'mvx_ai_references');
  // AI-08 "Another look": the press is in flight, and whether the last one failed. The ref makes
  // a double tap one press; the key is minted once per confirmed press (its idempotency key).
  const [looking, setLooking] = useState(false);
  const [lookFailed, setLookFailed] = useState(false);
  // The run the last press started. The failure panel shows only with no picture chosen, and here one
  // always is, so a run that fails is said beside the button that started it.
  const [lookRun, setLookRun] = useState<string | null>(null);
  const lookPress = useRef<string | null>(null);
  // AI-08: the press whose answer was lost, with its picture: trying again sends the same key, so
  // the server answers the run it already started and nothing is counted twice.
  const lookLost = useRef<{ versionId: string; press: string } | null>(null);
  // AI-10: the room design allowance for the footer line while `mvx_ai_allowance` is on.
  const allowanceState = useAiAllowance(featureOn(features, 'mvx_ai_allowance'));
  const allowanceLoad = allowanceState.load;
  const allowanceOf = (cap: 'room_redesign' | 'room_edit') =>
    allowanceLoad?.kind === 'ready'
      ? (allowanceLoad.allowance.capabilities.find((c) => c.capability === cap) ?? null)
      : null;
  const roomAllowance = allowanceOf('room_redesign');
  const ai = useWorkspaceAi();
  const ws = useWorkspaceProject(projectId);
  // AI-08 (found on the phone: "20 of 20" after a design was made): a use counts when the worker
  // starts the run, so the allowance is read again whenever a run or an edit changes state.
  const runsKey = [
    ...(ws.project?.runs ?? []).map((r) => `${r.run_id}:${r.status}`),
    ...(ws.project?.edits ?? []).map((e) => `${e.id}:${e.status}`),
  ].join(',');
  const reloadAllowance = allowanceState.reload;
  const seenRuns = useRef<string | null>(null);
  useEffect(() => {
    if (seenRuns.current !== null && seenRuns.current !== runsKey) reloadAllowance();
    seenRuns.current = runsKey;
  }, [runsKey, reloadAllowance]);
  const allowanceOn = featureOn(features, 'mvx_ai_allowance');
  const typicalSeconds = useTypicalSeconds(allowanceOn);
  const reading = useReadingControls(ws, features, offline);
  const { roomTypes, styleLoad } = useWorkspaceData();
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [sending, setSending] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const [compare, setCompare] = useState(false);
  // AHS-P06.6: an old home's clean-up step (on unless turned off), and the run that was a first step.
  const [firstPass, setFirstPass] = useState(true);
  const [firstPassRun, setFirstPassRun] = useFirstPassRun(projectId);
  // What the last press asked for, so Try again after a failed design keeps the picked picture.
  const lastStep = useRef<FlowStep | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [sharing, setSharing] = useState<RedesignVersion | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  // AI-12: the Save and share sheet.
  const [saveShareOpen, setSaveShareOpen] = useState(false);
  // AI-12 FR-10: the version whose deletion is being asked about.
  const [removing, setRemoving] = useState<string | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const toProject = useAttachToProject();
  const [title, setTitle] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [titleSaved, setTitleSaved] = useState(false);
  const [watched, setWatched] = useState<string[]>([]);
  /** The key of a press whose answer was lost, and the newest run on the screen when it was made. */
  const lostPress = useRef<{ key: string; seen: string | null } | null>(null);
  /** The same for "Keep parts", which is a different request. */
  const lostKeep = useRef<{ key: string; seen: string | null } | null>(null);
  const [openedRunning, setOpenedRunning] = useState<string | null | undefined>(undefined);
  // ARD 10: the sheet's tab (Settings or Chat) and the full version history sheet. RR-5: until the
  // member picks a tab, the sheet opens on Chat once there is a result and chat is on.
  const [tabChoice, setSheetTab] = useState<'settings' | 'chat' | 'spec' | 'checks' | null>(null);
  // AI-02: "Change what stays" on a held design; each press opens the options again.
  const [staysAsked, setStaysAsked] = useState(0);
  const staysSeen = useCallback(() => setStaysAsked(0), []);
  const [historyOpen, setHistoryOpen] = useState(false);
  // AIA-5: the concept whose "Design details" sheet is open (its output id), else null.
  const [detailsFor, setDetailsFor] = useState<string | null>(null);
  // AI-09: the concept whose "Shop the look" sheet is open.
  const [shopFor, setShopFor] = useState<string | null>(null);
  const report = useBlockReport(null);
  // 050: this picture onto a board the member has; `kept` when it needs no Save first.
  const [boardFor, setBoardFor] = useState<{
    runId: string;
    outputId: string;
    kept: boolean;
  } | null>(null);
  const loadChanges = useCallback(
    (outputId: string, signal: AbortSignal) =>
      workspaceApi.conceptReport(projectId, outputId, { signal }),
    [projectId],
  );
  // T2-3: "Make the moodboard" from the selected concept; opens the board once made.
  const moodToast = useToast();
  const findingReport = useRef(false);
  const [makingBoard, setMakingBoard] = useState(false);
  const makeMoodboard = (outputId: string) => {
    if (makingBoard) return;
    setMakingBoard(true);
    void workspaceApi
      .conceptMoodboard(projectId, outputId, outputId)
      .then((r) => {
        if (r.ok) router.push({ pathname: '/boards/[id]', params: { id: r.data.board_id } });
        else moodToast(t('ws.moodboard.failed'));
      })
      .finally(() => setMakingBoard(false));
  };
  // T2-7a: "Plan this room in 3D" from the selected concept. The sheet opens once the sizes typed
  // for this project's last room are read (prefilled), or straight away empty if that read fails.
  const [planFor, setPlanFor] = useState<
    | { outputId: string; ready: false }
    | {
        outputId: string;
        ready: true;
        sizes: ReturnType<typeof prefilledSizes>;
        onSite: boolean;
      }
    | null
  >(null);
  const openPlan = (outputId: string) => {
    setPlanFor({ outputId, ready: false });
    void workspaceApi.sceneSizes(projectId).then((r) => {
      const sizes = r.ok ? r.data.sizes : null;
      setPlanFor((cur) =>
        cur && cur.outputId === outputId
          ? {
              outputId,
              ready: true,
              sizes: prefilledSizes(sizes),
              onSite: sizes?.on_site_confirmed ?? false,
            }
          : cur,
      );
    });
  };
  const loadDetails = useCallback(
    (signal: AbortSignal) => workspaceApi.conceptReport(projectId, detailsFor ?? '', { signal }),
    [projectId, detailsFor],
  );
  const loadShop = useCallback(
    (signal: AbortSignal) => workspaceApi.shopTheLook(projectId, shopFor ?? '', { signal }),
    [projectId, shopFor],
  );
  // RR-7: the concept's similar real products (the section shows only when there are some).
  const loadSimilar = useCallback(
    (signal: AbortSignal) => workspaceApi.conceptProducts(projectId, detailsFor ?? '', { signal }),
    [projectId, detailsFor],
  );
  // AI3-02: the honest status of each made concept (a chip on the concept and in its details);
  // loaded again when the made concepts change. No chip when the route fails or is missing.
  const loadStatuses = useCallback(
    (signal: AbortSignal) => workspaceApi.designStatus(projectId, { signal }),
    [projectId],
  );
  const statuses = useDesignStatuses(
    offline ? null : loadStatuses,
    (ws.project?.runs ?? []).flatMap((r) => madeConcepts(r).map((x) => x.output_id)).join(','),
  );
  // ARD 09: "Change one part" (region edit mode); its selection lives here, not in the sheet.
  // A preview or a new version is ready: the sheet it was asked from comes off the picture.
  const [previewsShown, setPreviewsShown] = useState(0);
  const edit = useRegionEdit({
    ws,
    online: !offline,
    withConsent: ai.withConsent,
    askConsent: ai.askConsent,
    reloadAi: ai.reload,
    onCompare: () => setCompare(true),
    onShown: () => setPreviewsShown((n) => n + 1),
    photoTools: photoToolsOn(features),
  });
  const comparePreview = (on: boolean) => {
    setCompare(on);
    if (on) setPreviewsShown((n) => n + 1);
  };
  // AI-06: "Surfaces and light" on the picture shown.
  const surfaceEdit = useSurfaceEdit({
    ws,
    online: !offline && ws.cachedAt === null,
    withConsent: ai.withConsent,
    askConsent: ai.askConsent,
    reloadAi: ai.reload,
    onCompare: comparePreview,
    styleSlug: styleLoad.items.find((x) => x.id === ws.project?.settings.style_id)?.slug ?? null,
    editsLeft: allowanceOf('room_edit'),
    moodboards: featureOn(features, 'mvx_moodboard_palette') && featureOn(features, 'canvas_phone'),
  });
  const lockState = useLocks(projectId, offline || ws.cachedAt !== null || ws.project === null);
  // AI-05: "Edit one object" on the picture shown.
  const objectEdit = useObjectEdit({
    ws,
    online: !offline && ws.cachedAt === null,
    withConsent: ai.withConsent,
    askConsent: ai.askConsent,
    reloadAi: ai.reload,
    onCompare: comparePreview,
    editsLeft: allowanceOf('room_edit'),
    locks: lockState.locks,
    products: featureOn(features, 'catalogue'),
    productSearch: featureOn(features, 'product_search'),
    onMore: (v) => edit.start(v),
  });
  // RR-5: the chat's state lives here, so the thread sits in the sheet and the composer in its
  // pinned footer (visible at peek height).
  const chat = useChat({
    project: ws.project ?? null,
    offline: offline || ws.cachedAt !== null,
    paused: !!ai.status && (ai.status.paused || !ai.status.enabled),
    send: ws.sendTurn,
    confirm: ws.confirmTurn,
    decline: ws.cancelTurn,
    loadEarlier: ws.olderTurns,
    askConsent: ai.askConsent,
  });
  // AI3-06: "What Tatva remembers", read again after each new turn (a "remember this" reply).
  const memory = useProjectMemory(projectId, ws.project?.turns.at(-1)?.id ?? '');
  // AI3-08: the Spec tab (hidden while the switch is off), read again when a design is made or
  // kept and each time the tab opens (a room made in the room designer changes it too).
  const specTabOpen = tabChoice === 'spec';
  const spec = useDesignSpec(
    projectId,
    `${(ws.project?.runs ?? []).flatMap((r) => madeConcepts(r).map((x) => x.output_id)).join(',')}:${ws.project?.current_version_id ?? ''}:${specTabOpen}`,
  );

  // RR-8: the budget band and the wall's direction (a new route; the payload is unchanged). Loaded
  // again when the saved Vastu switch, room type or Vastu lines change.
  const room = useRoomOptions(
    projectId,
    [
      ws.project?.settings.vastu ?? 'off',
      ws.project?.settings.room_type ?? 'auto',
      (ws.project?.vastu?.lines ?? []).join('|'),
    ].join('#'),
    offline || ws.cachedAt !== null,
  );
  // AI-08: a change asked for in the chat becomes the picture on screen when it is ready, once.
  const chatMade = ws.project ? chatMadeVersions(ws.project) : null;
  const [chatSeen, setChatSeen] = useState<string[] | null>(null);
  const [chatReady, setChatReady] = useState<{ id: string; shown: boolean } | null>(null);
  useEffect(() => {
    if (chatReady) moodToast(t(chatReady.shown ? 'ws.edit.done' : 'ws.edit.ready_in_versions'));
  }, [chatReady, moodToast]);
  if (chatMade && chatSeen === null) setChatSeen(chatMade.map((x) => x.versionId));
  const chatNew =
    chatSeen && chatMade
      ? chatMade.filter((x) => !chatSeen.includes(x.versionId)).at(-1)
      : undefined;
  if (chatNew && chatMade && ws.project) {
    setChatSeen(chatMade.map((x) => x.versionId));
    const on = resolveSelection(ws.project, ws.selected);
    const onScreen =
      on.kind === 'concept' ? on.concept.version_id : on.kind === 'version' ? on.version.id : null;
    const shown = showsChatMade(chatNew, onScreen);
    setChatReady({ id: chatNew.versionId, shown });
    if (shown) {
      setPreviewsShown((n) => n + 1);
      setCompare(false);
      ws.select({ kind: 'version', versionId: chatNew.versionId });
    }
  }
  // AI-08: the change "Make it" started on this visit, so its failure is told on the page too.
  const [madeTurn, setMadeTurn] = useState<string | null>(null);
  // T2 lock elements: the saved locks, and the version whose "Keep parts" sheet is open.
  const [keepFor, setKeepFor] = useState<string | null>(null);

  const p = ws.project;
  const active = p ? activeRunOf(p) : null;
  const newest = p ? newestRunOf(p) : null;
  if (active && !watched.includes(active.run_id)) setWatched([...watched, active.run_id]);
  if (p && openedRunning === undefined) setOpenedRunning(active?.run_id ?? null);
  if (p && title === null) setTitle(p.title);

  if (ws.status === 'loading')
    return (
      <WsScreen testID="ws-loading">
        <WorkspaceTopBar
          title={<WsText variant="title3">{ws.saved?.title ?? t('ws.home.untitled')}</WsText>}
          onBack={leave}
        />
        {ws.saved ? (
          <SavedLook project={ws.saved} looks={resultsOn} />
        ) : (
          <View style={st.missing}>
            <Skeleton lines={4} />
          </View>
        )}
      </WsScreen>
    );
  if (ws.status === 'not_found') return <WorkspaceNotFound />;
  if (ws.status === 'failed' && !p)
    return (
      <WsScreen testID="ws-load-failed">
        <WorkspaceTopBar title={null} onBack={leave} />
        <View style={st.missing}>
          <WsNote
            tone="danger"
            title={ws.failure ? errorLine(ws.failure) : t('ws.err.unknown')}
            action={
              <WsButton
                label={t('ws.state.refresh_resume')}
                variant="secondary"
                small
                onPress={ws.reload}
              />
            }
          />
        </View>
      </WsScreen>
    );
  if (!p) return null;

  const readOnly = offline || ws.cachedAt !== null;
  // T2-7a: the done reading the 3D room is drawn from (null until the room is read).
  const planReading = sceneReading(p);
  const cap = conceptCap(p, features);
  const notSetUp = notSetUpFlag(features) || refusal?.kind === 'not_set_up';
  const paused =
    (!!ai.status && (ai.status.paused || !ai.status.enabled)) || refusal?.kind === 'paused';
  const limitRefusal = refusal?.kind === 'limit' ? { resetAt: refusal.resetAt } : null;
  const lastFailed = !!newest && !isActiveRun(newest) && runView(newest) === 'failure';
  const gen = generateState({
    guest: false,
    hasPhoto: p.source_file_id !== null,
    online: !readOnly,
    running: active !== null,
    sending,
    notSetUp,
    paused,
    runElsewhere: refusal?.kind === 'run_in_progress',
    limit: limitRefusal,
    consentNeeded: needsConsent(ai.status) || refusal?.kind === 'consent',
    lastFailed,
    uses: p.uses,
    allowance: roomAllowance,
  });

  // AHS-P06.6: the guided photo design this is, and whether its newest pictures are a first step's.
  const photoFlow = photoToolsOn(features) ? (ws.draft.photo_flow ?? null) : null;
  const onFirstStep = isTwoPass(photoFlow) && newest !== null && newest.run_id === firstPassRun;

  async function doGenerate(regenerate: boolean, step?: FlowStep) {
    if (!p || sending) return;
    setSending(true);
    setRefusal(null);
    // Generate is the first step of a two-step design; Continue and Skip ask for the design.
    const flowStep =
      step ??
      (regenerate && !onFirstStep
        ? { kind: 'design' as const, fromVersionId: null }
        : generateStep(photoFlow, firstPass));
    lastStep.current = flowStep;
    const body = flowRequest(
      generateRequest(ws.draft, {
        cap,
        seedSupported: p.seed_supported,
        regenerate,
        budgetBand: room.bandForRequest,
      }),
      photoFlow,
      flowStep,
    );
    // A press whose answer was lost keeps its key, so pressing again gets the same run and never pays
    // for a second one; once a newer run is on the screen, a press is a new press.
    const seen = newest?.run_id ?? null;
    const key = lostPress.current?.seen === seen ? lostPress.current.key : uuidV4();
    const r = await ws.generate(body, key);
    lostPress.current = !r.ok && (r.status === 0 || r.status >= 500) ? { key, seen } : null;
    setSending(false);
    if (r.ok) {
      if (body.photo_pass) setFirstPassRun(r.data.run_id);
      setCompare(false);
      return;
    }
    if (r.aborted) return;
    const why = refusalOf(r);
    setRefusal(why);
    if (why.kind === 'consent') ai.reload();
  }

  // The held card has its own "Try again"; the bar under it keeps its usual name.
  const heldBar =
    gen.action === 'retry' && newest?.error_code === 'IMAGE_GATE_HELD'
      ? { ...gen, label: t('ws.gen.button') }
      : gen;

  const press = () => {
    if (gen.action === 'consent') {
      setRefusal(null);
      return ai.withConsent(() => void doGenerate(false));
    }
    if (gen.action === 'retry') return void doGenerate(true, lastStep.current ?? undefined);
    if (gen.action === 'generate') return ai.withConsent(() => void doGenerate(false));
  };

  const sel = resolveSelection(p, ws.selected);
  const sharingOn = featureState(features, 'sharing') === 'on';
  const exportsOn = featureState(features, 'design_exports') === 'on';
  const shopOn = featureState(features, 'mvx_ai_shop_look') === 'on';
  const recordsOn = aiRecordsOn(features);
  const saveShareOn = featureState(features, 'mvx_ai_save_share') === 'on';
  const conceptSelected = sel.kind === 'concept' ? sel : null;
  const shownVersion = sel.kind === 'version' ? sel.version : null;
  // AHS-P08.5: the photo tools on the phone (only while `ahs_photo_tools` is on): Continue from
  // this edits the picture on screen (a concept's own version, else the version shown), and a
  // swipe on the picture moves between the made ideas.
  const photoTools = photoToolsOn(features);
  const conceptVersionId = conceptSelected?.concept.version_id ?? null;
  const continueBase = conceptVersionId
    ? (p.versions.find((v) => v.id === conceptVersionId) ?? null)
    : shownVersion;
  const readyIdeas = photoTools
    ? stripItems(p).filter((i) => i.state === 'ready' && i.outputId !== null)
    : [];
  const swipeIdea =
    conceptSelected && readyIdeas.length > 1
      ? (dir: 1 | -1) => {
          const next = ideaStep(
            readyIdeas.map((i) => i.outputId),
            conceptSelected.outputId,
            dir,
          );
          const item = readyIdeas.find((i) => i.outputId === next);
          if (!item?.outputId) return;
          setCompare(false);
          ws.select({ kind: 'concept', runId: item.run.run_id, outputId: item.outputId });
        }
      : undefined;
  // ARD 09: the version "Change one part" works on (the original photo is a version too).
  const editTarget =
    shownVersion ??
    (sel.kind === 'original' ? p.versions.find((v) => v.kind === 'original') : null);
  // The chat's own question to mark a part works on the picture on screen, a concept included.
  const markTarget = continueBase ?? editTarget;
  const editPieces = edit.pieces(p);
  const objectsOn = featureOn(features, 'mvx_ai_object_edit') && p.edits_state !== 'off';
  const surfacesOn = featureOn(features, 'mvx_ai_surfaces') && p.edits_state !== 'off';
  // One of the two focused editors at a time; both fill the same places of the screen.
  const surfacesOpen = surfaceEdit.pieces(p);
  const objectPieces = objectEdit.pieces(p);
  const surfacePieces = surfacesOpen.open ? surfacesOpen : objectPieces;
  // ARD 10: the Chat tab, only while `chat_state` is on or not set up (absent or off: no tab).
  const chatShown = p.chat_state === 'on' || p.chat_state === 'not_set_up';
  // RR-5: chat first once there is a result (only while chat is on; otherwise Settings first).
  const refineFirst = chatFirst(p);
  // AI3-14: the Studio layout names the tabs Design, Tatva AI, Spec and Checks (Checks only while
  // its switch is on), with the project steps at the top of Design.
  const studioUx = studioUxOn(features);
  const checksOn = studioUx && featureOn(features, 'validation_records');
  const sheetTab =
    tabChoice === 'checks' && !checksOn
      ? 'settings'
      : (tabChoice ?? (refineFirst ? 'chat' : 'settings'));
  // RR-5: while chat is on, the Chat tab puts the composer in the sheet footer.
  const chatFooter = p.chat_state === 'on' && sheetTab === 'chat';
  const chatVersionId = conceptSelected?.concept.version_id ?? editTarget?.id ?? null;
  // RR-6: version names from labels the payload already carries ("Version 1: Calm Teak").
  const styleName = (slug: string) =>
    styleLoad.items.find((x) => x.slug === slug)?.display_name ?? null;
  const nameOf = (v: RedesignVersion) =>
    versionTitle(v, { versions: p.versions, runs: p.runs, edits: p.edits, styleName });
  const chatSelection =
    edit.drawn && edit.drawn.versionId === chatVersionId ? edit.drawn.selection : null;
  const chatTarget = { versionId: chatVersionId, selection: chatSelection };
  const last = chat.lastAssistant;
  const lastMade = last && last.id === madeTurn && !chat.sending ? chatAction(last, p) : null;
  const makeFailed = lastMade?.failed
    ? { returned: lastMade.returned, words: retryWords(chat.turns, last!.id, p) }
    : null;
  const seeVersion = (versionId: string) => {
    setCompare(false);
    ws.select({ kind: 'version', versionId });
  };
  const seeDesigns = () => {
    setCompare(false);
    ws.select(null);
  };
  // ARD 09: an AI edit compares with the version it was made from, else with the photo.
  const parentVersion =
    shownVersion?.kind === 'ai_edit' && shownVersion.source_version_id
      ? (p.versions.find((v) => v.id === shownVersion.source_version_id) ?? null)
      : null;

  const plainFailure = newest?.copied_reference
    ? REFERENCE_COPY.notCopied
    : allowanceOn && newest
      ? runFailureLine(newest)
      : null;
  const heldRun = newest && lastFailed && newest.error_code === 'IMAGE_GATE_HELD' ? newest : null;
  const failedPanel =
    // A change asked for in the conversation says so itself, once, with its own way on.
    makeFailed && !heldRun ? null : newest && lastFailed && ws.selected === null && plainFailure ? (
      <View accessible style={st.panel} accessibilityRole="alert" testID="ws-failure">
        <WsText variant="body">{plainFailure}</WsText>
      </View>
    ) : newest && lastFailed && ws.selected === null ? (
      <View style={st.panel} accessibilityRole="alert" testID="ws-failure">
        <WsText variant="body">{t('ws.state.failure_concepts')}</WsText>
        {newest.use_returned ? (
          <WsText variant="small" tone="secondary">
            {t('ws.state.failure_returned')}
          </WsText>
        ) : null}
        <WsText variant="small" tone="secondary">
          {runErrorLine(newest)}
        </WsText>
      </View>
    ) : null;
  // RR-4: the success words only once a concept picture is stored (it has a file id).
  const finishedHere = newest && watched.includes(newest.run_id) && successShown(newest);
  const overlay = (controls: { openFull: () => void }) =>
    active ? (
      <StageIndicator
        run={active}
        {...(allowanceOn
          ? {
              progress: {
                typicalSeconds,
                onCancel: () => ws.cancelGeneration(active.run_id).then((r) => r.ok),
              },
            }
          : {})}
        note={
          openedRunning === active.run_id && !startedRuns.has(active.run_id)
            ? t('ws.state.reopened_running')
            : null
        }
      />
    ) : sending ? (
      <StageStarting />
    ) : heldRun && ws.selected === null ? (
      <HeldDesignCard
        run={heldRun}
        disabled={gen.disabled || gen.action === 'none'}
        onTryAgain={moreLike}
        onChangeStays={() => {
          setSheetTab('settings');
          setStaysAsked((n) => n + 1);
          controls.openFull();
        }}
      />
    ) : failedPanel ? (
      failedPanel
    ) : finishedHere && newest ? (
      // The good news steps aside: the pictures themselves are what the person came to see.
      <Passing key={newest.run_id}>
        <StageIndicator run={newest} />
      </Passing>
    ) : notSetUp && !sel.image?.ai ? (
      <NotSetUp need="ai_key" />
    ) : null;

  // RR-3: the reading and the approximate room sit inside "More options"; a refused photo still
  // shows its note in the open, because the member must choose another photo.
  const readingRefused = workspaceReadingState(p.reading) === 'refused';
  // T2-4: a finished v3 reading leaves "More options" and shows in the open as "What Tatva
  // understands", with the open questions under it.
  const readingState = workspaceReadingState(p.reading);
  const readingUnderstood =
    !!p.reading?.v3 && (readingState === 'done' || readingState === 'partly_read');
  const readingPanel = (
    <ReadingPanel
      reading={p.reading}
      hasPhoto={!!p.source_photo_set_id || !!p.source_file_id}
      notSetUp={reading.notSetUp}
      offline={readOnly}
      busy={reading.busy}
      onRetry={reading.retry}
      onCancel={reading.cancel}
      onEdit={reading.edit}
      onChooseAnother={() => router.push({ pathname: '/ai/workspace', params: { new: '1' } })}
    />
  );

  const limitAt =
    limitRefusal?.resetAt ?? (p.uses.remaining === 0 ? (p.uses.reset_at ?? null) : undefined);

  /**
   * ARD 06 (21b): "Improve" the describe box words. A 403 consent answer opens the consent sheet
   * and asks once more after "Agree and continue"; closing the sheet stops quietly. Any other
   * failure leaves the words as they were (the panel says `ws.describe.improve_error`).
   */
  const improve: ImproveFn = async (prompt, signal) => {
    const ask = () => workspaceApi.promptAssist(p.id, { prompt }, { signal });
    let r = await ask();
    if (!r.ok && r.code === 'AI_CONSENT_REQUIRED') {
      const agreed = await new Promise<boolean>((resolve) =>
        ai.askConsent(
          () => resolve(true),
          () => resolve(false),
        ),
      );
      if (!agreed) return { ok: false, quiet: true };
      r = await ask();
    }
    if (r.ok) return { ok: true, prompt: r.data.prompt };
    return { ok: false, quiet: !!r.aborted };
  };

  // RR-4: Save design is the existing Keep, sent once per press (no second call while waiting).
  async function keep(outputId: string) {
    if (keeping) return;
    setKeeping(true);
    const r = await ws.keep(outputId);
    setKeeping(false);
    if (r.ok) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setNote(r.ok ? null : refusalOf(r).text);
  }

  // RR-4: "More like this" is the Generate path with a new design asked for (`regenerate`, as Try
  // again), the same saved choices and a new press id; it uses one use and only runs on a press.
  const moreLike = () => {
    if (gen.action === 'none' || gen.action === 'sign_in') return;
    setRefusal(null);
    ai.withConsent(() => void doGenerate(true));
  };

  // T2 lock elements: "Redesign the rest", the Generate path on the locked route (a new design
  // asked for, as More like this). The lock route's 503 stays in the sheet: plain Generate works.
  async function sendKeeping(): Promise<LockRefusal | null> {
    if (!p) return null;
    setSending(true);
    setRefusal(null);
    const body = generateRequest(ws.draft, {
      cap,
      seedSupported: p.seed_supported,
      regenerate: true,
      budgetBand: room.bandForRequest,
    });
    const seen = newest?.run_id ?? null;
    const key = lostKeep.current?.seen === seen ? lostKeep.current.key : uuidV4();
    const r = await ws.generateKeeping(body, key);
    lostKeep.current = !r.ok && (r.status === 0 || r.status >= 500) ? { key, seen } : null;
    setSending(false);
    if (r.ok) {
      setCompare(false);
      setKeepFor(null);
      return null;
    }
    if (r.aborted) return null;
    const why = lockRefusalOf(r);
    if (why.kind === 'generate') {
      setRefusal(why.refusal);
      if (why.refusal.kind === 'consent') ai.reload();
    }
    return why;
  }
  // Consent is asked with the sheet closed (one modal at a time); a refusal then shows as a note.
  const redesignKeeping = (): Promise<LockRefusal | null> => {
    if (ai.status !== null && !needsConsent(ai.status)) return sendKeeping();
    setKeepFor(null);
    ai.withConsent(
      () =>
        void sendKeeping().then((why) => {
          if (why) setNote(why.text);
        }),
    );
    return Promise.resolve(null);
  };

  const savedLine = titleSaved
    ? t('ws.shell.title_saved')
    : ws.save === 'pending' || ws.save === 'saving'
      ? t('ws.shell.saving')
      : ws.save === 'saved'
        ? t('ws.shell.saved')
        : ws.save === 'failed'
          ? t('ws.shell.save_failed')
          : null;

  const saveTitle = async () => {
    const next = (title ?? '').trim();
    if (!next || next === p.title || next.length > 80 || /[<>]/.test(next)) {
      setTitle(p.title);
      return;
    }
    const r = await ws.setTitle(next);
    if (r.ok) setTitleSaved(true);
    else setTitle(p.title);
  };

  // ARD 13 (D-ARD-20): an image still being checked can be seen but not shared or downloaded.
  const review = reviewOf(p, {
    outputId: conceptSelected?.outputId ?? null,
    versionId: shownVersion?.id ?? null,
  });
  // RR-4: what the result row acts on, and which of its actions show.
  const target = resultTarget(p, {
    concept: conceptSelected?.concept ?? null,
    version: shownVersion,
  });
  const actions = resultActions({
    target,
    aiImage: !!sel.image?.ai,
    sharingOn,
    exportsOn,
    chatOn: p.chat_state === 'on',
  });
  const targetVersion = target?.version ?? null;
  // An edited look is made by its own run, not by an idea, so the page does not hold its picture's
  // id. PT-10 FR-1: Report asks the run for it, on the press.
  const reportEdited = async (version: RedesignVersion, runId: string) => {
    if (findingReport.current) return;
    findingReport.current = true;
    try {
      const made = await aiApi.run(runId);
      const output = made.outputs.find((o) => o.file_id === version.file_id);
      if (!output) throw new Error('no picture for this version');
      report.open(reportAiOutput(runId, output.id, `${p.title}, ${nameOf(version)}`));
    } catch {
      moodToast(t('ws.result.report_failed'));
    } finally {
      findingReport.current = false;
    }
  };
  const editedRun = target && !target.outputId ? (targetVersion?.run_id ?? null) : null;
  // The run that made this picture, for what is said about it (052).
  const targetRun =
    p.runs.find((r) => madeConcepts(r).some((c) => c.output_id === target?.outputId))?.run_id ??
    targetVersion?.run_id ??
    null;
  // Every way into changing one part of a picture opens the same editor ("Change one part" in More,
  // or the main row's "Continue from this" that stands in for it).
  const openEditor = (version: RedesignVersion) => {
    setCompare(false);
    if (objectsOn && version.made_with_ai) objectEdit.start(version);
    else edit.start(version);
  };
  const editEntry =
    editTarget && p.edits_state !== 'off' && !editPieces.open
      ? {
          notSetUp: p.edits_state === 'not_set_up',
          onEdit: () => {
            openEditor(editTarget);
          },
        }
      : undefined;
  // AI-08 (`mvx_ai_results`): the Refine line under the picture, where the chat is on.
  const variationsOn = resultsOn && featureState(features, 'redesign_variations') === 'on';
  const lookVersion = variationsOn && sel.image?.ai && review !== 'held' ? targetVersion : null;
  // AI-08: one chat box on the result screen (the sheet's composer); "Another look" asks first.
  const lookEnded =
    newest && lastFailed && newest.run_id === lookRun
      ? [
          plainFailure ?? runErrorLine(newest),
          !plainFailure && newest.use_returned ? t('ws.state.failure_returned') : null,
        ]
          .filter(Boolean)
          .join(' ')
      : null;
  const inlineRefine =
    resultsOn && sel.image?.ai && lookVersion ? (
      <ResultsRefine
        anotherLook={{
          busy: looking,
          failed: lookFailed ? RESULTS_COPY.anotherLookFailed : lookEnded,
          disabled: readOnly || looking || active !== null,
          cost: proposalCost('generate', roomAllowance, p.uses.remaining ?? null),
          onPress: () =>
            ai.withConsent(() => {
              // One press at a time, whatever the taps: the ref is set before any await.
              if (lookPress.current !== null) return;
              const press =
                lookLost.current?.versionId === lookVersion.id ? lookLost.current.press : uuidV4();
              lookPress.current = press;
              setLooking(true);
              setLookFailed(false);
              setLookRun(null);
              void workspaceApi.variations(p.id, lookVersion.id, press).then((r) => {
                lookPress.current = null;
                lookLost.current =
                  !r.ok && (r.status === 0 || r.status >= 500)
                    ? { versionId: lookVersion.id, press }
                    : null;
                setLooking(false);
                if (r.ok) {
                  setLookRun(r.data.run_id);
                  ws.reload();
                } else setLookFailed(true);
              });
            }),
        }}
      />
    ) : null;
  // AI-08: the cost line on a chat proposal, from the server's allowance and uses.
  const chatCost = (kind: 'generate' | 'edit') =>
    kind === 'edit'
      ? proposalCost('edit', allowanceOf('room_edit'), p.edit_uses.remaining ?? null)
      : proposalCost('generate', roomAllowance, p.uses.remaining ?? null);
  const resultRow = (controls: { openFull: () => void }) =>
    editPieces.open || surfacePieces.open ? null : (
      <>
        <ResultActionRow
          actions={actions}
          readOnly={readOnly}
          review={review}
          saving={keeping}
          moreLike={{ disabled: gen.disabled, line: gen.line }}
          edit={editEntry}
          surfaces={
            surfacesOn && continueBase && sel.image?.ai
              ? {
                  disabled: readOnly || review === 'held',
                  onOpen: () => {
                    setCompare(false);
                    surfaceEdit.start(continueBase);
                    controls.openFull();
                  },
                }
              : undefined
          }
          onSave={() => {
            if (target?.outputId) void keep(target.outputId);
          }}
          onShare={() => {
            if (targetVersion) setSharing(targetVersion);
          }}
          onDownload={() => {
            if (targetVersion) setExporting(targetVersion.id);
          }}
          onRefine={() => {
            setSheetTab('chat');
            controls.openFull();
          }}
          onMoreLike={moreLike}
          photo={
            photoTools && sel.image?.ai
              ? {
                  notSetUp: p.edits_state === 'not_set_up',
                  onContinue:
                    continueBase && p.edits_state !== 'off'
                      ? () => {
                          openEditor(continueBase);
                        }
                      : null,
                }
              : undefined
          }
          onAll={p.versions.length > 0 ? () => setHistoryOpen(true) : undefined}
          keepParts={
            lockState.locks && sel.image?.ai && targetVersion?.made_with_ai
              ? {
                  kept: keptLine(lockState.locks, targetVersion.id),
                  disabled: readOnly || review !== undefined,
                  onOpen: () => setKeepFor(targetVersion.id),
                }
              : undefined
          }
          onDetails={
            sel.image?.ai && target?.outputId ? () => setDetailsFor(target.outputId) : undefined
          }
          filedIn={
            // INT-01 FR-5: the home project this design is filed in, and the way back to it.
            p.home_project_id ? <ProjectChip projectId={p.home_project_id} /> : undefined
          }
          useInProject={
            recordsOn && targetVersion?.made_with_ai && review !== 'held' ? (
              <UseInProject
                key={targetVersion.id}
                versionId={targetVersion.id}
                disabledReason={
                  readOnly ? AI_SELECTION_COPY.offline : review ? AI_SELECTION_COPY.checking : null
                }
              />
            ) : undefined
          }
          project={
            targetVersion && !recordsOn
              ? {
                  note: toProject.note,
                  onAdd: () =>
                    toProject.open({
                      kind: 'redesign_version',
                      redesign_version_id: targetVersion.id,
                      // The name the member sees here (the stored number also counts the photo).
                      title: `${p.title}, ${nameOf(targetVersion)}`.slice(0, 120),
                    }),
                }
              : undefined
          }
          findPros={
            targetVersion?.made_with_ai && featureOn(features, 'mvx_look_search')
              ? () =>
                  router.push({
                    pathname: '/discover/look',
                    params: { concept: targetVersion.id, picture: targetVersion.file_id },
                  })
              : undefined
          }
          report={
            sel.image?.ai && target?.outputId && targetRun
              ? {
                  onOpen: () =>
                    report.open(
                      reportAiOutput(
                        targetRun,
                        target.outputId!,
                        targetVersion ? `${p.title}, ${nameOf(targetVersion)}` : p.title,
                      ),
                    ),
                }
              : sel.image?.ai && targetVersion && editedRun
                ? { onOpen: () => void reportEdited(targetVersion, editedRun) }
                : undefined
          }
          shop={
            shopOn && sel.image?.ai && target?.outputId
              ? { onOpen: () => setShopFor(target.outputId) }
              : undefined
          }
          saveShare={
            saveShareOn && sel.image?.ai && (target?.outputId || targetVersion)
              ? { onOpen: () => setSaveShareOpen(true) }
              : undefined
          }
          board={
            sel.image?.ai && target?.outputId && targetRun
              ? {
                  onOpen: () =>
                    setBoardFor({
                      runId: targetRun,
                      outputId: target.outputId!,
                      kept: actions.save === 'saved',
                    }),
                }
              : undefined
          }
          moodboard={
            sel.image?.ai && target?.outputId
              ? { busy: makingBoard, onMake: () => makeMoodboard(target.outputId!) }
              : undefined
          }
          tools={
            sel.image?.ai && target && toolsOn(features).length > 0 ? (
              <PictureTools
                // Beside "Use in project", which is keyed by the version alone.
                key={`tools-${target.outputId ?? targetVersion?.id}`}
                pictureId={(target.outputId ?? targetVersion?.id)!}
                disabled={readOnly || review === 'held'}
                withConsent={ai.withConsent}
              />
            ) : undefined
          }
          plan3d={
            sel.image?.ai && target?.outputId && p.scene_state === 'on'
              ? {
                  disabled: !planReading,
                  hint: planReading ? undefined : t('ws.plan3d.read_first'),
                  onOpen: () => openPlan(target.outputId!),
                }
              : undefined
          }
        />
        {inlineRefine}
      </>
    );
  // AHS-P06.6: under the first step's pictures; gone once the design step has run.
  const firstStepReady = newest?.concepts.some((k) => k.version_id !== null) ?? false;
  const passBar =
    photoFlow && onFirstStep && !editPieces.open && (active !== null || firstStepReady) ? (
      <PassBar
        flow={photoFlow}
        running={active !== null || sending}
        versionId={
          conceptSelected?.run.run_id === firstPassRun ? conceptSelected.concept.version_id : null
        }
        disabled={readOnly || sending}
        onContinue={(fromVersionId) =>
          ai.withConsent(() => void doGenerate(false, { kind: 'design', fromVersionId }))
        }
        onSkip={() =>
          ai.withConsent(() => void doGenerate(false, { kind: 'design', fromVersionId: null }))
        }
      />
    ) : null;
  const compareButton =
    sel.image?.ai && p.source_file_id ? (
      <WsButton
        testID="ws-compare"
        label={compare ? t('ws.compare.close') : t('ws.canvas.compare')}
        accessibilityLabel={
          compare
            ? t('ws.compare.close')
            : parentVersion
              ? t('ws.edit.compare_previous')
              : t('ws.canvas.compare_original')
        }
        variant="tertiary"
        small
        onPress={() => setCompare((v) => !v)}
      />
    ) : null;
  // AI-11: thumbs up and down, in sight beside Compare.
  const corner =
    sel.image?.ai && target && targetRun && (target.outputId || targetVersion?.file_id) ? (
      <>
        <ResultThumbs
          runId={targetRun}
          outputId={target.outputId}
          fileId={targetVersion?.file_id ?? null}
          disabled={readOnly}
        />
        {compareButton}
      </>
    ) : (
      compareButton
    );

  return (
    <>
      <WorkspaceShell
        canvasShare={sel.image?.ai && !editPieces.open ? RESULT_CANVAS_SHARE : undefined}
        sheetRaiseKey={surfacesOpen.open ? null : objectPieces.raise}
        topBar={
          <WorkspaceTopBar
            onBack={() => (router.canGoBack() ? router.back() : router.replace('/ai/workspace'))}
            saved={savedLine}
            title={
              <TextInput
                testID="ws-title"
                accessibilityLabel={t('ws.shell.title_label')}
                value={title ?? p.title}
                maxLength={80}
                editable={!readOnly}
                onChangeText={(v) => {
                  setTitleSaved(false);
                  setTitle(v);
                }}
                onFocus={() => setNaming(true)}
                onBlur={() => setNaming(false)}
                onEndEditing={() => void saveTitle()}
                // At rest a long name shows its beginning: Android leaves the field at its end.
                selection={naming ? undefined : { start: 0, end: 0 }}
                style={st.titleInput}
              />
            }
          />
        }
        canvas={(controls) => (
          <>
            {previewsShown ? <ShowPicture key={previewsShown} /> : null}
            {editPieces.open || surfacePieces.canvas ? (
              <>
                <HoldPageStill />
                {surfacePieces.canvas ?? editPieces.canvas}
              </>
            ) : (
              <DesignCanvas
                // A held picture is never fetched: the reason stands where it would be.
                image={review === 'held' ? null : sel.image}
                beforeFileId={parentVersion?.file_id ?? p.source_file_id}
                compare={review === 'held' ? false : compare}
                corner={review === 'held' ? undefined : corner}
                photo={
                  photoTools ? { beforeIsOriginal: !parentVersion, onSwipe: swipeIdea } : undefined
                }
                overlay={surfacePieces.overlay ?? editPieces.overlay ?? overlay(controls)}
                empty={
                  <WsText variant="small" tone="secondary">
                    {t(review === 'held' ? 'ws.review.held' : 'ws.canvas.empty_body')}
                  </WsText>
                }
                below={
                  <ConceptStrip
                    looks={resultsOn}
                    project={p}
                    selectedOutputId={conceptSelected?.outputId ?? null}
                    onSelect={(item) => {
                      setCompare(false);
                      if (item.outputId)
                        ws.select({
                          kind: 'concept',
                          runId: item.run.run_id,
                          outputId: item.outputId,
                        });
                    }}
                  />
                }
              />
            )}
          </>
        )}
        strip={(controls) => (
          <>
            {passBar}
            {makeFailed ? (
              <WsNote
                testID="ws-make-failed"
                tone="danger"
                title={t('ws.chat.failed')}
                body={makeFailed.returned ? t('ws.chat.use_returned') : undefined}
                action={
                  makeFailed.words ? (
                    <WsButton
                      testID="ws-make-failed-again"
                      label={t('ws.chat.retry')}
                      variant="secondary"
                      small
                      disabled={chat.inputOff || chat.limited}
                      onPress={() => {
                        // The plan comes back in the conversation, for the same yes or no.
                        setSheetTab('chat');
                        controls.openFull();
                        void chat.submit(makeFailed.words!, chatTarget);
                      }}
                    />
                  ) : undefined
                }
              />
            ) : null}
            {photoFlow && p.runs.length === 0 ? (
              // Before the first press: what Generate will do, without opening the settings.
              <View style={st.flowLine} testID="ws-flow-line">
                <WsText variant="label">{FLOW_WORDS[photoFlow].name}</WsText>
                <WsText variant="small" tone="secondary">
                  {flowNextLine(photoFlow, firstPass)}
                </WsText>
              </View>
            ) : null}
            {newest?.held_count && madeConcepts(newest).length > 0 && !active ? (
              // Beside the pictures it is about: on the passing card or under Versions it was missed.
              <View
                testID="ws-part-held"
                accessibilityLiveRegion="polite"
                style={{ marginBottom: space[12] }}
              >
                <WsText variant="small" tone="secondary">
                  {partHeldLine(newest.held_count)}
                </WsText>
              </View>
            ) : null}
            {resultRow(controls)}
          </>
        )}
        notes={
          <>
            {/* RR-4: the version thumbnails sit below the result row; Change one part and All
                versions moved into the row's More. */}
            {/* While a picture is being edited it stays the picture shown: no other is picked. */}
            {editPieces.open || surfacePieces.open ? null : (
              <VersionList
                versions={p.versions}
                runs={p.runs}
                currentId={p.current_version_id}
                selectedId={chatVersionId}
                nameOf={nameOf}
                photoTools={photoTools}
                use={{ disabled: readOnly, run: ws.restore }}
                onView={(v) => {
                  setCompare(false);
                  ws.select(
                    v.kind === 'original'
                      ? { kind: 'original' }
                      : { kind: 'version', versionId: v.id },
                  );
                }}
              />
            )}
            {readOnly ? <WsNote title={t('ws.state.offline')} testID="ws-offline" /> : null}
            {ws.refresh === 'stopped' || ws.refresh === 'stalled' ? (
              <WsNote
                testID="ws-refresh-stopped"
                title={t('ws.state.refresh_stopped')}
                action={
                  <WsButton
                    label={t('ws.state.refresh_resume')}
                    variant="secondary"
                    small
                    onPress={ws.reload}
                  />
                }
              />
            ) : null}
            {paused && !active ? (
              <WsNote
                title={allowanceOn ? AI_FAILURE_COPY.paused : t('ws.state.paused')}
                {...(allowanceOn ? {} : { body: t('ws.state.paused_body') })}
                testID="ws-paused"
              />
            ) : null}
            {limitAt !== undefined && !active ? (
              <WsNote
                testID="ws-limit"
                title={
                  limitAt && allowanceOn && roomAllowance
                    ? limitLine(roomAllowance, shortDate(limitAt))
                    : limitAt
                      ? t('ws.state.limit', { date: shortDate(limitAt) })
                      : t('ws.err.ai_limit_reached_no_date')
                }
                body={t('ws.state.limit_body')}
                {...(allowanceOn
                  ? {
                      action: (
                        <WsButton
                          label={AI_USAGE_COPY.savedDesigns}
                          variant="secondary"
                          small
                          onPress={() => router.push('/ai/history')}
                        />
                      ),
                    }
                  : {})}
              />
            ) : null}
            {refusal?.kind === 'run_in_progress' ? (
              <WsNote
                testID="ws-run-elsewhere"
                title={t('ws.state.run_in_progress')}
                body={t('ws.state.run_in_progress_body')}
              />
            ) : null}
            {refusal?.kind === 'message' ? <WsNote tone="danger" title={refusal.text} /> : null}
            {newest?.description_dropped ? (
              <WsNote testID="ws-description-dropped" title={t('ws.describe.not_used')} />
            ) : null}
            {note ? <WsNote title={note} /> : null}
          </>
        }
        settings={({ openFull, rest }) =>
          surfacePieces.open ? (
            surfacePieces.settings(openFull)
          ) : editPieces.open ? (
            editPieces.settings(openFull)
          ) : (
            <>
              {chatShown || spec.on || checksOn ? (
                <View style={st.tabs}>
                  <WsSegmented
                    label={t('ws.shell.context')}
                    options={[
                      {
                        value: 'settings' as const,
                        label: studioUx ? STUDIO_UX.tabDesign : t('ws.shell.settings'),
                      },
                      ...(chatShown
                        ? [
                            {
                              value: 'chat' as const,
                              label: studioUx ? STUDIO_UX.tabAssistant : t('ws.chat.title'),
                            },
                          ]
                        : []),
                      ...(spec.on ? [{ value: 'spec' as const, label: t('ws.spec.tab') }] : []),
                      ...(checksOn
                        ? [{ value: 'checks' as const, label: STUDIO_UX.tabChecks }]
                        : []),
                    ]}
                    value={sheetTab}
                    onChange={setSheetTab}
                  />
                </View>
              ) : null}
              {sheetTab === 'spec' && spec.on ? (
                <>
                  <SpecPanel projectId={p.id} spec={spec} offline={readOnly} />
                  {/* AI3-09: furniture specs (hidden while their switch is off). */}
                  <FurniturePanel projectId={p.id} offline={readOnly} />
                  {/* AI3-10: Tatva checks (hidden while their switch is off). AI3-14: in the
                      Studio layout the checks have their own tab. */}
                  {studioUx ? null : <ChecksPanel projectId={p.id} offline={readOnly} />}
                </>
              ) : null}
              {sheetTab === 'checks' && checksOn ? (
                <ChecksPanel projectId={p.id} offline={readOnly} />
              ) : null}
              {chatFooter ? (
                <ChatThread
                  chat={chat}
                  project={p}
                  target={chatTarget}
                  refine={refineFirst}
                  memory={memory}
                  costLine={chatCost}
                  // AI-08: after Make it the sheet comes down so the picture being made shows.
                  onMade={(turnId) => {
                    setMadeTurn(turnId);
                    rest();
                  }}
                  onMarkPart={
                    markTarget && p.edits_state !== 'off'
                      ? (words) => {
                          // The sheet comes down so the picture is there to draw on.
                          rest();
                          setCompare(false);
                          edit.start(markTarget, words);
                        }
                      : undefined
                  }
                  onSeeVersion={(id) => {
                    rest();
                    seeVersion(id);
                  }}
                  onSeeDesigns={() => {
                    rest();
                    seeDesigns();
                  }}
                  onSelect={(next) => {
                    setCompare(false);
                    ws.select(next);
                  }}
                />
              ) : chatShown && p.chat_state !== 'on' ? (
                // Not set up: today's one-piece chat. Kept mounted while the Settings tab shows,
                // so unsent words stay (while chat is on, the words live in `useChat` above).
                <View style={sheetTab === 'chat' ? null : st.hidden}>
                  <ChatPanel
                    project={p}
                    versionId={chatVersionId}
                    offline={readOnly}
                    selection={chatSelection}
                    send={ws.sendTurn}
                    confirm={ws.confirmTurn}
                    decline={ws.cancelTurn}
                    costLine={chatCost}
                    loadEarlier={ws.olderTurns}
                    askConsent={ai.askConsent}
                    onFocus={openFull}
                    onSeeVersion={(id) => {
                      rest();
                      seeVersion(id);
                    }}
                    onSeeDesigns={() => {
                      rest();
                      seeDesigns();
                    }}
                  />
                </View>
              ) : null}
              {(chatShown && sheetTab === 'chat') ||
              (sheetTab === 'spec' && spec.on) ||
              (sheetTab === 'checks' && checksOn) ? null : (
                <>
                  {studioUx ? (
                    <StudioSteps
                      steps={spineSteps(spineFacts(p, { spec: spec.on, checks: checksOn }))}
                      onStep={(id) => {
                        setCompare(false);
                        if (id === 'room') {
                          if (p.source_file_id) ws.select({ kind: 'original' });
                        } else if (id === 'designs') ws.select(null);
                        else if (id === 'saved') {
                          const saved = p.versions.filter((v) => v.kind !== 'original');
                          const current =
                            saved.find((v) => v.id === p.current_version_id) ?? saved.at(-1);
                          if (current) ws.select({ kind: 'version', versionId: current.id });
                        } else setSheetTab(id);
                      }}
                    />
                  ) : null}
                  {conceptSelected ? (
                    <>
                      {jobCaption(conceptSelected.run.job) ? (
                        <WsText variant="small" tone="secondary" testID="ws-job-caption">
                          {jobCaption(conceptSelected.run.job)}
                        </WsText>
                      ) : null}
                      <DesignStatusChip status={statuses.get(conceptSelected.concept.output_id)} />
                      <RoomVerdict check={conceptSelected.concept.checks?.preservation} />
                      <DesignChanges
                        outputId={conceptSelected.outputId}
                        n={conceptSelected.run.concepts.indexOf(conceptSelected.concept) + 1}
                        of={askedConcepts(conceptSelected.run)}
                        load={loadChanges}
                      />
                      <ConceptWhy concept={conceptSelected.concept} run={conceptSelected.run} />
                      {referencesOn ? <BasedOn project={p} run={conceptSelected.run} /> : null}
                    </>
                  ) : null}
                  {readingRefused ? readingPanel : null}
                  <SettingsPanel
                    staysAsked={staysAsked}
                    onStaysShown={staysSeen}
                    draft={ws.draft}
                    roomState={photoTools}
                    flow={
                      photoFlow
                        ? {
                            flow: photoFlow,
                            concepts: effectiveConcepts(ws.draft, cap),
                            firstPass,
                            onFirstPass: setFirstPass,
                          }
                        : null
                    }
                    onChange={(next) => {
                      setTitleSaved(false);
                      if (refusal?.kind === 'message') setRefusal(null);
                      ws.saveDraft(next);
                    }}
                    roomTypes={roomTypes}
                    styleLoad={styleLoad}
                    looks={looks}
                    cap={cap}
                    promptMax={p.limits.prompt_max_chars}
                    seedShown={p.seed_supported}
                    disabled={readOnly}
                    onPromptFocus={openFull}
                    improve={p.prompt_assist && !readOnly ? improve : undefined}
                    readingDone={p.reading?.status === 'done'}
                    memory={{
                      preferences: p.settings.preferences,
                      onChange: (prefs) =>
                        void ws.setPreferences(prefs).then((r) => {
                          setNote(r.ok ? null : refusalOf(r).text);
                        }),
                    }}
                    vastu={p.vastu}
                    vastuFacing={room.facing}
                    // Shown only once the room options route answered, so an older server
                    // never gets a budget it would refuse.
                    budget={room.options ? { value: room.band, onChange: room.setBand } : undefined}
                    reading={p.reading}
                    understanding={readingUnderstood ? readingPanel : undefined}
                    more={
                      <>
                        {readingRefused || readingUnderstood ? null : readingPanel}
                        <ApproximateRoomEntry
                          project={p}
                          offline={readOnly}
                          create={ws.createScene}
                        />
                      </>
                    }
                    references={
                      p.references_state !== 'off' ? (
                        <ReferenceSection
                          project={p}
                          offline={readOnly}
                          withConsent={ai.withConsent}
                          addReference={ws.addReference}
                          patchReference={ws.patchReference}
                          removeReference={ws.removeReference}
                          references07={referencesOn}
                        />
                      ) : undefined
                    }
                    photo={
                      p.source_file_id ? (
                        <View style={st.photoRow}>
                          <PrivateImage
                            fileId={p.source_file_id}
                            variant="thumb"
                            style={st.thumb}
                            label={t('ws.photo.alt')}
                          />
                          <WsText variant="caption" tone="secondary">
                            {t('ws.photo.ready')}
                          </WsText>
                        </View>
                      ) : (
                        <WsText variant="small" tone="secondary">
                          {t('ws.gen.need_photo')}
                        </WsText>
                      )
                    }
                  />
                </>
              )}
            </>
          )
        }
        generate={({ openFull, rest }) =>
          surfacePieces.open ? (
            surfacePieces.footer
          ) : editPieces.open ? (
            editPieces.footer(openFull)
          ) : chatFooter ? (
            <ChatComposer
              chat={chat}
              target={chatTarget}
              onFocus={openFull}
              placeholder={refineFirst ? t('ws.chat.refine_placeholder') : undefined}
            />
          ) : (
            <GenerateBar
              state={heldBar}
              onPress={() => {
                rest();
                press();
              }}
              wordsOnly={newest?.references_as_words}
              changePhoto={
                photoTools
                  ? {
                      disabled: readOnly,
                      // There is no route that swaps a design's photo: a new photo starts a new
                      // design, and this one stays in Your designs.
                      onPress: () =>
                        router.push({
                          pathname: '/ai/workspace',
                          params: { new: '1', ...(photoFlow ? { flow: photoFlow } : {}) },
                        }),
                    }
                  : undefined
              }
            />
          )
        }
        footerAvoidsKeyboard={chatFooter && !editPieces.open && !surfacePieces.open}
        sheetFollowsEnd={chatFooter && !surfacePieces.open}
        sheetFollowKey={p.turns.findLast((turn) => turn.role === 'member')?.id}
      />
      {sharingOn ? (
        <RedesignShareSheet
          projectId={p.id}
          projectTitle={p.title}
          version={sharing}
          versions={p.versions}
          onClose={() => setSharing(null)}
          shortLinks={saveShareOn}
        />
      ) : null}
      {toProject.sheet}
      {exportsOn ? (
        <RedesignExportSheet
          versionId={exporting}
          kind="image"
          onClose={() => setExporting(null)}
        />
      ) : null}
      {boardFor ? (
        <SendToBoardSheet
          runId={boardFor.runId}
          outputId={boardFor.outputId}
          offline={readOnly}
          onKeep={boardFor.kept ? undefined : async () => (await ws.keep(boardFor.outputId)).ok}
          onClose={() => setBoardFor(null)}
          onSent={(b) => {
            setBoardFor(null);
            moodToast(t('ws.board.sent', { name: b.name }), {
              label: t('ws.board.see'),
              onPress: () => router.push({ pathname: '/boards/[id]', params: { id: b.id } }),
            });
          }}
        />
      ) : null}
      {shopFor ? (
        <ShopTheLookSheet
          key={shopFor}
          load={loadShop}
          cacheKey={`shop:${projectId}:${shopFor}`}
          roomType={p.settings.room_type}
          homeId={p.home_project_id ?? null}
          picture={shopPicture(p, shopFor)}
          onClose={() => setShopFor(null)}
          onOpenProduct={(id) => {
            // Close the sheet first so the product page never opens under a modal.
            setShopFor(null);
            router.push({ pathname: '/products/[id]', params: { id } });
          }}
        />
      ) : null}
      <Dialog
        visible={removing !== null}
        title={SAVE_SHARE_COPY.removeTitle}
        body={SAVE_SHARE_COPY.removeBody}
        confirmLabel={SAVE_SHARE_COPY.removeYes}
        cancelLabel={SAVE_SHARE_COPY.removeNo}
        destructive
        submitting={removeBusy}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing || removeBusy) return;
          setRemoveBusy(true);
          void ws.removeVersion(removing).then((r) => {
            setRemoveBusy(false);
            setRemoving(null);
            if (r.ok) moodToast(SAVE_SHARE_COPY.removed);
            else if (!r.aborted)
              moodToast(
                r.code === 'INVALID_STATE'
                  ? removeRefusal(r.details)
                  : SAVE_SHARE_COPY.removeFailed,
              );
          });
        }}
      />
      {saveShareOpen && target && (target.outputId || targetVersion) ? (
        <SaveShareSheet
          rows={saveShareRows({
            saved: actions.save === 'saved',
            onKeep: actions.save === 'save' ? () => void keep(target.outputId!) : null,
            onProject: targetVersion
              ? () => {
                  setSaveShareOpen(false);
                  toProject.open({
                    kind: 'redesign_version',
                    redesign_version_id: targetVersion.id,
                    title: `${p.title}, ${nameOf(targetVersion)}`.slice(0, 120),
                  });
                }
              : null,
            onShare:
              actions.share && targetVersion
                ? () => {
                    setSaveShareOpen(false);
                    setSharing(targetVersion);
                  }
                : null,
            onDownload:
              actions.download && targetVersion
                ? () => {
                    setSaveShareOpen(false);
                    setExporting(targetVersion.id);
                  }
                : null,
            onMoodboard: target.outputId
              ? () => {
                  setSaveShareOpen(false);
                  makeMoodboard(target.outputId!);
                }
              : null,
            onAsk:
              targetVersion && featureOn(features, 'mvx_look_search')
                ? () => {
                    setSaveShareOpen(false);
                    router.push({
                      pathname: '/discover/look',
                      params: { concept: targetVersion.id },
                    });
                  }
                : null,
            onPublish:
              targetVersion &&
              featureOn(features, 'mvx_publish_v2') &&
              featureOn(features, 'mvx_member_publish')
                ? () => {
                    setSaveShareOpen(false);
                    router.push({
                      pathname: '/ai/publish/[id]',
                      params: { id: targetVersion.id, project: p.id },
                    });
                  }
                : null,
            onRemove:
              targetVersion && targetVersion.kind !== 'original'
                ? () => {
                    setSaveShareOpen(false);
                    setRemoving(targetVersion.id);
                  }
                : null,
            checking: review !== undefined,
            readOnly,
          })}
          project={
            recordsOn && targetVersion ? (
              <UseInProject
                key={targetVersion.id}
                versionId={targetVersion.id}
                asConcept
                disabledReason={
                  readOnly
                    ? AI_SELECTION_COPY.offline
                    : review !== undefined
                      ? AI_SELECTION_COPY.checking
                      : null
                }
              />
            ) : undefined
          }
          checking={review === 'checking'}
          offline={readOnly}
          pictureDate={targetVersion?.created_at ?? null}
          onClose={() => setSaveShareOpen(false)}
        />
      ) : null}
      {detailsFor ? (
        <DesignDetailsSheet
          visible
          onClose={() => setDetailsFor(null)}
          load={loadDetails}
          loadProducts={loadSimilar}
          status={statuses.get(detailsFor) ?? null}
          onOpenProduct={(id) => {
            // Close the sheet first so the product page never opens under a modal.
            setDetailsFor(null);
            router.push({ pathname: '/products/[id]', params: { id } });
          }}
        />
      ) : null}
      {report.sheet}
      {planFor && planReading ? (
        <BottomSheet
          visible
          onClose={() => setPlanFor(null)}
          title={t('ws.plan3d.title')}
          tabletPanel
        >
          {planFor.ready ? (
            <ApproximateRoomSheet
              reading={planReading}
              versionId={sceneVersionId(p)}
              roomGuess={planReading.room_type_guess}
              offline={readOnly}
              create={ws.createScene}
              onOpenDesigner={(id) => {
                setPlanFor(null);
                router.push(`/design/${id}`);
              }}
              sourceOutputId={planFor.outputId}
              initialSizes={planFor.sizes}
              initialOnSite={planFor.onSite}
              loadCheck={(designId) => workspaceApi.sceneCheck(projectId, designId)}
              onLeave={() => setPlanFor(null)}
            />
          ) : (
            <WsText variant="small" tone="secondary" testID="plan3d-loading">
              {t('ws.plan3d.loading')}
            </WsText>
          )}
        </BottomSheet>
      ) : null}
      <BottomSheet
        visible={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title={t('ws.versions.title')}
        tabletPanel
      >
        <VersionHistory
          versions={p.versions}
          currentId={p.current_version_id}
          selectedId={chatVersionId}
          nameOf={nameOf}
          readOnly={readOnly}
          onView={(v) => {
            setCompare(false);
            ws.select(
              v.kind === 'original' ? { kind: 'original' } : { kind: 'version', versionId: v.id },
            );
          }}
          restore={ws.restore}
          branch={ws.branch}
          rename={ws.rename}
          {...(resultsOn ? { results: { runs: p.runs, keep: ws.keep } } : {})}
        />
      </BottomSheet>
      {keepFor ? (
        <KeepPartsSheet
          key={keepFor}
          visible
          onClose={() => setKeepFor(null)}
          versionId={keepFor}
          locks={lockState.locks}
          readOnly={readOnly}
          save={lockState.save}
          redesign={{ disabled: gen.disabled, line: gen.line, run: redesignKeeping }}
        />
      ) : null}
      <AIConsentSheet {...ai.sheet} />
    </>
  );
}

// ---- selection -----------------------------------------------------------------------------------

type Resolved =
  | {
      kind: 'concept';
      image: CanvasImage;
      outputId: string;
      kept: boolean;
      label: string;
      concept: WorkspaceConcept;
      run: WorkspaceRun;
    }
  | { kind: 'version'; image: CanvasImage; version: RedesignVersion }
  | { kind: 'original'; image: CanvasImage | null };

/** What the canvas shows: the explicit choice if it still exists, else the newest result, else the photo. */
export function resolveSelection(p: WorkspaceProject, picked: Selection | null): Resolved {
  const s: Selection | null = picked ?? designInUse(p);
  const name = (v: RedesignVersion) =>
    versionTitle(v, { versions: p.versions, runs: p.runs, edits: p.edits });
  const original: Resolved = {
    kind: 'original',
    image: p.source_file_id
      ? { fileId: p.source_file_id, label: t('ws.canvas.original'), ai: false }
      : null,
  };
  const concept = (runId: string | null, outputId: string | null): Resolved | null => {
    for (const run of p.runs) {
      if (runId && run.run_id !== runId) continue;
      const made = madeConcepts(run);
      const cpt = outputId ? made.find((x) => x.output_id === outputId) : made[0];
      if (cpt?.file_id) {
        const n = run.concepts.indexOf(cpt) + 1;
        const named = cpt.concept_label
          ? t('ws.concepts.item_named', { n, name: cpt.concept_label })
          : t('ws.concepts.item', { n });
        // AI-04: the result says which job made it.
        const caption = jobCaption(run.job);
        const label = caption ? `${named}, ${caption}` : named;
        return {
          kind: 'concept',
          image: { fileId: cpt.file_id, label: `${label}. ${t('ws.canvas.ai_mark')}`, ai: true },
          outputId: cpt.output_id,
          kept: cpt.kept,
          label,
          concept: cpt,
          run,
        };
      }
      if (runId) return null;
    }
    return null;
  };
  const version = (v: RedesignVersion | undefined): Resolved | null =>
    v
      ? {
          kind: 'version',
          version: v,
          image: {
            fileId: v.file_id,
            label: v.made_with_ai ? `${name(v)}. ${t('ws.canvas.ai_mark')}` : name(v),
            ai: v.made_with_ai,
            ...(v.kind === 'ai_edit' ? { chip: t('ws.canvas.ai_edit_chip') } : {}),
          },
        }
      : null;
  if (s?.kind === 'concept') {
    const r = concept(s.runId, s.outputId);
    if (r) return r;
  }
  if (s?.kind === 'version') {
    const r = version(p.versions.find((v) => v.id === s.versionId));
    if (r) return r;
  }
  if (s?.kind === 'original') return original;
  const newest = newestRunOf(p);
  if (newest && madeConcepts(newest).length > 0) {
    const r = concept(newest.run_id, null);
    if (r) return r;
  }
  const current = p.versions.find((v) => v.id === p.current_version_id);
  if (current && current.kind !== 'original') return version(current)!;
  return original;
}

const st = StyleSheet.create({
  flowLine: { gap: space[4], paddingVertical: space[8] },
  screen: { flex: 1, backgroundColor: c.bgPage },
  homeHead: { gap: space[12], paddingBottom: space[12] },
  homeList: { paddingHorizontal: space[16], paddingBottom: space[24], gap: space[8] },
  emptyHome: { gap: space[8], paddingVertical: space[16] },
  projectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: size.row,
    borderBottomWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
  projectMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingVertical: space[8],
  },
  projectText: { flex: 1, gap: space[2] },
  thumb: {
    width: space[64],
    height: space[48],
    borderRadius: radius.img,
    backgroundColor: c.bgSunken,
  },
  more: { width: size.touch, height: size.touch, alignItems: 'center', justifyContent: 'center' },
  field: {
    ...typography.body,
    color: c.textPrimary,
    minHeight: size.field,
    paddingHorizontal: space[12],
    borderRadius: radius.field,
    borderWidth: size.hairline,
    borderColor: c.borderControl,
  },
  missing: { flex: 1, padding: space[16], gap: space[12] },
  panel: {
    gap: space[4],
    padding: space[12],
    borderRadius: radius.tile,
    backgroundColor: c.surfaceCard,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
  titleInput: {
    ...typography.title3,
    color: c.textPrimary,
    minHeight: size.touch,
    paddingVertical: space[4],
  },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  tabs: { paddingBottom: space[12] },
  hidden: { display: 'none' },
});
