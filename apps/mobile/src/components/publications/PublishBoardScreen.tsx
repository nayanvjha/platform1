import {
  displayNameProblem,
  PUBLICATION_DISPLAY_NAME_MAX,
  PUBLICATION_MAX_ITEMS,
  PUBLICATION_MIN_ITEMS,
  PUBLICATION_STATEMENT_VERSION,
  type BoardDetail,
  type BoardItem,
  type IneligibleReason,
  type Publication,
} from '@tatva/contracts';
import { IdempotencyKeys, shortPersonName } from '@tatva/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useAuth } from '@/lib/auth';
import { loadBoard } from '@/lib/boards';
import { useCopyLink } from '@/lib/copy-link';
import {
  isPublishable,
  livePublicationFor,
  publicationsApi,
  publishProblemOf,
  whatsAppUrl,
  type PublishProblem,
} from '@/lib/publications';
import { publicUrl } from '@/lib/share';
import { color, space } from '@/theme';
import { Button } from '../Button';
import { Checkbox } from '../Choice';
import { Dialog, useToast } from '../Overlays';
import { PushedScreen } from '../PushedScreen';
import { Banner, ErrorState, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { PUBLISH as C } from './publish-copy';

function itemLabel(item: BoardItem): string {
  if (item.kind === 'note') return item.note_text ?? C.note;
  if (item.kind === 'colour_swatch' || item.kind === 'material_swatch') {
    return C.colour(item.swatch?.name ?? '');
  }
  return item.snapshot.title ?? C.label;
}

function problemText(p: PublishProblem): string {
  switch (p.kind) {
    case 'offline':
      return C.reason_offline;
    case 'limit':
      return C.limit;
    case 'too_few':
      return C.too_few;
    case 'already':
      return C.already;
    case 'name':
      return C.name_problem;
    case 'title':
      return C.title_problem;
    case 'statement':
      return C.statement_changed;
    case 'gone':
      return C.gone;
    case 'ineligible':
      return p.items.length > 0 ? C.refused(p.items[0]!.reason) : C.failed;
    default:
      return C.failed;
  }
}

/**
 * PT-08 SCR-17: publish a board. Nothing is ticked by default; only the member's own notes, colours
 * and labels can be ticked in version 1 (the server checks again and refuses item by item). The
 * statement is the PROPOSED wording counsel confirms (CQ-05); the switches stay off in production
 * until then. A published board shows Share (WhatsApp, Copy link) and Withdraw. Offline, Publish
 * is drawn but off with the reason. TODO(UX-03): the shared states kit replaces these states.
 */
export function PublishBoardScreen({ id }: { id: string }) {
  const offline = useOffline();
  const toast = useToast();
  const copyLink = useCopyLink();
  const { state } = useAuth();
  const me = state.kind === 'signed_in' ? state.me : null;
  const keys = useRef(new IdempotencyKeys());
  const [attempt, setAttempt] = useState(0);
  const [board, setBoard] = useState<BoardDetail | null>(null);
  const [live, setLive] = useState<Publication | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [accepted, setAccepted] = useState(false);
  const [name, setName] = useState<string>(() => (me ? (shortPersonName(me.name) ?? '') : ''));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<PublishProblem | null>(null);
  const [refusals, setRefusals] = useState<Map<string, IneligibleReason>>(new Map());
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  const load = useCallback(() => {
    Promise.all([loadBoard(id), publicationsApi.list()]).then(
      ([b, list]) => {
        setBoard(b.value);
        setLive(livePublicationFor(list.data, id));
      },
      (err: unknown) => setLoadError(err),
    );
  }, [id]);
  useEffect(load, [load]);
  const retry = () => {
    setLoadError(null);
    load();
  };

  const items = board?.items ?? [];
  const publishable = items.filter(isPublishable);
  const others = items.length - publishable.length;
  const nameProblem = name.trim() !== '' && displayNameProblem(name) !== null;
  const reason = offline
    ? C.reason_offline
    : ticked.size < PUBLICATION_MIN_ITEMS
      ? C.reason_few
      : !accepted
        ? C.reason_statement
        : name.trim() === '' || nameProblem
          ? C.reason_name
          : null;

  // A changed choice is a new request: a new key, so a kept retry key never meets another body.
  const changed = () => setAttempt((n) => n + 1);
  const toggle = (itemId: string, next: boolean) => {
    changed();
    setTicked((prev) => {
      const out = new Set(prev);
      if (next && out.size < PUBLICATION_MAX_ITEMS) out.add(itemId);
      else out.delete(itemId);
      return out;
    });
    setRefusals((prev) => {
      if (!prev.has(itemId)) return prev;
      const out = new Map(prev);
      out.delete(itemId);
      return out;
    });
  };

  const publish = () => {
    if (reason || busy) return;
    setBusy(true);
    setProblem(null);
    // One key per attempt: a slow connection that retries never makes two pages (FR-9).
    const key = keys.current.keyFor(`publish:${id}:${attempt}`);
    publicationsApi
      .publish(
        {
          kind: 'board',
          board_id: id,
          item_ids: publishable.filter((i) => ticked.has(i.id)).map((i) => i.id),
          statement_version: PUBLICATION_STATEMENT_VERSION,
          statement_accepted: true,
          display_name: name.trim(),
        },
        key,
      )
      .then(
        (pub) => {
          setLive(pub);
          setAttempt((n) => n + 1);
          toast(C.published);
        },
        (err: unknown) => {
          const p = publishProblemOf(err);
          if (p.kind === 'ineligible') {
            setRefusals(new Map(p.items.map((r) => [r.item_id, r.reason])));
          }
          if (p.kind === 'already') load();
          // A refusal is final for this choice; a new choice gets a new key.
          if (p.kind !== 'failed' && p.kind !== 'offline') setAttempt((n) => n + 1);
          setProblem(p);
        },
      )
      .finally(() => setBusy(false));
  };

  const withdraw = () => {
    if (!live) return;
    setWithdrawing(true);
    publicationsApi.withdraw(live.id).then(
      () => {
        setWithdrawing(false);
        setConfirmWithdraw(false);
        setLive(null);
        setTicked(new Set());
        setAccepted(false);
        toast(C.withdrawn);
      },
      (err: unknown) => {
        setWithdrawing(false);
        setConfirmWithdraw(false);
        setProblem(publishProblemOf(err));
      },
    );
  };

  if (loadError) {
    return (
      <PushedScreen title={C.title}>
        <ErrorState
          title={C.load_failed}
          message={C.retry_message}
          error={loadError}
          onRetry={retry}
          variant="page"
        />
      </PushedScreen>
    );
  }
  if (!board) {
    return (
      <PushedScreen title={C.title}>
        <View accessibilityLabel={C.title} style={styles.gap}>
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </View>
      </PushedScreen>
    );
  }

  const banner = problem ? (
    <Banner tone={problem.kind === 'failed' ? 'danger' : 'warning'} title={problemText(problem)} />
  ) : null;

  if (live) {
    const url = publicUrl(live.share_path);
    const held = live.status === 'held';
    return (
      <PushedScreen
        title={board.name}
        banner={banner}
        sheet={
          <Dialog
            visible={confirmWithdraw}
            title={C.withdraw_title}
            body={C.withdraw_body}
            confirmLabel={C.withdraw}
            submittingLabel={C.withdrawing}
            submitting={withdrawing}
            destructive
            onConfirm={withdraw}
            onCancel={() => setConfirmWithdraw(false)}
          />
        }
      >
        <View style={styles.gap} testID="publish-live">
          <Text variant="title3" accessibilityRole="header">
            {held ? C.held : C.published}
          </Text>
          <Text tone="secondary">{held ? C.held_body : C.published_body(live.item_count)}</Text>
          <Text tone="secondary">{C.visibility}</Text>
          {!held ? (
            <View style={styles.gap}>
              <Text variant="label" accessibilityRole="header">
                {C.share_heading}
              </Text>
              {url ? (
                <>
                  <Button
                    label={C.whatsapp}
                    icon="send"
                    variant="secondary"
                    onPress={() =>
                      void Linking.openURL(whatsAppUrl(C.share_message(live.title, url))).catch(
                        () => toast(C.failed),
                      )
                    }
                    testID="publish-whatsapp"
                  />
                  <Button
                    label={C.copy}
                    icon="link"
                    variant="secondary"
                    onPress={() => void copyLink(url)}
                    testID="publish-copy"
                  />
                </>
              ) : (
                <Text tone="secondary">{C.no_link}</Text>
              )}
            </View>
          ) : null}
          <Button
            label={C.withdraw}
            variant="tertiary"
            disabled={offline}
            reason={offline ? C.reason_offline : undefined}
            onPress={() => setConfirmWithdraw(true)}
            testID="publish-withdraw"
          />
        </View>
      </PushedScreen>
    );
  }

  return (
    <PushedScreen
      title={C.title}
      subtitle={board.name}
      banner={banner}
      footer={
        <Button
          label={C.publish}
          icon="upload"
          loading={busy}
          loadingLabel={C.publishing}
          disabled={reason !== null}
          reason={reason ?? undefined}
          onPress={publish}
          testID="publish-submit"
        />
      }
    >
      <View style={styles.gap}>
        <Text tone="secondary">{C.intro}</Text>
        <Text variant="label" accessibilityRole="header">
          {C.pick_heading}
        </Text>
        {publishable.length === 0 ? (
          <Text tone="secondary">{C.none_publishable}</Text>
        ) : (
          <View style={styles.list} testID="publish-items">
            {publishable.map((item) => {
              const refused = refusals.get(item.id);
              return (
                <Checkbox
                  key={item.id}
                  label={itemLabel(item)}
                  checked={ticked.has(item.id)}
                  onChange={(next) => toggle(item.id, next)}
                  description={refused ? C.refused(refused) : undefined}
                />
              );
            })}
          </View>
        )}
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {ticked.size >= PUBLICATION_MIN_ITEMS ? C.picked_ok(ticked.size) : C.picked(ticked.size)}
        </Text>
        {others > 0 ? <Text tone="tertiary">{C.not_yet(others)}</Text> : null}

        <View style={styles.statement}>
          <Text variant="label" accessibilityRole="header">
            {C.statement_heading}
          </Text>
          <Checkbox
            label={C.statement_tick}
            description={C.statement}
            checked={accepted}
            onChange={(next) => {
              changed();
              setAccepted(next);
            }}
          />
        </View>

        <TextField
          label={C.name_label}
          helper={C.name_helper}
          value={name}
          onChangeText={(t) => {
            changed();
            setName(t);
          }}
          maxLength={PUBLICATION_DISPLAY_NAME_MAX}
          error={nameProblem || problem?.kind === 'name' ? C.name_problem : null}
          autoCapitalize="words"
          autoComplete="off"
        />
        <Text tone="secondary">{C.visibility}</Text>
      </View>
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: space[12] },
  list: { gap: space[8] },
  statement: {
    gap: space[8],
    paddingTop: space[12],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.borderSubtle,
  },
});
