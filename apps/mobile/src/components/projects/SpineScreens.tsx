import type {
  HomeProjectSummary,
  ProjectCard,
  ProjectAsset,
  ProjectAssetKind,
  ProjectMemberList,
  SpineProject,
} from '@tatva/contracts';
import { router, useFocusEffect } from 'expo-router';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { featureOn, useFeatureSnapshot } from '@/lib/features';
import { JOURNEY_PATHS } from '@/lib/journey-links';
import {
  assetMeta,
  assetRoute,
  KIND_ICON,
  KIND_LABEL,
  kindsWithItems,
  planCreateOn,
  ROLE_LABEL,
  SPINE_COPY,
  spineApi,
  spineQuery,
  type SpineFilters,
} from '@/lib/project-spine';
import { projectItemHref } from '@/lib/project-routes';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { FilterChip, ListRow } from '../Display';
import { EmptyState } from '../EmptyState';
import { IconButton } from '../IconButton';
import { PushedScreen } from '../PushedScreen';
import { ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { Dialog } from '../Overlays';
import { InvitePerson } from './InvitePerson';
import { JOURNEY_APP, JourneyCard } from './JourneyCard';
import { useNewProject } from './NewProjectSheet';
import { ProjectLead, ProjectRow } from './ProjectEntry';
import { isPicture, ProjectPictures } from './ProjectPictures';
import { ProjectCover, useToken } from './ProjectThumb';
import { ProjectMenuButton, useProjectActions } from './ProjectActions';
import { useLocale } from '@/lib/i18n';

type Load<T> =
  { kind: 'loading' } | { kind: 'ready'; data: T } | { kind: 'gone' } | { kind: 'failed' };

/**
 * What is saved: pictures as pictures, and under them plans, boards and the rest as rows with the
 * kind's icon. Each says where it came from or "Made with Tatva AI". No placeholder action.
 */
function AssetRows({
  assets,
  toPlan = false,
  canEdit = false,
}: {
  assets: ProjectAsset[];
  /** Someone who may take a thing off the project: each row then leads to its own page too. */
  canEdit?: boolean;
  /** SMC-26: a canvas row also offers "Convert to plan" (the canvas's own "Plan this" panel). */
  toPlan?: boolean;
}) {
  const pictures = assets.filter(isPicture);
  return (
    <View style={styles.assets} testID="asset-rows">
      {pictures.length ? <ProjectPictures assets={pictures} idPrefix="asset-" /> : null}
      <View>
        {assets
          .filter((a) => !isPicture(a))
          .map((a) => {
            const to = assetRoute(a);
            const canvas = toPlan && a.kind === 'canvas_document' && a.available ? a.ref_id : null;
            const line = (
              <ListRow
                key={a.id}
                icon={KIND_ICON[a.kind]}
                title={a.title}
                supporting={assetMeta(a)}
                onPress={to ? () => router.push(to) : undefined}
                testID={`asset-${a.id}`}
              />
            );
            const row = canEdit ? (
              <View key={a.id} style={styles.assetRow}>
                <View style={styles.assetLine}>{line}</View>
                <IconButton
                  icon="more"
                  label={SPINE_COPY.itemOptions(a.title)}
                  onPress={() => router.push(projectItemHref(a.id, a.project_id))}
                />
              </View>
            ) : (
              line
            );
            if (!canvas) return row;
            return (
              <View key={a.id}>
                {row}
                <Button
                  label={JOURNEY_APP.toPlan}
                  accessibilityLabel={`${JOURNEY_APP.toPlan}: ${a.title}`}
                  variant="tertiary"
                  size="md"
                  fullWidth={false}
                  onPress={() => router.push(JOURNEY_PATHS.canvasToPlan(canvas))}
                  testID={`to-plan-${a.id}`}
                />
              </View>
            );
          })}
      </View>
    </View>
  );
}

function KindChips({
  counts,
  current,
  onPick,
}: {
  counts: Partial<Record<ProjectAssetKind, number>>;
  current?: ProjectAssetKind;
  onPick: (k?: ProjectAssetKind) => void;
}) {
  const kinds = kindsWithItems(counts);
  if (kinds.length < 2 && !current) return null;
  const total = Object.values(counts).reduce((a, n) => a + (n ?? 0), 0);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.chips}
    >
      <FilterChip
        label={SPINE_COPY.all(total)}
        selected={!current}
        single
        onPress={() => onPick(undefined)}
      />
      {kinds.map((k) => (
        <FilterChip
          key={k}
          label={`${KIND_LABEL[k]} (${counts[k]})`}
          selected={current === k}
          single
          onPress={() => onPick(k)}
        />
      ))}
    </ScrollView>
  );
}

