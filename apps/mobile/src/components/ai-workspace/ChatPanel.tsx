/*
 * ARD 10 (prompt 10 E "Frontend app" 1, G): the Chat tab of the workspace sheet on the phone, the
 * same behaviour as the web `ChatPanel`. The member says what to change; each reply lists what will
 * change and what stays, and the action line follows the step the turn started with the existing
 * `StageIndicator` (no chat poller: after a send the one project poller reads again).
 *
 * States: empty (one line and the suggestion chips), sending and planning (while the POST is in
 * flight), queued, generating (stages), done ("See version N", "See the new designs"), failed
 * ("Nothing was used up." when true), blocked reply (its own words), not set up, limit reached,
 * offline (input off, the unsent words kept here), consent needed, send failed (Try again with the
 * same nonce, so a lost answer never makes a second turn).
 *
 * RR-5 (chat first): the state lives in `useChat`, so the screen can show the thread in the sheet
 * and the composer in the sheet's pinned footer (visible at peek height). A turn that made a
 * version shows its thumbnail (tap shows it on the canvas); one progress bubble follows the real run
 * or edit stage; a failed turn whose use was given back offers Try again (a new turn, so nothing is
 * charged twice). `ChatPanel` keeps the earlier one-piece layout for every other caller.
 *
 * Design parity P1.7 (054 to 056): a "Working on" tag above the thread while a turn's image step
 * runs, and each reply's planned changes and keeps as "Will change, N" and "Stays the same, N"
 * groups with the real state of the change (`chat-diff.ts` says what is left out and why).
 */

import { Icon } from '@tatva/icons/native';
import {
  TURN_TEXT_MAX,
  isTurnProposal,
  type CreateTurnRequest,
  type CreateTurnResponse,
  type MaskSelection,
  type TurnDecisionResponse,
  type WorkspaceProject,
  type WorkspaceTurn,
  type WorkspaceTurnList,
} from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { withTurns, type Selection, type WsResult } from '@/lib/workspace';
import { radius, size, space, typography } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import {
  PAYLOAD_TURNS,
  askOptions,
  chatAction,
  chatChips,
  chatLimitLine,
  chatRefusalOf,
  retryWords,
  wordsToMark,
  workingTurnId,
  type ChatAction,
  type ChatRefusal,
} from './chat-model';
import { CHAT_DIFF } from './chat-diff-copy';
import { chatDiff, workingOnLine, type ChatDiff, type DiffState } from './chat-diff';
import { editStageLine } from './edit-model';
import { PROPOSAL_COPY, TURN_DECLINED, TURN_REPLACED } from './proposal';
import { activeEditOf, isActiveRun } from './workspace-model';
import { FigureList, MemoryList, type MemoryState } from './MemoryList';
import { StageIndicator } from './StageIndicator';
import { t } from './workspace-copy';
import { WsButton, WsNote, WsTag, WsText } from './ws-kit';

export interface ChatPanelProps {
  project: WorkspaceProject;
  /** The version on screen (sent as `version_id`), null on a photo-only project. */
  versionId: string | null;
  offline: boolean;
  /** The area drawn in the mask editor on the version on screen, or null. */
  selection: MaskSelection | null;
  send: (body: CreateTurnRequest) => Promise<WsResult<CreateTurnResponse>>;
  /** AI-08: "Make it" and "Not now" on a proposal. */
  confirm: (turnId: string, nonce: string) => Promise<WsResult<TurnDecisionResponse>>;
  decline: (turnId: string) => Promise<WsResult<TurnDecisionResponse>>;
  /** AI-08: the cost line on a proposal card ("This uses 1 design. 19 of 20 designs left."). */
  costLine?: (kind: 'generate' | 'edit') => string;
  loadEarlier: (before: string | null) => Promise<WsResult<WorkspaceTurnList>>;
  onSeeVersion: (versionId: string) => void;
  onSeeDesigns: () => void;
  /** RR-5: a thumbnail in the thread was tapped (shows that version or concept on the canvas). */
  onSelect?: (s: Selection) => void;
  /** Opens the AI consent sheet; `run` goes after "Agree and continue". */
  askConsent: (run: () => void, onCancel?: () => void) => void;
  onFocus?: () => void;
  /** AI3-06: "What Tatva remembers" (shown above the messages when it has lines). */
  memory?: MemoryState;
}

/** Where a send goes: the version on screen and the drawn area, read at send time. */
export interface ChatTarget {
  versionId: string | null;
  selection: MaskSelection | null;
}

