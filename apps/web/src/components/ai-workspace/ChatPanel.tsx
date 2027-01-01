'use client';

/*
 * ARD 10 Chat tab (prompt 10 E "Frontend web", G): the member says what to change in their own
 * words; every reply says what it plans before anything changes. The list shows member and Tatva
 * turns from the project payload (oldest first) plus older pages from GET turns; each reply shows
 * its words, "What will change", "What stays" (when not empty) and one action line tied to the run
 * or edit it started (the same `StageIndicator` and edit stage words as the canvas). An `ask`
 * reply shows its options as buttons that send. There is no chat poller: after a send the page's
 * one poller reads the project again.
 * States: sending and planning (the POST in flight), queued, generating (stages), done, failed
 * (nothing used up when the server says so), blocked (the reply's own words), not set up, limit
 * reached, offline and consent needed.
 *
 * AI-08 (founder, 21 Dec 2026): confirm before spend. Every send carries `hold_spend`, so a message
 * that would make a new picture or an edit comes back as a proposal: the newest one shows a card with
 * its cost from the server's uses and Make it / Not now. Nothing is made and nothing is used until
 * Make it; a double press is one call and one nonce per proposal keeps a resend the same press.
 */

import {
  TURN_PROPOSAL_DECLINED,
  TURN_PROPOSAL_REPLACED,
  TURN_TEXT_MAX,
  isTurnProposal,
  type CreateTurnRequest,
  type CreateTurnResponse,
  type TurnDecisionResponse,
  type MaskSelection,
  type WorkspaceProject,
  type WorkspaceTurn,
  type WorkspaceTurnList,
} from '@tatva/contracts';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '@/components/ui/Button';
import type { MemberResult } from '@/lib/member-api';
import {
  TURNS_IN_PAYLOAD,
  actionView,
  askOptions,
  chatRefusalOf,
  chipWords,
  orderedTurns,
  proposalCost,
  type ChatRefusal,
} from './chat-model';
import { editStageLine, newNonce } from './mask-model';
import { FigureList, MemoryList, type MemoryState } from './MemoryPanel';
import { StageIndicator } from './StageIndicator';
import { editsActive, isActiveRun } from './workspace-model';
import { t } from './workspace-copy';
import styles from './workspace.module.css';

export interface ChatPanelProps {
  project: Pick<
    WorkspaceProject,
    'turns' | 'chat_state' | 'reading' | 'versions' | 'runs' | 'edits' | 'uses' | 'edit_uses'
  >;
  /** The version on screen (null on a photo-only project). */
  versionId: string | null;
  /** The area drawn in the edit mode's MaskEditor, or null (the checkbox is then not shown). */
  selection: MaskSelection | null;
  online: boolean;
  send: (body: CreateTurnRequest) => Promise<MemberResult<CreateTurnResponse>>;
  earlier: (before: string | null) => Promise<MemberResult<WorkspaceTurnList>>;
  /** AI-08: "Make it" (`yes`) or "Not now" on a proposal. */
  decide: (
    turnId: string,
    yes: boolean,
    nonce: string,
  ) => Promise<MemberResult<TurnDecisionResponse>>;
  /** Runs `go` once AI use is allowed on this photo (asks first when it is not). */
  withConsent: (go: () => void) => void;
  /** Called when a send answered "consent needed", so the page reads the AI status again. */
  onConsentNeeded?: () => void;
  onSeeVersion: (versionId: string) => void;
  onSeeDesigns: () => void;
  /** AI3-06: "What Tatva remembers" (shown above the messages when it has lines). */
  memory?: MemoryState;
}

type Draft = Omit<CreateTurnRequest, 'nonce'>;