/** Every page of the member's own projects (the list caps a page at 50), keyed by id. */
async function loadOwn(): Promise<Map<string, HomeProjectSummary>> {
  const out = new Map<string, HomeProjectSummary>();
  let cursor: string | undefined;
  do {
    const r = await spineApi.ownList(cursor);
    for (const p of r.items) out.set(p.id, p);
    cursor = r.next_cursor ?? undefined;
  } while (cursor);
  return out;
}

/** A project row with, when the member owns it, its "..." menu beside it (018). */
function ManagedRow({
  mine,
  onMenu,
  children,
}: {
  mine: HomeProjectSummary | undefined;
  onMenu: (p: HomeProjectSummary) => void;
  children: ReactNode;
}) {
  if (!mine) return <>{children}</>;
  return (
    <View style={styles.managed}>
      <View style={styles.flex}>{children}</View>
      <ProjectMenuButton name={mine.name} onPress={() => onMenu(mine)} />
    </View>
  );
}

/** HP-01: the member's projects and open invitations (no project name until accepted). */
export function SpineProjectsScreen({
  frame,
  refreshKey = 0,
}: {
  /** SMC-16: the Projects tab draws the list in its own root frame; alone it is a pushed screen. */
  frame?: (parts: { body: ReactNode; onNew?: () => void }) => ReactNode;
  /** A new value reads the list again, keeping what is shown until it answers. */
  refreshKey?: number;
} = {}) {
  useLocale();
  const [state, setState] = useState<Load<SpineProject[]>>({ kind: 'loading' });
  const [cards, setCards] = useState<ReadonlyMap<string, ProjectCard>>(new Map());
  const [tick, setTick] = useState(0);
  const features = useFeatureSnapshot();
  const token = useToken();
  const canCreate = planCreateOn(features);
  const newProject = useNewProject(() => setTick((n) => n + 1));
  // 018/021 (P2.2): the member's own projects with plan counts, archived included. The routes are
  // owner only and behind the same switch as "New project", so nothing is fetched while it is off;
  // if this list fails the screen still works, just without the row menus and archived section.
  const [ownLoaded, setOwn] = useState<Map<string, HomeProjectSummary> | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const actions = useProjectActions(() => setTick((n) => n + 1));
  useEffect(() => {
    let live = true;
    spineApi.projects().then(
      (r) => {
        if (!live) return;
        setState({ kind: 'ready', data: r.data });
        // Rooms and next steps join the rows when they come; without them the list still works.
        if (r.data.some((p) => !p.invite_id))
          spineApi.cards().then(
            (c) => live && setCards(c),
            () => undefined,
          );
      },
      () => live && setState({ kind: 'failed' }),
    );
    if (canCreate)
      loadOwn().then(
        (m) => live && setOwn(m),
        () => live && setOwn(null),
      );
    return () => {
      live = false;
    };
  }, [tick, canCreate, refreshKey]);
  // With the switch off nothing was fetched, so a list from before it went off is not shown.
  const own = canCreate ? ownLoaded : null;
  const archived = own ? [...own.values()].filter((p) => p.archived) : [];
  const invites = state.kind === 'ready' ? state.data.filter((p) => p.invite_id) : [];
  // The home last worked on leads; the rest follow, newest first.
  const homes =
    state.kind === 'ready'
      ? state.data
          .filter((p) => !p.invite_id)
          .sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at))
      : [];
  const menuFor = (p: SpineProject) => {
    const mine = p.role === 'owner' ? own?.get(p.id) : undefined;
    return mine ? (
      <ProjectMenuButton name={mine.name} onPress={() => actions.openMenu(mine)} />
    ) : undefined;
  };
  const answer = (id: string, accept: boolean) =>
    spineApi.answer(id, accept).then(
      () => setTick((n) => n + 1),
      () => setTick((n) => n + 1),
    );
  const body = (
    <>
      {canCreate ? newProject.sheet : null}
      {state.kind === 'loading' ? <Skeleton lines={4} /> : null}
      {state.kind === 'failed' || state.kind === 'gone' ? (
        <ErrorState
          title="Could not load your projects"
          message="Check your connection and try again."
          onRetry={() => setTick((n) => n + 1)}
        />
      ) : null}
      {state.kind === 'ready' && state.data.length === 0 ? (
        <EmptyState
          icon="project"
          title={SPINE_COPY.emptyProjects}
          body={SPINE_COPY.emptyProjectsBody}
          action={
            canCreate ? (
              <Button
                label={SPINE_COPY.newProject}
                icon="add"
                onPress={newProject.open}
                testID="projects-empty-new"
              />
            ) : undefined
          }
        />
      ) : null}
      {invites.map((p, i) => (
        <View key={p.id} style={styles.invite} testID="project-invite">
          <Text variant="title2" accessibilityRole="header">
            {SPINE_COPY.invited(p.owner_first_name)}
          </Text>
          <Text variant="small" tone="secondary">
            {ROLE_LABEL[p.role]}
          </Text>
          <View style={styles.chips}>
            <Button
              label={SPINE_COPY.accept}
              size="md"
              variant={i === 0 ? 'primary' : 'secondary'}
              onPress={() => void answer(p.invite_id!, true)}
            />
            <Button
              label={SPINE_COPY.decline}
              size="md"
              variant="tertiary"
              onPress={() => void answer(p.invite_id!, false)}
            />
          </View>
        </View>
      ))}
      {homes[0] ? (
        <ProjectLead
          key={homes[0].id}
          project={homes[0]}
          card={cards.get(homes[0].id)}
          token={token}
          menu={menuFor(homes[0])}
          nextOn={featureOn(features, 'mvx_home_next_step')}
          quiet={invites.length > 0}
          stamp={`${tick}:${refreshKey}`}
        />
      ) : null}
      {homes.length > 1 ? (
        <View testID="more-projects">
          <Text variant="title2" accessibilityRole="header" style={styles.more}>
            {SPINE_COPY.moreProjects}
          </Text>
          {homes.slice(1).map((p) => (
            <ProjectRow
              key={p.id}
              project={p}
              card={cards.get(p.id)}
              token={token}
              menu={menuFor(p)}
            />
          ))}
        </View>
      ) : null}
      {state.kind === 'ready' && archived.length ? (
        <View testID="archived-projects">
          <ListRow
            icon="archive"
            title={SPINE_COPY.archivedProjects}
            value={String(archived.length)}
            expanded={showArchived}
            onPress={() => setShowArchived((s) => !s)}
            testID="archived-toggle"
          />
          {/* Archived projects do not open: the project screen reads `/me/projects`, which
              leaves them out. Restore one (from its menu) to work in it again. */}
          {showArchived
            ? archived.map((p) => (
                <ManagedRow key={p.id} mine={p} onMenu={actions.openMenu}>
                  <ListRow
                    icon="project"
                    title={p.name}
                    supporting={`${SPINE_COPY.archivedBadge} · ${SPINE_COPY.designs(p.plan_count)}`}
                    testID="archived-row"
                  />
                </ManagedRow>
              ))
            : null}
        </View>
      ) : null}
      {canCreate ? actions.sheets : null}
    </>
  );
  // With nothing in the list, the empty state carries the one "New project" button (design 019).
  const empty = state.kind === 'ready' && state.data.length === 0;
  if (frame) return frame({ body, onNew: canCreate && !empty ? newProject.open : undefined });
  return (
    <PushedScreen
      title={SPINE_COPY.projects}
      actions={
        canCreate
          ? [
              {
                icon: 'add',
                label: SPINE_COPY.newProjectEntry,
                onPress: newProject.open,
              },
            ]
          : undefined
      }
    >
      {body}
    </PushedScreen>
  );
}