export interface ChatInput {
  project: WorkspaceProject | null;
  offline: boolean;
  /** Design 057: the server says Tatva AI is paused, so the box says it before anything is typed. */
  paused?: boolean;
  send: (body: CreateTurnRequest) => Promise<WsResult<CreateTurnResponse>>;
  /** AI-08: "Make it" on a proposal (queues what it planned, once). */
  confirm: (turnId: string, nonce: string) => Promise<WsResult<TurnDecisionResponse>>;
  /** AI-08: "Not now" on a proposal. */
  decline: (turnId: string) => Promise<WsResult<TurnDecisionResponse>>;
  loadEarlier: (before: string | null) => Promise<WsResult<WorkspaceTurnList>>;
  askConsent: (run: () => void, onCancel?: () => void) => void;
}

export type ChatState = ReturnType<typeof useChat>;

/** RR-5: the chat's state and sends, shared by the thread and the composer. */
export function useChat({
  project: p,
  offline,
  paused = false,
  send,
  confirm,
  decline,
  loadEarlier,
  askConsent,
}: ChatInput) {
  const [text, setText] = useState('');
  const [useSelection, setUseSelection] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<ChatRefusal | null>(null);
  /** AI-08: the answer to a proposal that did not get through, for its own Try again. */
  const [lost, setLost] = useState<{ turnId: string; yes: boolean } | null>(null);
  const [earlier, setEarlier] = useState<WorkspaceTurn[]>([]);
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  /** The nonce of a send whose answer was lost: a resend of the same words reuses it. */
  const nonce = useRef<{ text: string; value: string } | null>(null);
  /** AI-08: the proposal a Make it or Not now is in flight for (a ref, so a double tap is one). */
  const deciding = useRef<string | null>(null);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  /** AI-08: one nonce per proposal, so a resend after a lost answer is the same press. */
  const confirmNonce = useRef(new Map<string, string>());

  const payloadTurns = p?.turns ?? [];
  const notSetUp = p?.chat_state === 'not_set_up' || refusal?.kind === 'not_set_up';
  const limited = refusal?.kind === 'limit';
  const sending = pending !== null || decidingId !== null;
  const inputOff = offline || notSetUp || paused || sending;
  const turns = withTurns(earlier, payloadTurns);
  const lastAssistant = [...turns].reverse().find((x) => x.role === 'assistant') ?? null;
  const count = text.length;
  const canSend = !inputOff && !limited && text.trim().length > 0 && count <= TURN_TEXT_MAX;
  const showEarlier =
    cursor === undefined ? payloadTurns.length >= PAYLOAD_TURNS : cursor !== null && cursor !== '';

  async function submit(words: string, target: ChatTarget) {
    const body = words.trim();
    if (!body || sending || offline || notSetUp || paused) return;
    const n = nonce.current?.text === body ? nonce.current.value : uuidV4();
    nonce.current = { text: body, value: n };
    const req: CreateTurnRequest = {
      text: body,
      version_id: target.versionId,
      nonce: n,
      ...(useSelection && target.selection ? { selection: target.selection } : {}),
      // AI-08: a new picture or an edit comes back as a proposal; only Make it spends.
      hold_spend: true,
    };
    setPending(body);
    setRefusal(null);
    setLost(null);
    const r = await send(req);
    setPending(null);
    if (r.ok) {
      nonce.current = null;
      if (text.trim() === body) setText('');
      setUseSelection(false);
      return;
    }
    if (r.aborted) return;
    if (r.status !== 0) nonce.current = null;
    const why = chatRefusalOf(r);
    setRefusal(why);
    // Words typed in the box stay there; an option button's words go into it for a resend.
    if (!text.trim()) setText(body);
    if (why.kind === 'consent') askConsent(() => void submit(body, target));
  }

  /** AI-08: "Make it" (`yes`) or "Not now" on a proposal. Never two at once, never twice. */
  async function decide(turnId: string, yes: boolean): Promise<boolean> {
    if (deciding.current !== null || offline || notSetUp || paused) return false;
    deciding.current = turnId;
    setDecidingId(turnId);
    setRefusal(null);
    setLost(null);
    let n = confirmNonce.current.get(turnId);
    if (!n) {
      n = uuidV4();
      confirmNonce.current.set(turnId, n);
    }
    const r = yes ? await confirm(turnId, n) : await decline(turnId);
    deciding.current = null;
    setDecidingId(null);
    if (r.ok) return true;
    if (r.aborted) return false;
    const why = chatRefusalOf(r);
    setRefusal(why);
    setLost({ turnId, yes });
    if (yes && why.kind === 'consent') askConsent(() => void decide(turnId, true));
    return false;
  }

  async function showOlder() {
    if (loadingEarlier || !p) return;
    setLoadingEarlier(true);
    let before = cursor ?? null;
    let found: WorkspaceTurn[] = [];
    // The first page starts at the newest turns, which the payload already has: keep paging
    // (a few pages at most) until something older arrives.
    for (let i = 0; i < 4; i += 1) {
      const r = await loadEarlier(before);
      if (!r.ok) {
        setLoadingEarlier(false);
        return;
      }
      const known = new Set([...earlier, ...p.turns].map((x) => x.id));
      found = r.data.items.filter((x) => !known.has(x.id));
      before = r.data.next;
      if (found.length > 0 || !before) break;
    }
    setEarlier((e) => withTurns(e, found));
    setCursor(before ?? null);
    setLoadingEarlier(false);
  }

  const offlineOrState = offline
    ? t('ws.chat.offline')
    : // While Tatva AI is paused the server also answers "not set up" for the chat: the pause is why.
      paused
      ? t('ws.chat.paused')
      : notSetUp
        ? t('ws.chat.not_set_up')
        : undefined;

  return {
    text,
    setText,
    useSelection,
    setUseSelection,
    pending,
    refusal,
    loadingEarlier,
    offline,
    notSetUp,
    limited,
    sending,
    inputOff,
    turns,
    lastAssistant,
    count,
    canSend,
    showEarlier,
    offlineOrState,
    paused: paused && !offline,
    submit,
    decide,
    decidingId,
    lost,
    showOlder,
    askConsent,
  };
}

