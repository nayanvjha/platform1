import { PORTFOLIO_LIMITS, type PortfolioProjectOwn } from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { router, useFocusEffect, useLocalSearchParams, type Href } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppBar } from '@/components/AppBar';
import { Button } from '@/components/Button';
import { FilterChip, ListRow } from '@/components/Display';
import { Stack } from '@/components/Layout';
import { BottomSheet, Dialog, useToast } from '@/components/Overlays';
import { ownerCardStatus, PortfolioCard, type OwnerCardStatus } from '@/components/PortfolioCard';
import { RoleCard } from '@/components/pro/parts';
import { Banner, ErrorState, Skeleton, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { ApiError } from '@/lib/api';
import { supportMailto, websiteUrl } from '@/lib/links';
import {
  actionFailed,
  CANNOT_PUBLISH_COPY,
  cannotPublishReasons,
  PORTFOLIO_COPY,
  portfolioApi,
  portfolioErrorCopy,
  projectExtra,
  projectMeta,
  useProjects,
} from '@/lib/portfolio';
import { useFeatures } from '@/lib/features';
import { IMPORT_COPY, portfolioImportOn } from '@/lib/portfolio-import';
import { portfolioConsentApi, portfolioConsentOn } from '@/lib/portfolio-consent';
import { usePortfolioWords } from '@/lib/portfolio-words';
import { useProfessionalRole } from '@/lib/pro-onboarding';
import { useProfessional } from '@/lib/professional';
import { useTabTop } from '@/lib/tab-top';
import { chipState, useVerificationDashboard } from '@/lib/verification';
import { VerificationChip } from '@/components/verification/VerificationChip';
import { color, size, space } from '@/theme';
import { useBellAction } from '@/components/notifications/useBellAction';
import { useAccountAvatar, useRootBar } from '@/components/AccountAvatar';
import { BOARDS } from '@/components/boards/copy';
import { MyBoards } from '@/components/boards/MyBoards';
import { Screen } from '@/components/Screen';
import { SegmentTabs } from '@/components/SegmentTabs';
import { useAppFlags } from '@/lib/boards';
import { useNavV3 } from '@/lib/nav-v3';

type Filter = 'all' | 'published' | 'draft' | 'waiting' | 'hidden' | 'attention';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'published', label: 'Published' },
  { key: 'draft', label: 'Drafts' },
  { key: 'waiting', label: 'Waiting for client' },
  { key: 'hidden', label: 'Hidden' },
  { key: 'attention', label: 'Needs attention' },
];

/** The filter row appears from 6 projects (PROPOSED in the sheet). */
export const FILTER_FROM = 6;

const IN_FILTER: Record<Filter, (s: OwnerCardStatus) => boolean> = {
  all: () => true,
  published: (s) => s === 'published' || s === 'published_not_public',
  draft: (s) => s === 'draft' || s === 'waiting',
  waiting: (s) => s === 'waiting',
  hidden: (s) => s === 'hidden',
  attention: (s) => s === 'held_for_review' || s === 'removed',
};

export const P13_COPY = {
  emptyTitle: 'Show your best work',
  emptyBody: 'Add your first project.',
  notVerified: "Published projects go public when you're verified.",
  suspended: 'Your profile is hidden from homeowners while your verification is suspended.',
  paused: 'Publishing is paused on your account. Contact support.',
  offline: 'Connect to the internet to make changes.',
  noMatch: 'No projects with this status.',
  nameTitle: 'Name your project',
  hideOnlyTitle: 'Hide your only published project?',
  hideOnlyBody: 'Your profile will have no work to show homeowners.',
  showBlockedTitle: "This project can't be shown yet",
  deleteBody: "It will be removed from your profile and its photos deleted. You can't undo this.",
  deleted: 'Project deleted.',
} as const;

export const hiddenToast = (title: string) => `Hidden. Homeowners can't see '${title}' now.`;
export const shownToast = (title: string) => `'${title}' is on your profile.`;