/** HP-02: one project, its assets by kind, and the People section (replacing the older people view). */
export function SpineProjectScreen({
  id,
  peopleFirst = false,
}: {
  id: string;
  /** Opened to invite someone: the people come before the files, not under all of them. */
  peopleFirst?: boolean;
}) {
  const features = useFeatureSnapshot();
  const token = useToken();
  const [head, setHead] = useState<Load<SpineProject>>({ kind: 'loading' });
  const [assets, setAssets] = useState<ProjectAsset[]>([]);
  const [counts, setCounts] = useState<Partial<Record<ProjectAssetKind, number>>>({});
  const [kind, setKind] = useState<ProjectAssetKind | undefined>(undefined);
  const [people, setPeople] = useState<ProjectMemberList | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    spineApi.projects().then(
      (r) => {
        if (!live) return;
        const p = r.data.find((x) => x.id === id && !x.invite_id);
        setHead(p ? { kind: 'ready', data: p } : { kind: 'gone' });
      },
      () => live && setHead({ kind: 'failed' }),
    );
    spineApi.members(id).then(
      (r) => live && setPeople(r),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [id, tick]);

  useEffect(() => {
    let live = true;
    spineApi.assets(id, spineQuery({ kind })).then(
      (r) => {
        if (!live) return;
        setAssets(r.data);
        setCounts(r.counts);
      },
      (e: unknown) =>
        live && e instanceof ApiError && e.status === 404 && setHead({ kind: 'gone' }),
    );
    return () => {
      live = false;
    };
  }, [id, kind, tick]);

  // Back from a saved picture, a board or a plan: what was removed or renamed there is gone here.
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) setTick((n) => n + 1);
      focused.current = true;
    }, []),
  );

  // The owner takes back an invitation, or removes someone who has joined (asked first).
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [takingOff, setTakingOff] = useState(false);
  const [offError, setOffError] = useState<string | null>(null);
  const takeOff = (memberId: string) => {
    setTakingOff(true);
    setOffError(null);
    spineApi
      .leave(id, memberId)
      .then(
        () => setRemoving(null),
        () => {
          setRemoving(null);
          setOffError(SPINE_COPY.removeFailed);
        },
      )
      .finally(() => {
        setTakingOff(false);
        setTick((n) => n + 1);
      });
  };

  const leave = useCallback(() => {
    if (!people?.viewer_member_id) return;
    spineApi.leave(id, people.viewer_member_id).then(
      () => router.back(),
      () => setTick((n) => n + 1),
    );
  }, [id, people]);

  if (head.kind === 'loading')
    return (
      <PushedScreen title={SPINE_COPY.projects}>
        <Skeleton lines={4} />
      </PushedScreen>
    );
  if (head.kind === 'gone')
    return (
      <PushedScreen title={SPINE_COPY.projects}>
        <EmptyState icon="project" title={SPINE_COPY.gone} body={SPINE_COPY.goneBody} />
      </PushedScreen>
    );
  if (head.kind === 'failed')
    return (
      <PushedScreen title={SPINE_COPY.projects}>
        <ErrorState
          title="Could not load this project"
          message="Check your connection and try again."
          onRetry={() => setTick((n) => n + 1)}
        />
      </PushedScreen>
    );
  const p = head.data;
  const canEdit = p.role === 'owner' || p.role === 'editor' || p.role === 'professional';
  // The same switches the canvas itself asks for before it offers "Plan this".
  const toPlan =
    canEdit &&
    (
      ['smc_journey', 'canvas_phone', 'smc_phone_boards', 'board_brief', 'plan_generation'] as const
    ).every((k) => featureOn(features, k));
  const peopleSection = (
    <View style={styles.section} testID="people">
      <Text variant="title2" accessibilityRole="header">
        {SPINE_COPY.people}
      </Text>
      <ListRow title={people?.owner_first_name ?? ROLE_LABEL.owner} value={ROLE_LABEL.owner} />
      {(people?.data ?? []).map((m) => (
        <View key={m.id}>
          <ListRow
            title={
              m.first_name ??
              (m.phone_last4 ? SPINE_COPY.numberEnding(m.phone_last4) : SPINE_COPY.invitedNotJoined)
            }
            supporting={m.status === 'invited' ? SPINE_COPY.invitedNotJoined : undefined}
            value={ROLE_LABEL[m.role]}
          />
          {p.role === 'owner' ? (
            <View style={styles.personAction}>
              <Button
                label={m.status === 'invited' ? SPINE_COPY.inviteCancel : SPINE_COPY.remove}
                accessibilityLabel={
                  m.status === 'invited' ? undefined : SPINE_COPY.removeA11y(m.first_name ?? '')
                }
                variant="tertiary"
                size="md"
                fullWidth={false}
                onPress={() =>
                  m.status === 'invited'
                    ? takeOff(m.id)
                    : setRemoving({ id: m.id, name: m.first_name ?? SPINE_COPY.people })
                }
              />
            </View>
          ) : null}
        </View>
      ))}
      {offError ? (
        <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
          {offError}
        </Text>
      ) : null}
      <Dialog
        visible={removing !== null}
        title={SPINE_COPY.removeTitle(removing?.name ?? '')}
        body={SPINE_COPY.removeBody}
        confirmLabel={SPINE_COPY.remove}
        destructive
        submitting={takingOff}
        submittingLabel={SPINE_COPY.removing}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && takeOff(removing.id)}
      />
      {p.role === 'owner' && people ? (
        <InvitePerson projectId={id} onInvited={() => setTick((n) => n + 1)} />
      ) : null}
      {people?.viewer_member_id ? (
        <Button label={SPINE_COPY.leave} variant="secondary" onPress={leave} />
      ) : null}
    </View>
  );
  return (
    <PushedScreen title={p.name}>
      <ProjectCover id={id} hasCover={p.cover_file_id !== null} token={token} />
      {peopleFirst ? peopleSection : null}
      {featureOn(features, 'smc_journey') ? (
        <JourneyCard
          id={id}
          owner={p.role === 'owner'}
          canEdit={canEdit}
          features={features}
          onShow={setKind}
        />
      ) : null}
      <KindChips counts={counts} current={kind} onPick={setKind} />
      {assets.length === 0 ? (
        <EmptyState
          icon="library"
          title={SPINE_COPY.emptyProject}
          body={SPINE_COPY.emptyProjectBody}
        />
      ) : (
        <AssetRows
          assets={assets}
          toPlan={toPlan}
          canEdit={p.role === 'owner' || p.role === 'editor'}
        />
      )}
      {peopleFirst ? null : peopleSection}
    </PushedScreen>
  );
}