export function ChatPanel({
  project,
  versionId,
  selection,
  online,
  send,
  earlier,
  decide,
  withConsent,
  onConsentNeeded,
  onSeeVersion,
  onSeeDesigns,
  memory,
}: ChatPanelProps) {
  const id = useId();
  const [text, setText] = useState('');
  const [sending, setSending] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<ChatRefusal | null>(null);
  const [useSelection, setUseSelection] = useState(false);
  const [older, setOlder] = useState<WorkspaceTurn[]>([]);
  /** undefined: no older page read yet; null: nothing older. */
  const [cursor, setCursor] = useState<string | null | undefined>(undefined);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const nonce = useRef<{ key: string; sig: string } | null>(null);
  const lastDraft = useRef<Draft | null>(null);
  /** AI-08: the proposal a Make it or Not now is in flight for (a ref, so a double press is one). */
  const deciding = useRef<string | null>(null);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  /** AI-08: the answer to a proposal that did not get through, for its own Try again. */
  const [lostAnswer, setLostAnswer] = useState<{ turnId: string; yes: boolean } | null>(null);
  /** AI-08: one nonce per proposal, so a resend after a lost answer is the same press. */
  const confirmNonce = useRef(new Map<string, string>());

  const turns = orderedTurns(older, project.turns ?? []);
  const notSetUp = project.chat_state !== 'on' || refusal?.kind === 'not_set_up';
  const limited = refusal?.kind === 'limit';
  const canEarlier =
    cursor === undefined ? (project.turns ?? []).length >= TURNS_IN_PAYLOAD : cursor !== null;
  const newestAssistant = [...turns].reverse().find((x) => x.role === 'assistant') ?? null;
  const inputDisabled = notSetUp;
  const sendBlocked = notSetUp || limited || !online || sending !== null || decidingId !== null;
  // AI-08: while a picture or an edit is being made, Make it waits (the server would say busy).
  const imageBusy = project.runs.some(isActiveRun) || editsActive(project);
  const hasSelection = selection !== null;

  async function doSend(draft: Draft) {
    // One nonce per send; the same one again only when this same send is retried.
    const sig = JSON.stringify(draft);
    if (!nonce.current || nonce.current.sig !== sig) nonce.current = { key: newNonce(), sig };
    lastDraft.current = draft;
    setSending(draft.text);
    setRefusal(null);
    setLostAnswer(null);
    // AI-08: a new picture or an edit comes back as a proposal; only Make it spends.
    const r = await send({ ...draft, nonce: nonce.current.key, hold_spend: true });
    setSending(null);
    if (r.ok) {
      nonce.current = null;
      lastDraft.current = null;
      setText((now) => (now.trim() === draft.text ? '' : now));
      return;
    }
    const why = chatRefusalOf(r);
    if (!(why.kind === 'send_failed' && why.network)) nonce.current = null;
    setRefusal(why);
    if (why.kind === 'consent') onConsentNeeded?.();
  }

  function submit(words: string) {
    const trimmed = words.trim();
    if (!trimmed || trimmed.length > TURN_TEXT_MAX || sendBlocked) return;
    const draft: Draft = {
      text: trimmed,
      version_id: versionId,
      ...(useSelection && selection ? { selection } : {}),
    };
    withConsent(() => void doSend(draft));
  }

  function retry() {
    // What failed was the answer to a proposal: that is sent again, not a message.
    if (lostAnswer) return onDecide(lostAnswer.turnId, lostAnswer.yes);
    const d = lastDraft.current;
    if (d) withConsent(() => void doSend(d));
  }

  /** AI-08: "Make it" (`yes`) or "Not now" on a proposal. Never two at once, never twice. */
  async function doDecide(turnId: string, yes: boolean) {
    if (deciding.current !== null || !online || notSetUp) return;
    deciding.current = turnId;
    setDecidingId(turnId);
    setRefusal(null);
    setLostAnswer(null);
    let n = confirmNonce.current.get(turnId);
    if (!n) {
      n = newNonce();
      confirmNonce.current.set(turnId, n);
    }
    const r = await decide(turnId, yes, n);
    deciding.current = null;
    setDecidingId(null);
    if (r.ok) return;
    const why = chatRefusalOf(r);
    setRefusal(why);
    setLostAnswer({ turnId, yes });
    if (why.kind === 'consent') onConsentNeeded?.();
  }

  function onDecide(turnId: string, yes: boolean) {
    if (deciding.current !== null) return;
    if (yes) withConsent(() => void doDecide(turnId, true));
    else void doDecide(turnId, false);
  }

  async function loadEarlier() {
    if (loadingEarlier) return;
    setLoadingEarlier(true);
    const known = new Set(turns.map((x) => x.id));
    let c: string | null = cursor ?? null;
    const fresh: WorkspaceTurn[] = [];
    // The first pages repeat what the payload holds; read on until something older comes.
    for (let i = 0; i < 5; i += 1) {
      const r = await earlier(c);
      if (!r.ok) break;
      for (const x of r.data.items) if (!known.has(x.id)) fresh.push(x);
      c = r.data.next;
      if (fresh.length > 0 || !c) break;
    }
    setOlder((prev) => [...fresh, ...prev]);
    setCursor(c);
    setLoadingEarlier(false);
  }

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    submit(text);
  };

  const count = text.length;
  const tooLong = text.trim().length > TURN_TEXT_MAX;

  return (
    <section className={styles.chat} aria-label={t('ws.chat.title')} data-chat="">
      {memory ? <MemoryList memory={memory} /> : null}
      {canEarlier ? (
        <button
          type="button"
          className={styles.linkButton}
          disabled={loadingEarlier}
          onClick={() => void loadEarlier()}
        >
          {t('ws.chat.earlier')}
        </button>
      ) : null}

      {turns.length === 0 && sending === null ? (
        <div className={styles.dialogFields}>
          <p className={styles.help}>{t('ws.chat.empty')}</p>
          {!notSetUp ? (
            <ul className={styles.chips} data-chat-chips="">
              {chipWords(project).map((words) => (
                <li key={words}>
                  <button type="button" className={styles.chip} onClick={() => setText(words)}>
                    {words}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <ol className={styles.chatList} data-chat-list="">
          {turns.map((turn) => (
            <TurnItem
              key={turn.id}
              turn={turn}
              project={project}
              newest={turn.id === newestAssistant?.id}
              canSend={!sendBlocked}
              onOption={submit}
              proposal={{
                deciding: decidingId,
                busy: imageBusy,
                disabled: !online || notSetUp,
                onDecide: (yes) => onDecide(turn.id, yes),
              }}
              onSeeVersion={onSeeVersion}
              onSeeDesigns={onSeeDesigns}
            />
          ))}
          {sending !== null ? (
            <li className={styles.chatTurn} data-turn-role="member" data-pending="">
              <p className={styles.meta}>{t('ws.chat.you')}</p>
              <p className={styles.chatText}>{sending}</p>
            </li>
          ) : null}
        </ol>
      )}

      {sending !== null ? (
        <p className={styles.meta} role="status" data-chat-state="planning">
          {t('ws.chat.planning')}
        </p>
      ) : null}

      <div role="status" aria-live="polite" className={styles.dialogFields}>
        {notSetUp ? (
          <p className={styles.help} data-chat-state="not_set_up">
            {t('ws.chat.not_set_up')}
          </p>
        ) : null}
        {!online && !notSetUp ? (
          <p className={styles.help} data-chat-state="offline">
            {t('ws.chat.offline')}
          </p>
        ) : null}
        {refusal?.kind === 'limit' ? (
          <p className={styles.help} data-chat-state="limit">
            {refusal.line}
          </p>
        ) : null}
        {refusal?.kind === 'paused' ? (
          <p className={styles.help} data-chat-state="paused">
            {refusal.line}
          </p>
        ) : null}
      </div>
      {refusal?.kind === 'paused' ? (
        <div className={styles.dialogFields} data-chat-state="paused">
          <div>
            <button type="button" className={styles.iconButton} onClick={retry}>
              {t('ws.chat.retry')}
            </button>
          </div>
        </div>
      ) : null}
      {refusal?.kind === 'consent' ? (
        <div className={styles.dialogFields} data-chat-state="consent">
          <p className={styles.help}>{t('ws.chat.consent')}</p>
          <div>
            <button type="button" className={styles.iconButton} onClick={retry}>
              {t('ws.chat.retry')}
            </button>
          </div>
        </div>
      ) : null}
      {refusal?.kind === 'send_failed' ? (
        <div className={styles.dialogFields} data-chat-state="send_failed">
          <p className={styles.error} role="alert">
            {t(lostAnswer ? 'ws.chat.answer_failed' : 'ws.chat.send_failed')}
          </p>
          <div>
            <button type="button" className={styles.iconButton} disabled={!online} onClick={retry}>
              {t('ws.chat.retry')}
            </button>
          </div>
        </div>
      ) : null}

      <form
        className={styles.dialogFields}
        onSubmit={(e) => {
          e.preventDefault();
          submit(text);
        }}
      >
        <label htmlFor={`${id}-input`} className={styles.label}>
          {t('ws.chat.input_label')}
        </label>
        <textarea
          id={`${id}-input`}
          className={styles.textarea}
          rows={3}
          value={text}
          placeholder={t('ws.chat.placeholder')}
          disabled={inputDisabled}
          aria-describedby={`${id}-count`}
          aria-invalid={tooLong || undefined}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          data-chat-input=""
        />
        <p id={`${id}-count`} className={`${styles.meta} ${styles.counter}`}>
          {t('ws.chat.counter', { count, max: TURN_TEXT_MAX })}
        </p>
        {hasSelection && !notSetUp ? (
          <label className={styles.row}>
            <input
              type="checkbox"
              checked={useSelection}
              onChange={(e) => setUseSelection(e.target.checked)}
              data-chat-selection=""
            />
            <span>{t('ws.chat.use_selection')}</span>
          </label>
        ) : null}
        <div>
          <button
            type="submit"
            className={styles.iconButton}
            disabled={sendBlocked || !text.trim() || tooLong}
            data-chat-send=""
          >
            {sending !== null ? t('ws.chat.sending') : t('ws.chat.send')}
          </button>
        </div>
      </form>
    </section>
  );
}

function TurnItem({
  turn,
  project,
  newest,
  canSend,
  onOption,
  proposal,
  onSeeVersion,
  onSeeDesigns,
}: {
  turn: WorkspaceTurn;
  project: ChatPanelProps['project'];
  newest: boolean;
  canSend: boolean;
  onOption: (words: string) => void;
  /** AI-08: Make it and Not now on a proposal (the newest reply only). */
  proposal: {
    deciding: string | null;
    busy: boolean;
    disabled: boolean;
    onDecide: (yes: boolean) => void;
  };
  onSeeVersion: (versionId: string) => void;
  onSeeDesigns: () => void;
}) {
  const headingId = useId();
  const member = turn.role === 'member';
  const planned = turn.planned_changes ?? [];
  const keep = turn.keep ?? [];
  const options = newest ? askOptions(turn) : [];
  const view = member ? ({ state: 'none' } as const) : actionView(turn, project);
  const proposed = isTurnProposal(turn);
  const proposedKind = turn.intent?.kind === 'edit' ? 'edit' : 'generate';
  const ended = turn.status === 'blocked' ? (turn.action?.failure_code ?? null) : null;
  const mine = proposal.deciding === turn.id;
  return (
    <li
      className={styles.chatTurn}
      data-turn-role={turn.role}
      data-turn-status={turn.status}
      aria-labelledby={headingId}
    >
      <p id={headingId} className={styles.meta}>
        {member ? t('ws.chat.you') : t('ws.chat.assistant')}
      </p>
      <p className={styles.chatText}>{turn.text}</p>
      {!member && turn.figures?.length ? <FigureList figures={turn.figures} /> : null}
      {!member && planned.length > 0 ? (
        <div data-chat-changes="">
          <p className={styles.label}>{t('ws.chat.what_changes')}</p>
          <ul className={styles.chatPoints}>
            {planned.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {!member && keep.length > 0 ? (
        <div data-chat-keep="">
          <p className={styles.label}>{t('ws.chat.what_stays')}</p>
          <ul className={styles.chatPoints}>
            {keep.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {proposed && newest ? (
        <div className={styles.chatProposal} aria-live="polite" data-chat-proposal="">
          {proposal.busy ? (
            <p className={styles.meta} data-chat-proposal-wait="">
              {t('ws.chat.proposal_wait')}
            </p>
          ) : null}
          <p className={styles.meta} data-chat-proposal-cost="">
            {proposalCost(proposedKind, proposedKind === 'edit' ? project.edit_uses : project.uses)}
          </p>
          <div className={styles.row}>
            <Button
              size="sm"
              loading={mine}
              loadingLabel={t('ws.chat.making')}
              disabled={proposal.disabled || proposal.busy || proposal.deciding !== null}
              onClick={() => proposal.onDecide(true)}
              data-chat-make-it=""
            >
              {t('ws.chat.make_it')}
            </Button>
            <button
              type="button"
              className={styles.iconButton}
              disabled={proposal.disabled || proposal.deciding !== null}
              onClick={() => proposal.onDecide(false)}
              data-chat-not-now=""
            >
              {t('ws.chat.not_now')}
            </button>
          </div>
        </div>
      ) : null}
      {proposed && !newest ? (
        <p className={styles.meta} data-chat-proposal-older="">
          {t('ws.chat.proposal_older')}
        </p>
      ) : null}
      {ended === TURN_PROPOSAL_DECLINED || ended === TURN_PROPOSAL_REPLACED ? (
        <p className={styles.meta} data-chat-proposal-ended={ended}>
          {t(
            ended === TURN_PROPOSAL_DECLINED
              ? 'ws.chat.proposal_declined'
              : 'ws.chat.proposal_replaced',
          )}
        </p>
      ) : null}
      {view.state === 'settings' ? (
        <p className={styles.meta} data-chat-action="settings">
          {view.line}
        </p>
      ) : null}
      {view.state === 'queued' ? (
        <div data-chat-action="queued">
          <p className={styles.meta}>{view.line}</p>
          {view.run ? <StageIndicator run={view.run} /> : null}
          {view.edit ? (
            <p className={styles.meta} data-edit-stage={view.edit.stage}>
              {editStageLine(view.edit.stage)}
            </p>
          ) : null}
        </div>
      ) : null}
      {view.state === 'done' ? (
        <div className={styles.row} data-chat-action="done">
          <span className={styles.meta}>{t('ws.chat.action_done')}</span>
          {view.version ? (
            <button
              type="button"
              className={styles.linkButton}
              onClick={() => onSeeVersion(view.version!.id)}
            >
              {t('ws.chat.see_version', { number: view.version.number })}
            </button>
          ) : null}
          {view.designs ? (
            <button type="button" className={styles.linkButton} onClick={onSeeDesigns}>
              {t('ws.chat.see_designs')}
            </button>
          ) : null}
        </div>
      ) : null}
      {view.state === 'failed' ? (
        <div data-chat-action="failed">
          <p className={styles.meta}>{t('ws.chat.failed')}</p>
          {view.useReturned ? <p className={styles.meta}>{t('ws.chat.use_returned')}</p> : null}
        </div>
      ) : null}
      {options.length > 0 ? (
        <div data-chat-options="">
          <p className={styles.meta}>{t('ws.chat.option_hint')}</p>
          <ul className={styles.chips}>
            {options.map((o) => (
              <li key={o}>
                <button
                  type="button"
                  className={styles.chip}
                  disabled={!canSend}
                  onClick={() => onOption(o)}
                >
                  {o}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  );
}