const editHref = (id: string): Href => `/pro/portfolio/${id}`;

/** Overflow rows per card status (pro-portfolio "Overflow, ..." frames). */
type MenuRow = 'edit' | 'view' | 'hide' | 'show' | 'delete';
export const MENU: Record<OwnerCardStatus, MenuRow[]> = {
  published: ['edit', 'hide', 'delete'],
  published_not_public: ['edit', 'hide', 'delete'],
  draft: ['edit', 'delete'],
  waiting: ['edit', 'delete'],
  hidden: ['edit', 'show', 'delete'],
  held_for_review: ['edit', 'delete'],
  removed: ['view', 'delete'],
};
const MENU_LABEL: Record<MenuRow, string> = {
  edit: 'Edit',
  view: 'View',
  hide: 'Hide from profile',
  show: 'Show on profile',
  delete: 'Delete',
};

function openSupport() {
  const url = supportMailto('Portfolio project') ?? websiteUrl('/help');
  if (url) void Linking.openURL(url);
}

const NONE: ReadonlySet<string> = new Set();

/**
 * HZ-04 section 6: the drafts whose client has been asked. Read again whenever the list is, and
 * only while asking is on. A read that fails keeps what was known: a draft then says "Draft".
 */
function useWaitingForClient(projects: PortfolioProjectOwn[] | undefined): ReadonlySet<string> {
  const on = portfolioConsentOn(useFeatures());
  const [ids, setIds] = useState(NONE);
  // The client may have been asked on the project's own page since: read again on the way back too.
  const [visit, setVisit] = useState(0);
  useFocusEffect(useCallback(() => setVisit((n) => n + 1), []));
  useEffect(() => {
    if (!on || !projects?.some((p) => p.status === 'draft')) return;
    let live = true;
    portfolioConsentApi.waiting().then(
      (r) => live && setIds(new Set(r.data.map((w) => w.portfolio_project_id))),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [on, projects, visit]);
  return on ? ids : NONE;
}

/**
 * P-13 Portfolio manager (pro-portfolio sheet): the professional's Portfolio tab. One glance at
 * what homeowners see of their work: cards newest first with one pill each, the account notices
 * (not verified yet, verification suspended, publishing paused), a filter from 6 projects, and
 * per-card actions in the overflow (edit, hide, show, delete). "Add project" asks for the name
 * and opens the new Draft in P-14. Hiding has no Undo (F2, P6-N9); deleting asks first.
 */
export default function PortfolioTab() {
  return useNavV3() ? <PortfolioV3 /> : <PortfolioManager />;
}

type PortfolioSegment = 'projects' | 'boards';
const V3_SEGMENTS: readonly { id: PortfolioSegment; label: string }[] = [
  { id: 'projects', label: 'Projects' },
  { id: 'boards', label: BOARDS.segBoards },
];

/**
 * SMC-16 (doc 19 section 3a.4): with navigation V3 a professional's boards sit beside their
 * portfolio projects, and the Create sheet's "Add a project" opens the name sheet here.
 */
function PortfolioV3() {
  const { segment, add } = useLocalSearchParams<{ segment?: string; add?: string }>();
  const flags = useAppFlags();
  const rootBar = useRootBar();
  const boards = flags.boards && segment === 'boards';
  const w = usePortfolioWords();
  const tabs = flags.boards ? (
    <SegmentTabs
      items={V3_SEGMENTS.map((s) => ({ ...s, label: w(s.label) }))}
      value={boards ? 'boards' : 'projects'}
      onChange={(s) => router.setParams({ segment: s })}
    />
  ) : null;
  if (boards)
    return (
      <Screen title="Portfolio" appBar={rootBar}>
        {tabs}
        <MyBoards onBrowseIdeas={flags.canvas ? () => router.navigate('/canvas') : undefined} />
      </Screen>
    );
  return (
    <PortfolioManager
      segments={tabs}
      adding={add === '1'}
      onAddingDone={() => router.setParams({ add: undefined })}
    />
  );
}

function PortfolioManager({
  segments,
  adding = false,
  onAddingDone,
}: {
  segments?: ReactNode;
  adding?: boolean;
  onAddingDone?: () => void;
}) {
  const bell = useBellAction();
  const avatar = useAccountAvatar();
  const toast = useToast();
  const w = usePortfolioWords();
  const offline = useOffline();
  const top = useTabTop('portfolio');
  const role = useProfessionalRole();
  const { projects, setProjects, error, reload, refresh } = useProjects();
  const { pro, refresh: refreshPro } = useProfessional();
  const { dash, refresh: refreshDash } = useVerificationDashboard(
    role.me?.active_role !== 'homeowner',
  );
  const chip = chipState(pro?.verification_status, dash);
  const waiting = useWaitingForClient(projects);
  const statusOf = (p: PortfolioProjectOwn) => ownerCardStatus(p, waiting.has(p.id));
  const [filter, setFilter] = useState<Filter>('all');
  const [menu, setMenu] = useState<PortfolioProjectOwn | null>(null);
  const [hideOnly, setHideOnly] = useState<PortfolioProjectOwn | null>(null);
  const [blocked, setBlocked] = useState<{ project: PortfolioProjectOwn; lines: string[] } | null>(
    null,
  );
  const [deleting, setDeleting] = useState<{
    project: PortfolioProjectOwn;
    submitting: boolean;
    failed: boolean;
  } | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Return from P-14 and from other tabs: re-read without clearing the list.
  const first = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (first.current) {
        first.current = false;
        return;
      }
      refresh();
      refreshPro();
      refreshDash();
    }, [refresh, refreshPro, refreshDash]),
  );

  const patchLocal = (id: string, change: Partial<PortfolioProjectOwn>) =>
    setProjects((list) => list?.map((p) => (p.id === id ? { ...p, ...change } : p)));

  async function hide(p: PortfolioProjectOwn) {
    setHideOnly(null);
    try {
      await portfolioApi.update(p.id, { status: 'hidden' });
      patchLocal(p.id, { status: 'hidden', public: false, public_reason: 'hidden' });
      toast(hiddenToast(p.title));
      refresh();
    } catch (err) {
      failed(err, p, () => void hide(p));
    }
  }

  async function show(p: PortfolioProjectOwn) {
    try {
      const d = await portfolioApi.update(p.id, { status: 'published' });
      patchLocal(p.id, { status: 'published', public: d.public, public_reason: d.public_reason });
      toast(shownToast(p.title));
      refresh();
    } catch (err) {
      const reasons = cannotPublishReasons(err);
      if (reasons) setBlocked({ project: p, lines: reasons.map((r) => CANNOT_PUBLISH_COPY[r]) });
      else failed(err, p, () => void show(p));
    }
  }

  /** Status is unchanged on failure; a refusal says why, anything else offers Try again. */
  function failed(err: unknown, p: PortfolioProjectOwn, retry: () => void) {
    if (
      err instanceof ApiError &&
      ['PUBLISHING_SUSPENDED', 'PROJECT_HELD', 'INVALID_STATE'].includes(err.code)
    ) {
      toast(w(portfolioErrorCopy(err)));
      refresh();
      return;
    }
    toast(actionFailed(p.title), { label: 'Try again', onPress: retry });
  }

  async function remove() {
    if (!deleting) return;
    const p = deleting.project;
    setDeleting({ project: p, submitting: true, failed: false });
    try {
      await portfolioApi.remove(p.id);
      setDeleting(null);
      setProjects((list) => list?.filter((x) => x.id !== p.id));
      toast(w(P13_COPY.deleted));
    } catch {
      setDeleting({ project: p, submitting: false, failed: true });
    }
  }

  function choose(row: MenuRow, p: PortfolioProjectOwn) {
    setMenu(null);
    if (row === 'edit' || row === 'view') router.push(editHref(p.id));
    else if (row === 'delete') setDeleting({ project: p, submitting: false, failed: false });
    else if (row === 'show') void show(p);
    else {
      const published = (projects ?? []).filter((x) => x.status === 'published').length;
      if (published === 1) setHideOnly(p);
      else void hide(p);
    }
  }

  const [namingHere, setNaming] = useState(false);
  // HZ-04: with import on, "Add project" first asks how: a new project or a finished Tatva job.
  const importOn = portfolioImportOn(useFeatures());
  const [addSheet, setAddSheet] = useState(false);
  const startAdd = () => (importOn ? setAddSheet(true) : setNaming(true));
  const naming = namingHere || adding;
  const closeNaming = () => {
    setNaming(false);
    if (adding) onAddingDone?.();
  };

  function pull() {
    setRefreshing(true);
    refresh();
    refreshPro();
    // The list re-reads in place; the spinner only acknowledges the gesture.
    setTimeout(() => setRefreshing(false), 600);
  }

  let body: ReactNode;
  // The sheet's one primary action: filled, with the plus icon (pro-portfolio P-13).
  const addButton = (
    <Button
      label={w('Add project')}
      icon="add"
      size="sm"
      fullWidth={false}
      disabled={offline}
      onPress={startAdd}
    />
  );
  const header = (withAdd: boolean) => (
    <View style={styles.header}>
      <Text variant="title1" accessibilityRole="header" style={styles.flex}>
        Portfolio
      </Text>
      {withAdd ? addButton : null}
    </View>
  );

  if (role.mismatch) {
    body = (
      <>
        {header(false)}
        <RoleCard
          switching={role.switching}
          error={role.error}
          onSwitch={() => void role.switchToProfessional().then((ok) => ok && reload())}
        />
      </>
    );
  } else if (!projects && error) {
    body = (
      <>
        {header(false)}
        <ErrorState
          title={w(PORTFOLIO_COPY.loadFailedTitle)}
          message={PORTFOLIO_COPY.loadFailedBody}
          onRetry={reload}
        />
      </>
    );
  } else if (!projects) {
    body = (
      <>
        {header(true)}
        <View accessibilityLabel={w('Loading your projects')} style={styles.list}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} preset="card" />
          ))}
        </View>
      </>
    );
  } else if (projects.length === 0) {
    // One primary action: the header button is dropped (sheet "Empty, first project").
    body = (
      <>
        {header(false)}
        <Stack gap={12}>
          <Text variant="title2" accessibilityRole="header">
            {P13_COPY.emptyTitle}
          </Text>
          <Text variant="body" tone="secondary">
            {w(importOn ? 'Import a finished job or add one.' : P13_COPY.emptyBody)}
          </Text>
          <View style={styles.start}>
            <Button
              label={w('Add project')}
              fullWidth={false}
              disabled={offline}
              reason={offline ? P13_COPY.offline : undefined}
              onPress={startAdd}
            />
          </View>
        </Stack>
      </>
    );
  } else {
    const shown = projects.filter((p) => IN_FILTER[filter](statusOf(p)));
    // Its chip is there only while a client is being waited for.
    const filters = FILTERS.filter(
      (f) =>
        f.key !== 'waiting' ||
        filter === 'waiting' ||
        projects.some((p) => statusOf(p) === 'waiting'),
    );
    const notVerified =
      !!pro && pro.verification_status !== 'verified' && pro.verification_status !== 'suspended';
    body = (
      <>
        {header(true)}
        {offline ? (
          <Text variant="caption" tone="secondary">
            {P13_COPY.offline}
          </Text>
        ) : null}
        {pro?.publishing_suspended_at ? (
          <Banner
            tone="danger"
            title={P13_COPY.paused}
            action={
              <View style={styles.start}>
                <Button
                  label="Contact support"
                  variant="tertiary"
                  size="sm"
                  fullWidth={false}
                  onPress={openSupport}
                />
              </View>
            }
          />
        ) : null}
        {pro?.verification_status === 'suspended' ? (
          <Banner tone="warning" title={P13_COPY.suspended} />
        ) : null}
        {notVerified ? (
          <Text variant="small" tone="secondary">
            {w(P13_COPY.notVerified)}
          </Text>
        ) : null}
        {projects.length >= FILTER_FROM ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chips}
          >
            {filters.map((f) => (
              <FilterChip
                key={f.key}
                label={f.label}
                single
                selected={filter === f.key}
                onPress={() => setFilter(f.key)}
              />
            ))}
          </ScrollView>
        ) : null}
        {shown.length === 0 ? (
          <Stack gap={8}>
            <Text variant="body" tone="secondary">
              {w(P13_COPY.noMatch)}
            </Text>
            <View style={styles.start}>
              <Button
                label="Show all"
                variant="tertiary"
                size="sm"
                fullWidth={false}
                onPress={() => setFilter('all')}
              />
            </View>
          </Stack>
        ) : (
          <View style={styles.list}>
            {shown.map((p) => (
              <PortfolioCard
                key={p.id}
                title={p.title}
                meta={projectMeta(p)}
                photoCount={p.image_count}
                status={statusOf(p)}
                coverUri={p.cover_image_url}
                extra={projectExtra(p)}
                onPress={() => router.push(editHref(p.id))}
                onMore={() => setMenu(p)}
                moreDisabled={offline}
                onContactSupport={openSupport}
              />
            ))}
          </View>
        )}
        <View style={styles.start}>
          <Button
            label="Preview profile"
            variant="tertiary"
            size="sm"
            fullWidth={false}
            onPress={() => router.push('/onboarding/pro/preview')}
          />
        </View>
      </>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <AppBar
        variant="root"
        actions={[bell]}
        avatar={avatar}
        status={
          chip ? (
            // The header verification chip opens P-11 (D-P7-21, D-P7-22).
            <VerificationChip state={chip} onPress={() => router.push('/pro/verification')} />
          ) : undefined
        }
      />
      <ScrollView
        ref={top}
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={pull}
            tintColor={color.textSecondary}
          />
        }
      >
        <View style={styles.column}>
          {segments}
          {body}
        </View>
      </ScrollView>

      <BottomSheet
        visible={addSheet}
        onClose={() => setAddSheet(false)}
        title={w(IMPORT_COPY.addTitle)}
      >
        <ListRow
          icon="add"
          title={IMPORT_COPY.addNew}
          supporting={w(IMPORT_COPY.addNewBody)}
          onPress={() => {
            setAddSheet(false);
            setNaming(true);
          }}
          testID="add-new-project"
        />
        <ListRow
          icon="project"
          title={IMPORT_COPY.importRow}
          supporting={IMPORT_COPY.importRowBody}
          onPress={() => {
            setAddSheet(false);
            router.push('/pro/portfolio/import');
          }}
          testID="add-import-project"
        />
      </BottomSheet>

      <BottomSheet visible={menu !== null} onClose={() => setMenu(null)} title={menu?.title ?? ''}>
        {menu
          ? MENU[statusOf(menu)].map((row) => (
              <ListRow
                key={row}
                title={MENU_LABEL[row]}
                destructive={row === 'delete'}
                onPress={() => choose(row, menu)}
              />
            ))
          : null}
      </BottomSheet>

      <Dialog
        visible={hideOnly !== null}
        title={w(P13_COPY.hideOnlyTitle)}
        body={P13_COPY.hideOnlyBody}
        confirmLabel="Hide anyway"
        onConfirm={() => hideOnly && void hide(hideOnly)}
        onCancel={() => setHideOnly(null)}
      />

      <Dialog
        visible={blocked !== null}
        title={w(P13_COPY.showBlockedTitle)}
        body={blocked?.lines.map((l) => w(l)).join('\n') ?? ''}
        confirmLabel={w('Edit project')}
        cancelLabel="Close"
        onConfirm={() => {
          const p = blocked?.project;
          setBlocked(null);
          if (p) router.push(editHref(p.id));
        }}
        onCancel={() => setBlocked(null)}
      />

      <Dialog
        visible={deleting !== null}
        title={deleting ? `Delete '${deleting.project.title}'?` : ''}
        body={P13_COPY.deleteBody}
        confirmLabel={w('Delete project')}
        submittingLabel="Deleting"
        cancelLabel="Keep"
        destructive
        submitting={!!deleting?.submitting}
        banner={
          deleting?.failed ? (
            <Banner
              tone="danger"
              urgent
              title={w(PORTFOLIO_COPY.deleteFailedTitle)}
              message={PORTFOLIO_COPY.deleteFailedBody}
            />
          ) : null
        }
        onConfirm={() => void remove()}
        onCancel={() => setDeleting(null)}
      />

      <NameSheet
        visible={naming}
        offline={offline}
        onClose={closeNaming}
        onCreated={(id) => {
          closeNaming();
          refresh();
          router.push(editHref(id));
        }}
      />
    </SafeAreaView>
  );
}