export function ChatPanel({
  project: p,
  versionId,
  offline,
  selection,
  send,
  confirm,
  decline,
  costLine,
  loadEarlier,
  onSeeVersion,
  onSeeDesigns,
  onSelect,
  askConsent,
  onFocus,
  memory,
}: ChatPanelProps) {
  const chat = useChat({ project: p, offline, send, confirm, decline, loadEarlier, askConsent });
  const target = { versionId, selection };
  return (
    // Keyboard avoiding: the sheet's scroll view adjusts its insets for the keyboard
    // (`automaticallyAdjustKeyboardInsets`) and focusing the box opens the sheet to full, so the
    // box and Send stay above the keyboard; a second KeyboardAvoidingView here would pad twice.
    <View style={s.wrap} testID="ws-chat">
      <ChatThread
        chat={chat}
        project={p}
        target={target}
        onSeeVersion={onSeeVersion}
        onSeeDesigns={onSeeDesigns}
        onSelect={onSelect}
        {...(costLine ? { costLine } : {})}
        {...(memory ? { memory } : {})}
      />
      <ChatComposer chat={chat} target={target} onFocus={onFocus} />
    </View>
  );
}

/** RR-5: the messages, pictures, progress and notes (the sheet body). */
export function ChatThread({
  chat,
  project: p,
  target,
  onSeeVersion,
  onSeeDesigns,
  onSelect,
  onMarkPart,
  refine = false,
  memory,
  costLine,
  onMade,
}: {
  chat: ChatState;
  project: WorkspaceProject;
  target: ChatTarget;
  onSeeVersion: (versionId: string) => void;
  onSeeDesigns: () => void;
  onSelect?: (s: Selection) => void;
  /** Opens the marking tool with the member's words, for a change that needs its part marked. */
  onMarkPart?: (words: string) => void;
  /** Chat first (a result exists): the empty line says the chat improves this design. */
  refine?: boolean;
  /** AI3-06: "What Tatva remembers". */
  memory?: MemoryState;
  /** AI-08: the cost line on a proposal card, from the server's allowance. */
  costLine?: (kind: 'generate' | 'edit') => string;
  /** AI-08: Make it started the change (the screen brings the picture into view). */
  onMade?: (turnId: string) => void;
}) {
  const { turns, pending, refusal, offline } = chat;
  const decide = (turnId: string, yes: boolean) =>
    void chat.decide(turnId, yes).then((made) => {
      if (made && yes) onMade?.(turnId);
    });
  // What failed was the message, or the answer to a proposal: each is sent again as itself.
  const again = () =>
    chat.lost ? decide(chat.lost.turnId, chat.lost.yes) : void chat.submit(chat.text, target);
  // AI-08: while a picture or an edit is being made, Make it waits (the server would say busy).
  const imageBusy = p.runs.some(isActiveRun) || !!activeEditOf(p);
  const working = workingTurnId(turns, p);
  // P1.7 (054): what the running image step is about, from the turn's own intent.
  const workingOn = workingOnLine(turns, p);
  return (
    <View style={s.wrap} testID="ws-chat-thread">
      {workingOn ? <WsTag testID="ws-chat-working-on" label={workingOn} live /> : null}
      {memory ? <MemoryList memory={memory} /> : null}
      {chat.showEarlier ? (
        <WsButton
          testID="ws-chat-earlier"
          label={t('ws.chat.earlier')}
          variant="tertiary"
          small
          busy={chat.loadingEarlier}
          disabled={offline}
          onPress={() => void chat.showOlder()}
        />
      ) : null}

      {turns.length === 0 && !chat.sending ? (
        <View style={s.empty}>
          <WsText variant="body" tone="secondary">
            {refine ? t('ws.chat.refine_empty') : t('ws.chat.empty')}
          </WsText>
          <View style={s.chips}>
            {chatChips(p.reading?.v3).map((chip) => (
              <Pressable
                key={chip}
                accessibilityRole="button"
                accessibilityLabel={chip}
                onPress={() => chat.setText(chip)}
                style={s.chip}
                testID="ws-chat-chip"
              >
                <WsText variant="label">{chip}</WsText>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <View style={s.list}>
        {turns.map((turn) =>
          turn.role === 'member' ? (
            <MemberBubble key={turn.id} text={turn.text} />
          ) : (
            <AssistantReply
              key={turn.id}
              turn={turn}
              project={p}
              latest={turn.id === chat.lastAssistant?.id}
              working={turn.id === working}
              disabled={chat.inputOff || chat.limited}
              retry={retryWords(turns, turn.id, p)}
              mark={onMarkPart ? wordsToMark(turns, turn.id) : null}
              onMark={(w) => onMarkPart?.(w)}
              onOption={(o) => void chat.submit(o, target)}
              proposal={{
                deciding: chat.decidingId,
                disabled: chat.offline || chat.notSetUp || chat.paused,
                busy: imageBusy,
                cost: (k) => (costLine ? costLine(k) : ''),
                onDecide: (yes) => decide(turn.id, yes),
              }}
              onSeeVersion={onSeeVersion}
              onSeeDesigns={onSeeDesigns}
              onSelect={onSelect}
            />
          ),
        )}
        {pending ? (
          <>
            <MemberBubble text={pending} note={t('ws.chat.sending')} />
            <WsText variant="small" tone="secondary" live testID="ws-chat-planning">
              {t('ws.chat.planning')}
            </WsText>
          </>
        ) : null}
      </View>

      {refusal?.kind === 'limit' ? (
        <WsNote testID="ws-chat-limit" title={chatLimitLine(refusal.resetAt)} />
      ) : null}
      {refusal?.kind === 'paused' ? (
        <WsNote
          testID="ws-chat-paused"
          title={refusal.text}
          action={
            <WsButton
              testID="ws-chat-retry"
              label={t('ws.chat.retry')}
              variant="secondary"
              small
              disabled={offline}
              onPress={again}
            />
          }
        />
      ) : null}
      {refusal?.kind === 'consent' ? (
        <WsNote
          testID="ws-chat-consent"
          title={t('ws.chat.consent')}
          action={
            <WsButton
              label={t('ws.chat.retry')}
              variant="secondary"
              small
              onPress={() => chat.askConsent(again)}
            />
          }
        />
      ) : null}
      {refusal?.kind === 'network' || refusal?.kind === 'failed' ? (
        <WsNote
          testID="ws-chat-send-failed"
          tone="danger"
          title={t(chat.lost ? 'ws.chat.answer_failed' : 'ws.chat.send_failed')}
          action={
            <WsButton
              testID="ws-chat-retry"
              label={t('ws.chat.retry')}
              variant="secondary"
              small
              disabled={offline}
              onPress={again}
            />
          }
        />
      ) : null}
      {chat.offlineOrState && !chat.paused ? (
        <WsNote
          testID={offline ? 'ws-chat-offline' : 'ws-chat-not-set-up'}
          title={chat.offlineOrState}
        />
      ) : null}
    </View>
  );
}

/** RR-5: the selection tick, the box, Send and the counter (the sheet footer in chat first). */
export function ChatComposer({
  chat,
  target,
  onFocus,
  placeholder,
  onSend,
}: {
  chat: ChatState;
  target: ChatTarget;
  onFocus?: () => void;
  placeholder?: string;
  /** AI-08: replaces the Send press (the Refine line shows the plan first, then sends). */
  onSend?: () => void;
}) {
  const { inputOff, canSend, sending, offlineOrState } = chat;
  // AI-08 (blueprint 09): while a proposal waits, Make it is the only filled button on the
  // screen, so Send steps back to an outlined button. Its behaviour does not change.
  const lastReply = [...chat.turns].reverse().find((x) => x.role === 'assistant');
  const quiet = !!lastReply && isTurnProposal(lastReply);
  return (
    <View style={s.composer} testID="ws-chat-composer">
      {target.selection ? (
        <Pressable
          testID="ws-chat-use-selection"
          accessibilityRole="checkbox"
          accessibilityLabel={t('ws.chat.use_selection')}
          accessibilityState={{ checked: chat.useSelection, disabled: inputOff }}
          onPress={inputOff ? undefined : () => chat.setUseSelection((v) => !v)}
          style={s.toggle}
        >
          <View style={[s.box, chat.useSelection && s.boxOn]}>
            {chat.useSelection ? (
              <Icon name="check" size={size.iconSm} color={c.textOnAction} />
            ) : null}
          </View>
          <WsText variant="label">{t('ws.chat.use_selection')}</WsText>
        </Pressable>
      ) : null}

      <View style={s.inputRow}>
        <TextInput
          testID="ws-chat-input"
          accessibilityLabel={t('ws.chat.input_label')}
          accessibilityHint={offlineOrState}
          accessibilityState={{ disabled: inputOff }}
          value={chat.text}
          onChangeText={chat.setText}
          editable={!inputOff}
          placeholder={placeholder ?? t('ws.chat.placeholder')}
          placeholderTextColor={c.textTertiary}
          maxLength={TURN_TEXT_MAX}
          multiline
          onFocus={onFocus}
          style={[s.input, inputOff && s.inputOff]}
        />
        <Pressable
          testID="ws-chat-send"
          accessibilityRole="button"
          accessibilityLabel={sending ? t('ws.chat.sending') : t('ws.chat.send')}
          accessibilityHint={offlineOrState}
          accessibilityState={{ disabled: !canSend, busy: sending }}
          disabled={!canSend}
          onPress={() => (onSend ? onSend() : void chat.submit(chat.text, target))}
          style={[s.send, quiet && s.sendQuiet, !canSend && s.sendOff]}
        >
          {sending ? (
            <ActivityIndicator size="small" color={c.textTertiary} />
          ) : (
            <Icon
              name="arrow-up"
              size={size.iconMd}
              color={!canSend ? c.textTertiary : quiet ? c.textPrimary : c.textOnAction}
            />
          )}
        </Pressable>
      </View>
      {chat.paused ? (
        // The thread can be folded away under the pictures; the box is always on the page.
        <WsText variant="small" live testID="ws-chat-paused-now">
          {offlineOrState}
        </WsText>
      ) : chat.count > 0 ? (
        <WsText variant="caption" tone="secondary" testID="ws-chat-counter">
          {t('ws.chat.counter', { count: chat.count, max: TURN_TEXT_MAX })}
        </WsText>
      ) : null}
    </View>
  );
}

function MemberBubble({ text, note }: { text: string; note?: string }) {
  return (
    <View style={s.member} accessibilityLabel={`${t('ws.chat.you')}: ${text}`}>
      <WsText variant="body">{text}</WsText>
      {note ? (
        <WsText variant="caption" tone="secondary">
          {note}
        </WsText>
      ) : null}
    </View>
  );
}

/** RR-5: the one progress bubble, from the real run stage or the edit stage (never a timer). */
function ProgressBubble({ action }: { action: ChatAction }) {
  return (
    <View style={s.progress} testID="ws-chat-progress">
      {action.run ? (
        <StageIndicator run={action.run} />
      ) : action.edit ? (
        <WsText variant="small" tone="secondary" live testID="ws-chat-edit-stage">
          {editStageLine(action.edit)}
        </WsText>
      ) : (
        <WsText variant="small" tone="secondary" live testID="ws-chat-working">
          {t('ws.chat.working')}
        </WsText>
      )}
    </View>
  );
}

const STATE_TAG: Record<
  DiffState,
  { label: () => string; tone: 'neutral' | 'success' | 'info' | 'danger' } | null
> = {
  applied: { label: () => CHAT_DIFF.applied, tone: 'success' },
  designs: { label: () => CHAT_DIFF.designs, tone: 'success' },
  making: { label: () => CHAT_DIFF.making, tone: 'info' },
  saved: { label: () => CHAT_DIFF.saved, tone: 'neutral' },
  not_made: { label: () => CHAT_DIFF.notMade, tone: 'danger' },
  planned: null,
};

/**
 * P1.7 (054 to 056): "Will change, N" and "Stays the same, N" under a reply, each a group that
 * opens and closes. The lines are the turn's own planned changes and keeps; a tick shows only once
 * the edit or generation finished, and "New version N" only for the version an edit really made.
 * Open while the change is planned or being made, closed once applied (the reference's accepted
 * state), until the member opens or closes it.
 */
function ChangeList({ diff }: { diff: ChatDiff }) {
  const applied = diff.state === 'applied';
  const tag = STATE_TAG[diff.state];
  const changeCount = diff.changes.length + (diff.newVersion !== null ? 1 : 0);
  return (
    <View style={s.diff}>
      {changeCount > 0 ? (
        <ChangeGroup
          testID="ws-chat-changes"
          title={CHAT_DIFF.willChange(changeCount)}
          defaultOpen={!applied}
          tag={
            tag ? (
              <WsTag
                testID="ws-chat-changes-state"
                label={tag.label()}
                tone={tag.tone}
                icon={applied ? 'check' : undefined}
              />
            ) : null
          }
        >
          {diff.changes.map((x, i) => (
            <View
              key={`${i}-${x}`}
              style={s.diffRow}
              accessible
              accessibilityLabel={applied ? CHAT_DIFF.itemApplied(x) : x}
              testID="ws-chat-change-item"
            >
              {applied ? (
                <Icon name="check" size={size.iconSm} color={c.successText} />
              ) : (
                <Icon name="edit" size={size.iconSm} color={c.textSecondary} />
              )}
              <View style={s.diffText}>
                <WsText variant="small">{x}</WsText>
              </View>
            </View>
          ))}
          {diff.newVersion !== null ? (
            <View style={s.diffRow} testID="ws-chat-change-version">
              <Icon name="check" size={size.iconSm} color={c.successText} />
              <View style={s.diffText}>
                <WsText variant="small">{CHAT_DIFF.newVersion(diff.newVersion)}</WsText>
              </View>
              <WsTag label={CHAT_DIFF.newTag} />
            </View>
          ) : null}
        </ChangeGroup>
      ) : null}
      {diff.keep.length > 0 ? (
        <ChangeGroup
          testID="ws-chat-keep"
          title={CHAT_DIFF.staysSame(diff.keep.length)}
          defaultOpen={!applied}
        >
          {diff.keep.map((x, i) => (
            <View key={`${i}-${x}`} style={s.diffRow} testID="ws-chat-keep-item">
              <Icon name="locked" size={size.iconSm} color={c.textSecondary} />
              <View style={s.diffText}>
                <WsText variant="small">{x}</WsText>
              </View>
            </View>
          ))}
        </ChangeGroup>
      ) : null}
    </View>
  );
}

function ChangeGroup({
  title,
  defaultOpen,
  tag,
  testID,
  children,
}: {
  title: string;
  defaultOpen: boolean;
  tag?: ReactNode;
  testID: string;
  children: ReactNode;
}) {
  // Null until the member presses the header, so the default follows the turn's state as it moves.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? defaultOpen;
  return (
    <View style={s.group} testID={testID}>
      <View style={s.groupHead}>
        <Pressable
          testID={`${testID}-toggle`}
          accessibilityRole="button"
          accessibilityLabel={open ? CHAT_DIFF.hide(title) : CHAT_DIFF.show(title)}
          accessibilityState={{ expanded: open }}
          onPress={() => setChosen(!open)}
          style={s.groupToggle}
        >
          <Icon
            name={open ? 'chevron-down' : 'chevron-right'}
            size={size.iconSm}
            color={c.textSecondary}
          />
          <WsText variant="label">{title}</WsText>
        </Pressable>
        {tag}
      </View>
      {open ? <View style={s.points}>{children}</View> : null}
    </View>
  );
}

function AssistantReply({
  turn,
  project,
  latest,
  working,
  disabled,
  retry,
  mark,
  onMark,
  onOption,
  proposal,
  onSeeVersion,
  onSeeDesigns,
  onSelect,
}: {
  turn: WorkspaceTurn;
  project: WorkspaceProject;
  latest: boolean;
  /** RR-5: this turn holds the thread's one progress bubble. */
  working: boolean;
  disabled: boolean;
  /** RR-5: the member words Try again sends again, only when nothing would be charged twice. */
  retry: string | null;
  /** The words to open the marking tool with, or null when this reply does not ask for it. */
  mark: string | null;
  onMark: (words: string) => void;
  onOption: (o: string) => void;
  /** AI-08: Make it and Not now on a proposal (the newest reply only). */
  proposal: {
    deciding: string | null;
    disabled: boolean;
    /** An image step is running: Make it waits for it (Not now still works). */
    busy: boolean;
    cost: (kind: 'generate' | 'edit') => string;
    onDecide: (yes: boolean) => void;
  };
  onSeeVersion: (id: string) => void;
  onSeeDesigns: () => void;
  onSelect?: (s: Selection) => void;
}) {
  const action = chatAction(turn, project);
  const proposed = isTurnProposal(turn);
  const proposedKind = turn.intent?.kind === 'edit' ? 'edit' : 'generate';
  const ended = turn.status === 'blocked' ? (turn.action?.failure_code ?? null) : null;
  const options = latest ? askOptions(turn) : [];
  const diff = chatDiff(turn, project);
  return (
    <View style={s.reply} testID={`ws-chat-reply-${turn.id}`}>
      <View style={s.who}>
        <Icon name="ai" size={size.iconSm} color={c.textLink} />
        <WsText variant="eyebrow" tone="secondary">
          {t('ws.chat.assistant')}
        </WsText>
      </View>
      <WsText variant="body">{turn.text}</WsText>
      {turn.figures?.length ? <FigureList figures={turn.figures} /> : null}
      {diff && !(proposed && latest) ? <ChangeList diff={diff} /> : null}
      {proposed && latest ? (
        // Spec 09 section 4: what changes, what stays, the cost and the two answers in one card.
        <View style={s.proposal} testID="ws-chat-proposal" accessibilityLiveRegion="polite">
          {diff ? <ChangeList diff={diff} /> : null}
          {proposal.busy ? (
            <WsText variant="small" tone="secondary" testID="ws-chat-proposal-wait">
              {PROPOSAL_COPY.wait}
            </WsText>
          ) : null}
          {proposal.cost(proposedKind) ? (
            <WsText variant="small" tone="secondary" testID="ws-chat-proposal-cost">
              {proposal.cost(proposedKind)}
            </WsText>
          ) : null}
          <View style={s.answers}>
            <WsButton
              testID="ws-chat-make-it"
              label={proposal.deciding === turn.id ? PROPOSAL_COPY.making : PROPOSAL_COPY.make}
              small
              busy={proposal.deciding === turn.id}
              disabled={proposal.disabled || proposal.busy || proposal.deciding !== null}
              onPress={() => proposal.onDecide(true)}
            />
            <WsButton
              testID="ws-chat-not-now"
              label={PROPOSAL_COPY.notNow}
              variant="tertiary"
              small
              disabled={proposal.disabled || proposal.deciding !== null}
              onPress={() => proposal.onDecide(false)}
            />
          </View>
        </View>
      ) : null}
      {proposed && !latest ? (
        <WsText variant="small" tone="secondary" testID="ws-chat-proposal-older">
          {PROPOSAL_COPY.older}
        </WsText>
      ) : null}
      {ended === TURN_DECLINED || ended === TURN_REPLACED ? (
        <WsText variant="small" tone="secondary" testID="ws-chat-proposal-ended">
          {ended === TURN_DECLINED ? PROPOSAL_COPY.declined : PROPOSAL_COPY.replaced}
        </WsText>
      ) : null}
      {latest && mark !== null ? (
        <View style={s.chips}>
          <WsButton
            testID="ws-chat-mark"
            label={t('ws.chat.mark_part')}
            variant="secondary"
            small
            disabled={disabled}
            onPress={() => onMark(mark)}
          />
        </View>
      ) : null}
      {options.length > 0 ? (
        <View style={s.points}>
          <WsText variant="caption" tone="secondary">
            {t('ws.chat.option_hint')}
          </WsText>
          <View style={s.chips}>
            {options.map((o) => (
              <WsButton
                key={o}
                testID="ws-chat-option"
                label={o}
                variant="secondary"
                small
                disabled={disabled}
                onPress={() => onOption(o)}
              />
            ))}
          </View>
        </View>
      ) : null}
      {action.line ? (
        <WsText variant="small" tone="secondary" live testID="ws-chat-action">
          {action.line}
        </WsText>
      ) : null}
      {working ? <ProgressBubble action={action} /> : null}
      {action.pictures.length > 0 ? (
        <View style={s.pictures} testID="ws-chat-pictures">
          {action.pictures.map((pic) => (
            <Pressable
              key={pic.fileId}
              testID="ws-chat-picture"
              accessibilityRole="button"
              accessibilityLabel={pic.label}
              accessibilityHint={t('ws.chat.picture_hint')}
              onPress={() => {
                if (onSelect) onSelect(pic.select);
                else if (pic.select.kind === 'version') onSeeVersion(pic.select.versionId);
                else onSeeDesigns();
              }}
              style={s.picture}
            >
              <PrivateImage
                fileId={pic.fileId}
                variant="thumb"
                style={s.pictureImage}
                label={pic.label}
              />
              <WsText variant="caption" tone="secondary">
                {pic.label}
              </WsText>
            </Pressable>
          ))}
        </View>
      ) : null}
      {action.seeVersion ? (
        <WsButton
          testID="ws-chat-see-version"
          label={t('ws.chat.see_version', { number: action.seeVersion.number })}
          variant="secondary"
          small
          onPress={() => onSeeVersion(action.seeVersion!.id)}
        />
      ) : null}
      {action.seeDesigns ? (
        <WsButton
          testID="ws-chat-see-designs"
          label={t('ws.chat.see_designs')}
          variant="secondary"
          small
          onPress={onSeeDesigns}
        />
      ) : null}
      {action.failed ? (
        <View accessibilityRole="alert" testID="ws-chat-failed">
          <WsText variant="small" tone="danger">
            {t('ws.chat.failed')}
          </WsText>
          {action.returned ? (
            <WsText variant="small" tone="secondary">
              {t('ws.chat.use_returned')}
            </WsText>
          ) : null}
          {retry ? (
            <WsButton
              testID="ws-chat-turn-retry"
              label={t('ws.chat.retry')}
              variant="secondary"
              small
              disabled={disabled}
              onPress={() => onOption(retry)}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  // AI-08: the proposal card (blueprint 09: semantic surface, border and radius only).
  proposal: {
    gap: space[12],
    padding: space[16],
    borderRadius: radius.card,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
    backgroundColor: c.surfaceCard,
  },
  answers: { gap: space[4] },
  who: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  wrap: { gap: space[12], paddingVertical: space[8] },
  composer: { gap: space[8] },
  empty: { gap: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  chip: {
    minHeight: size.touch,
    justifyContent: 'center',
    paddingHorizontal: space[12],
    borderRadius: radius.ctl,
    borderWidth: size.hairline,
    borderColor: c.borderControl,
    backgroundColor: c.surfaceCard,
  },
  list: { gap: space[12] },
  member: {
    alignSelf: 'flex-end',
    maxWidth: '80%',
    gap: space[2],
    padding: space[12],
    borderRadius: radius.card,
    backgroundColor: c.surfaceSelected,
  },
  // Spec 09 section 3: Tatva AI answers on the page itself, with no box around the words.
  reply: { gap: space[8] },
  points: { gap: space[4] },
  diff: { gap: space[4] },
  group: {
    gap: space[4],
    paddingTop: space[4],
    borderTopWidth: size.hairline,
    borderTopColor: c.borderSubtle,
  },
  groupHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[8],
  },
  groupToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    minHeight: size.touch,
    flexShrink: 1,
  },
  diffRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space[8] },
  diffText: { flex: 1 },
  progress: {
    padding: space[8],
    borderRadius: radius.tile,
    backgroundColor: c.bgSubtle,
  },
  pictures: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  picture: { gap: space[4], minWidth: size.touch, minHeight: size.touch },
  pictureImage: {
    width: space[80] + space[24],
    height: space[80],
    borderRadius: radius.xs,
    backgroundColor: c.bgSunken,
  },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space[8], minHeight: size.touch },
  box: {
    width: space[24],
    height: space[24],
    borderRadius: radius.xs,
    borderWidth: size.hairline,
    borderColor: c.borderControl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: c.actionPrimary, borderColor: c.actionPrimary },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space[8] },
  input: {
    ...typography.body,
    flex: 1,
    color: c.textPrimary,
    minHeight: size.field,
    maxHeight: space[80] + space[40],
    paddingHorizontal: space[12],
    paddingVertical: space[8],
    borderRadius: radius.field,
    borderWidth: size.hairline,
    borderColor: c.borderControl,
    backgroundColor: c.surfaceCard,
  },
  inputOff: { backgroundColor: c.bgSunken },
  // 44 points at least (prompt 10 E "Frontend app": send button 44 points).
  send: {
    width: size.touch,
    height: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.round,
    backgroundColor: c.actionPrimary,
  },
  sendOff: { backgroundColor: c.bgSunken },
  sendQuiet: {
    backgroundColor: c.surfaceCard,
    borderWidth: size.hairline,
    borderColor: c.borderControl,
  },
});
