import { Me, type Notification } from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  FlatList,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { track } from '@/lib/analytics';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatTime, isTodayIst } from '@/lib/dates';
import { bellRead, notificationsApi, refreshBell } from '@/lib/notifications';
import { deviceState, minutesSince, offerPushPrompt, planTap, type TapPlan } from '@/lib/push';
import { useNavV3 } from '@/lib/nav-v3';
import { color, size, space } from '@/theme';
import { AppBar } from '../AppBar';
import { InboxSegments } from '../nav/InboxSegments';
import { Button } from '../Button';
import { EmptyState } from '../EmptyState';
import { useToast } from '../Overlays';
import { ErrorState, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { A13, ROLE_PROMPT } from './copy';
import { NoticeActions, NotificationRow, PushOffBanner, RolePromptDialog } from './NotificationKit';
import { projectHref } from '@/lib/project-routes';

/**
 * The last loaded page per member, in memory only (D-P11-44): the offline face shows it with
 * "Last updated {time}". Notice text is never written to disk or logged.
 */
const snapshots = new Map<
  string,
  { rows: Notification[]; cursor: string | null; loadedAt: string }
>();

type Item =
  | { kind: 'heading'; label: string }
  /** 078: the project the rows below are about; "Other" for the rest. */
  | { kind: 'project'; key: string; label: string }
  | { kind: 'row'; notice: Notification };

/**
 * One day's rows under their project, the project with the newest notice first and "Other" last.
 * With no project on any row (an older server, or an account with no project) there are no labels.
 */
function byProject(day: string, rows: Notification[]): Item[] {
  const groups = new Map<string, { label: string; rows: Notification[] }>();
  const other: Notification[] = [];
  for (const n of rows) {
    const p = n.home_project;
    if (!p) other.push(n);
    else if (groups.has(p.id)) groups.get(p.id)!.rows.push(n);
    else groups.set(p.id, { label: p.name, rows: [n] });
  }
  const asRow = (notice: Notification): Item => ({ kind: 'row', notice });
  if (groups.size === 0) return other.map(asRow);
  const out: Item[] = [];
  for (const [id, g] of groups)
    out.push({ kind: 'project', key: `${day}:${id}`, label: g.label }, ...g.rows.map(asRow));
  if (other.length)
    out.push({ kind: 'project', key: `${day}:other`, label: A13.other }, ...other.map(asRow));
  return out;
}

/** "Today" and "Earlier" in IST (A-13), each by project (078 V2, V6). */
export function groupNotices(rows: Notification[], now: Date = new Date()): Item[] {
  const today = rows.filter((r) => isTodayIst(r.created_at, now));
  const earlier = rows.filter((r) => !isTodayIst(r.created_at, now));
  const out: Item[] = [];
  if (today.length) out.push({ kind: 'heading', label: A13.today }, ...byProject('today', today));
  if (earlier.length)
    out.push({ kind: 'heading', label: A13.earlier }, ...byProject('earlier', earlier));
  return out;
}

/**
 * A-13 Notification centre (tatva-notifications A-13): every notice newest first with paging,
 * "Mark all read", unread dots, stale rows, the role prompt for a dual-role member, the
 * professional's push-off banner and the offline face from the last page loaded.
 */
export function NotificationCentre({ now }: { now?: Date } = {}) {
  const { state, setMe } = useAuth();
  const me = state.kind === 'signed_in' ? state.me : null;
  const key = me ? me.id : 'guest';
  const toast = useToast();
  const offline = useOffline();
  const cached = snapshots.get(key);
  const [rows, setRows] = useState<Notification[]>(cached?.rows ?? []);
  const [cursor, setCursor] = useState<string | null>(cached?.cursor ?? null);
  const [loadedAt, setLoadedAt] = useState<string | null>(cached?.loadedAt ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(
    cached ? 'ready' : 'loading',
  );
  const [loadingMore, setLoadingMore] = useState(false);
  const [marking, setMarking] = useState(false);
  const [newPill, setNewPill] = useState(false);
  const [staleOpen, setStaleOpen] = useState(false);
  const [actions, setActions] = useState<Notification | null>(null);
  const [rolePrompt, setRolePrompt] = useState<Extract<TapPlan, { kind: 'switch_role' }> | null>(
    null,
  );
  const [switching, setSwitching] = useState(false);
  const scrolled = useRef(false);
  const list = useRef<FlatList<Item>>(null);

  const load = useCallback(async () => {
    try {
      const page = await notificationsApi.list();
      setRows((prev) => {
        if (scrolled.current && prev.length > 0 && page.data[0] && page.data[0].id !== prev[0]?.id)
          setNewPill(true);
        return page.data;
      });
      setCursor(page.next_cursor);
      const at = new Date().toISOString();
      setLoadedAt(at);
      snapshots.set(key, { rows: page.data, cursor: page.next_cursor, loadedAt: at });
      setStatus('ready');
    } catch {
      setStatus((s) => (s === 'ready' ? 'ready' : 'failed'));
    }
  }, [key]);

  useEffect(() => {
    void load();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void load();
    });
    return () => sub.remove();
  }, [load]);

  const loadMore = async () => {
    if (!cursor || loadingMore || offline) return;
    setLoadingMore(true);
    try {
      const page = await notificationsApi.list(cursor);
      setRows((prev) => [...prev, ...page.data.filter((n) => !prev.some((p) => p.id === n.id))]);
      setCursor(page.next_cursor);
    } catch {
      toast(A13.errorBody);
    } finally {
      setLoadingMore(false);
    }
  };

  const unread = rows.filter((r) => r.read_at === null).length;
  const markAll = async () => {
    setMarking(true);
    try {
      await notificationsApi.markRead('all');
      const at = new Date().toISOString();
      setRows((prev) => prev.map((r) => (r.read_at ? r : { ...r, read_at: at })));
      bellRead('all');
    } catch {
      toast(A13.markFailed);
    } finally {
      setMarking(false);
    }
  };

  const openPlan = (plan: TapPlan) => {
    if (plan.kind === 'switch_role') setRolePrompt(plan);
    else if (plan.kind === 'open') router.push(plan.path);
    else if (plan.kind === 'update') router.push('/app/update');
  };

  const setRead = (id: string, read_at: string | null) =>
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, read_at } : r)));

  /** The row's own "Mark as read": said here, so a failure puts the dot back and says so. */
  const markOne = (n: Notification) => {
    setActions(null);
    setRead(n.id, new Date().toISOString());
    void notificationsApi.markRead([n.id]).then(
      () => bellRead(1),
      () => {
        setRead(n.id, null);
        toast(A13.markFailed);
      },
    );
  };

  const tap = (n: Notification) => {
    if (n.read_at === null) {
      setRead(n.id, new Date().toISOString());
      void notificationsApi.markRead([n.id]).then(
        () => bellRead(1),
        () => undefined,
      );
    }
    track('notification_opened', {
      notification_id: n.id,
      notification_key: n.event_code,
      channel: 'in_app',
      minutes_since_sent: minutesSince(Date.parse(n.created_at)),
    });
    if (n.stale) {
      setStaleOpen(true);
      return;
    }
    const plan = planTap(
      { v: 1, n: n.id, code: n.event_code, link: n.deep_link },
      {
        signedIn: Boolean(me),
        status: me?.status ?? null,
        activeRole: me?.active_role ?? null,
        roles: me?.roles ?? [],
      },
    );
    openPlan(plan);
  };

  const switchRole = async () => {
    if (!rolePrompt) return;
    setSwitching(true);
    try {
      setMe(
        await api.request('/me/active-role', {
          method: 'PATCH',
          body: { role: rolePrompt.to },
          schema: Me,
        }),
      );
      toast(ROLE_PROMPT.done(rolePrompt.to));
      router.push(rolePrompt.path);
      void refreshBell();
    } catch {
      toast(A13.markFailed);
    } finally {
      setSwitching(false);
      setRolePrompt(null);
    }
  };

  const v3 = useNavV3();
  const pro = me?.active_role === 'professional';
  const dual = (me?.roles.length ?? 0) > 1;
  const device = deviceState();
  const pushOff = pro && device !== null && (!device.hasToken || device.permission === 'denied');

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrolled.current = e.nativeEvent.contentOffset.y > space[40];
    if (!scrolled.current && newPill) setNewPill(false);
  };

  if (staleOpen) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <AppBar variant="back" title={A13.title} onBack={() => setStaleOpen(false)} />
        <View style={styles.pad}>
          <EmptyState
            icon="search-empty"
            title={A13.staleTitle}
            body={A13.staleScreenBody}
            action={
              <Button
                label={A13.backToList}
                variant="secondary"
                onPress={() => setStaleOpen(false)}
              />
            }
          />
        </View>
      </SafeAreaView>
    );
  }

  const header = (
    <View style={styles.header}>
      {pushOff ? <PushOffBanner onTurnOn={() => offerPushPrompt('professional', 'a19')} /> : null}
      {offline && loadedAt ? (
        <View style={styles.offline}>
          <OwnsOfflineNotice />
          <Text variant="label">{A13.offlineTitle}</Text>
          <Text variant="small" tone="secondary">
            {A13.offlineBody}
          </Text>
          <Text variant="caption" tone="tertiary">
            {A13.lastUpdated(formatTime(loadedAt))}
          </Text>
        </View>
      ) : null}
    </View>
  );

  let content;
  if (status === 'loading') {
    content = (
      <View style={styles.pad}>
        <Skeleton preset="row" lines={5} />
      </View>
    );
  } else if (status === 'failed' && rows.length === 0) {
    content = (
      <View style={styles.pad}>
        <ErrorState title={A13.errorTitle} message={A13.errorBody} onRetry={() => void load()} />
      </View>
    );
  } else if (rows.length === 0) {
    content = (
      <View style={styles.pad}>
        {header}
        <EmptyState icon="notifications" title={A13.empty} body="" />
      </View>
    );
  } else {
    content = (
      <FlatList
        ref={list}
        data={groupNotices(rows, now)}
        keyExtractor={(i) =>
          i.kind === 'heading' ? `h-${i.label}` : i.kind === 'project' ? `p-${i.key}` : i.notice.id
        }
        ListHeaderComponent={header}
        onScroll={onScroll}
        scrollEventThrottle={100}
        renderItem={({ item }) =>
          item.kind === 'heading' ? (
            <Text variant="title2" style={styles.heading} accessibilityRole="header">
              {item.label}
            </Text>
          ) : item.kind === 'project' ? (
            <Text
              variant="eyebrow"
              tone="tertiary"
              numberOfLines={1}
              style={styles.project}
              accessibilityRole="header"
            >
              {item.label}
            </Text>
          ) : (
            <NotificationRow
              notice={item.notice}
              dualRole={dual}
              now={now}
              onPress={() => tap(item.notice)}
              onMore={() => setActions(item.notice)}
            />
          )
        }
        ListFooterComponent={
          cursor ? (
            <View style={styles.pad}>
              <Button
                label={A13.loadMore}
                variant="secondary"
                loading={loadingMore}
                loadingLabel={A13.loading}
                disabled={offline}
                onPress={() => void loadMore()}
              />
            </View>
          ) : null
        }
      />
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <AppBar
        variant="back"
        title={A13.title}
        action={
          unread > 0
            ? {
                label: A13.markAll,
                onPress: () => void markAll(),
                disabled: offline,
                loading: marking,
              }
            : undefined
        }
      />
      {v3 ? (
        <View style={styles.pad}>
          <InboxSegments active="updates" />
        </View>
      ) : null}
      {content}
      {newPill ? (
        <View style={styles.pill} pointerEvents="box-none">
          <Button
            label={A13.newPill}
            size="sm"
            fullWidth={false}
            onPress={() => {
              list.current?.scrollToOffset({ offset: 0, animated: true });
              setNewPill(false);
            }}
          />
        </View>
      ) : null}
      <NoticeActions
        notice={actions}
        offline={offline}
        onClose={() => setActions(null)}
        onOpen={() => {
          const n = actions;
          setActions(null);
          if (n) tap(n);
        }}
        onMarkRead={() => {
          if (actions) markOne(actions);
        }}
        onProject={(id) => {
          setActions(null);
          router.push(projectHref(id));
        }}
        onSettings={() => {
          setActions(null);
          router.push('/account/notifications');
        }}
      />
      <RolePromptDialog
        visible={rolePrompt !== null}
        to={rolePrompt?.to ?? 'professional'}
        switching={switching}
        onConfirm={() => void switchRole()}
        onCancel={() => setRolePrompt(null)}
      />
    </SafeAreaView>
  );
}

/** Tests only. */
export function resetNotificationSnapshots() {
  snapshots.clear();
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.bgPage },
  pad: { paddingHorizontal: size.gutter, paddingTop: space[16], gap: space[16] },
  header: { gap: space[12], paddingHorizontal: size.gutter, paddingTop: space[8] },
  offline: { gap: space[4], paddingVertical: space[8] },
  heading: { paddingHorizontal: size.gutter, paddingTop: space[16], paddingBottom: space[8] },
  project: { paddingHorizontal: size.gutter, paddingTop: space[12], paddingBottom: space[4] },
  pill: {
    position: 'absolute',
    top: size.appBar + space[56],
    left: 0,
    right: 0,
    alignItems: 'center',
  },
});