const TITLE_MIN = PORTFOLIO_LIMITS.title_min;
const TITLE_MAX = PORTFOLIO_LIMITS.title_max;

/**
 * "Add project" asks for the name first: the project needs a name to exist (sheet "Name sheet").
 * Continue enables at 3 characters, creates the Draft (one Idempotency-Key per opening) and opens
 * P-14 on Photos.
 */
function NameSheet({
  visible,
  offline,
  onClose,
  onCreated,
}: {
  visible: boolean;
  offline: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const w = usePortfolioWords();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState(uuidV4);
  const [open, setOpen] = useState(visible);
  if (visible !== open) {
    setOpen(visible);
    if (visible) {
      setName('');
      setError(null);
      setFailure(null);
      setKey(uuidV4());
    }
  }
  const length = name.trim().length;
  const valid = length >= TITLE_MIN && length <= TITLE_MAX;

  async function create() {
    setSaving(true);
    setFailure(null);
    try {
      const p = await portfolioApi.create({ title: name.trim() }, key, 'P-13');
      onCreated(p.id);
    } catch (err) {
      setFailure(portfolioErrorCopy(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title={w(P13_COPY.nameTitle)}
      dismissible={!saving}
      footer={
        <Stack gap={8}>
          <Button
            label="Continue"
            size="md"
            loading={saving}
            loadingLabel="Saving"
            disabled={!valid || offline}
            reason={offline ? P13_COPY.offline : undefined}
            onPress={() => void create()}
          />
          <Button label="Cancel" variant="tertiary" size="md" disabled={saving} onPress={onClose} />
        </Stack>
      }
    >
      {failure ? <Banner tone="danger" urgent title={w(failure)} /> : null}
      <TextField
        label={w('Project name')}
        helper="3 to 80 characters"
        value={name}
        onChangeText={(t) => {
          setName(t);
          if (error && t.trim().length >= TITLE_MIN) setError(null);
        }}
        onBlur={() =>
          setError(length > 0 && length < TITLE_MIN ? CANNOT_PUBLISH_COPY.TITLE_INVALID : null)
        }
        maxLength={TITLE_MAX}
        showCounter
        error={w(error)}
        autoFocus
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: size.gutter,
    paddingTop: space[16],
    paddingBottom: space[48],
  },
  column: { width: '100%', maxWidth: size.readingMax, alignSelf: 'center', gap: space[16] },
  header: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  flex: { flex: 1 },
  start: { alignSelf: 'flex-start' },
  chips: { gap: space[8] },
  list: { gap: space[24] },
});