/** HP-03: everything across the member's projects, by kind and "Made with Tatva AI". */
export function SpineLibraryScreen() {
  const [f, setF] = useState<SpineFilters>({});
  const [state, setState] = useState<Load<ProjectAsset[]>>({ kind: 'loading' });
  const [counts, setCounts] = useState<Partial<Record<ProjectAssetKind, number>>>({});
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    spineApi.library(spineQuery(f)).then(
      (r) => {
        if (!live) return;
        setCounts(r.counts);
        setState({ kind: 'ready', data: r.data });
      },
      () => live && setState({ kind: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [f, tick]);
  const filtered = Boolean(f.kind || f.made_with_ai);
  return (
    <PushedScreen title={SPINE_COPY.library}>
      <KindChips counts={counts} current={f.kind} onPick={(k) => setF({ ...f, kind: k })} />
      <View style={styles.chips}>
        <FilterChip
          label={SPINE_COPY.madeWithAi}
          selected={f.made_with_ai === true}
          onPress={() => setF({ ...f, made_with_ai: f.made_with_ai ? undefined : true })}
          testID="made-with-ai-filter"
        />
      </View>
      {state.kind === 'loading' ? <Skeleton lines={4} /> : null}
      {state.kind === 'failed' || state.kind === 'gone' ? (
        <ErrorState
          title="Could not load your library"
          message="Check your connection and try again."
          onRetry={() => setTick((n) => n + 1)}
        />
      ) : null}
      {state.kind === 'ready' && state.data.length === 0 ? (
        filtered ? (
          <EmptyState
            icon="filters"
            title={SPINE_COPY.noMatch}
            body=""
            action={
              <Button label={SPINE_COPY.clear} variant="secondary" onPress={() => setF({})} />
            }
          />
        ) : (
          <EmptyState
            icon="library"
            title={SPINE_COPY.emptyLibrary}
            body={SPINE_COPY.emptyLibraryBody}
          />
        )
      ) : null}
      {state.kind === 'ready' && state.data.length ? <AssetRows assets={state.data} /> : null}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  assetRow: { flexDirection: 'row', alignItems: 'center' },
  assetLine: { flex: 1 },
  personAction: { alignItems: 'flex-start' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8], paddingVertical: space[8] },
  section: { gap: space[8], marginTop: space[24] },
  assets: { gap: space[16] },
  more: { paddingBottom: space[12] },
  invite: {
    gap: space[8],
    paddingBottom: space[16],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  managed: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  flex: { flex: 1 },
});
