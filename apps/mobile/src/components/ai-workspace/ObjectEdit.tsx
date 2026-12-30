/*
 * AI-05 (`mvx_ai_object_edit`) on the phone: change one object in a finished picture. Tap it, pick it
 * from the list, type its name or mark it; say Remove, Replace, Change material or Change colour;
 * see the result beside the picture it came from; then Apply or Discard. The words, the lock rule and
 * the body of the press come from contracts, the same on both.
 *
 * What spends: only Preview, with the cost written under it. Finding objects, choosing, Apply,
 * Discard, Undo and Redo spend nothing. A double tap is one press (the ref is set before any
 * await), and a press whose answer was lost is sent again with the same key, so the server answers
 * with the edit it already has.
 *
 * A preview is a version that is not current: Apply makes it current and the next edit starts from
 * it, Discard goes back. Undo and Redo move between the pictures of this visit; none is deleted.
 */

import {
  OBJECT_EDIT_COPY as C,
  OBJECT_VERBS,
  OBJECT_WORDS_MAX,
  answerLost,
  findObject,
  lockFor,
  objectEditBody,
  objectEditDone,
  objectEditMissing,
  objectEditRefusal,
  objectName,
  sameObjectEdit,
  type EditRegionRequest,
  type ObjectEditDraft,
  type ObjectVerb,
  type RedesignVersion,
  type RedesignVersionList,
  type WorkspaceLocks,
  type WorkspaceProject,
} from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { HonestyLabel } from '@/components/states/StateKit';
import { useRef, useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import type { WorkspaceProjectHook } from '@/lib/workspace';
import { radius, size, space, typography } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import {
  activeEditOf,
  editFailed,
  editFailureLine,
  editRefusalOf,
  editStageLine,
  limitLine,
  opsPaint,
  opsToSelection,
  segmentsView,
  selectedLabels,
  toggleSegment,
  type BrushSize,
} from './edit-model';
import { MaskEditor, useMaskHistory, type MaskTool } from './MaskEditor';
import { PROPOSAL_COPY } from './proposal';
import { t } from './workspace-copy';
import { versionName } from './workspace-model';
import { ReplaceProducts } from './ReplaceProducts';
import { WsButton, WsChips, WsNote, WsSection, WsText } from './ws-kit';

const NONE = 'none';

export interface ObjectEditPieces {
  open: boolean;
  /** The picture with its objects to tap or mark; null while a preview is shown beside its base. */
  canvas: ReactNode;
  overlay: ReactNode;
  settings: (openFull?: () => void) => ReactNode;
  footer: ReactNode;
  /** Changes when the panel has something to show: a chosen object, or what a move did. */
  raise: string | null;
}

export function useObjectEdit({
  ws,
  online,
  withConsent,
  askConsent,
  reloadAi,
  onCompare,
  editsLeft,
  locks,
  products = false,
  productSearch = false,
  onMore,
}: {
  ws: Pick<
    WorkspaceProjectHook,
    'startEdit' | 'startSegments' | 'select' | 'restore' | 'removeVersion' | 'branch'
  >;
  online: boolean;
  withConsent: (run: () => void) => void;
  askConsent: (run: () => void, onCancel?: () => void) => void;
  reloadAi: () => void;
  onCompare: (on: boolean) => void;
  /** The server's edit allowance, when it is known. */
  editsLeft: { remaining: number; limit: number } | null;
  locks: WorkspaceLocks | null;
  /** The product catalogue is on, so "Replace with" can name a listed product. */
  products?: boolean;
  /** Product search is on too, so the list has a search box. */
  productSearch?: boolean;
  /** The full editor (add something, the light, keep parts), for what this screen does not do. */
  onMore: (version: RedesignVersion) => void;
}): {
  start: (version: RedesignVersion) => void;
  pieces: (p: WorkspaceProject) => ObjectEditPieces;
} {
  /** The pictures of this visit, in order: the one it began on, then each applied edit (FR-6, FR-9). */
  const [trail, setTrail] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const [verb, setVerb] = useState<ObjectVerb | null>(null);
  const [words, setWords] = useState('');
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [tool, setTool] = useState<MaskTool>('tap');
  const [brush, setBrush] = useState<BrushSize>('large');
  const history = useMaskHistory();
  const [sending, setSending] = useState(false);
  const [lost, setLost] = useState(false);
  const [chainFull, setChainFull] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const [watched, setWatched] = useState<{ id: string; draft: ObjectEditDraft } | null>(null);
  const [handled, setHandled] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const inFlight = useRef(false);
  const moveInFlight = useRef(false);
  /** The body of a press whose answer was lost: only that very body is ever sent again. */
  const lostBody = useRef<EditRegionRequest | null>(null);

  const forget = () => {
    lostBody.current = null;
    setLost(false);
    setNote(null);
    setChainFull(false);
  };
  /** Any new choice makes a new press: a lost one is never sent again with other choices. */
  const choose = (set: () => void) => {
    forget();
    setSaid(null);
    set();
  };
  const clearDraft = () => {
    forget();
    history.clear();
    setVerb(null);
    setWords('');
    setName('');
    setPhoto(null);
    setWatched(null);
    setTool('tap');
  };
  const start = (v: RedesignVersion) => {
    clearDraft();
    setSaid(null);
    setTrail([v.id]);
    setAt(0);
  };

  function pieces(p: WorkspaceProject): ObjectEditPieces {
    const version = p.versions.find((v) => v.id === trail[at]) ?? null;
    if (!version)
      return {
        open: false,
        canvas: null,
        overlay: null,
        settings: () => null,
        footer: null,
        raise: null,
      };

    const segView = segmentsView(p.segments, version.id);
    const items = segView === 'ready' ? (p.segments?.items ?? []) : [];
    const segRun = segView === 'ready' ? (p.segments?.run_id ?? null) : null;
    const active = activeEditOf(p);
    const edit = (watched && p.edits.find((e) => e.id === watched.id)) || null;
    const running = edit !== null && active?.id === edit.id;
    const made = edit?.status === 'done' ? edit.result_version_id : null;

    // The preview is ready: show it beside the picture it was made from, once.
    if (edit && made && handled !== edit.id) {
      setHandled(edit.id);
      ws.select({ kind: 'version', versionId: made });
      onCompare(true);
    }

    const picked = selectedLabels(history.ops);
    const only = picked.length === 1 && history.ops.length === 1 ? picked[0]! : null;
    const selection = opsPaint(history.ops) ? opsToSelection(history.ops) : null;
    const draft: ObjectEditDraft = {
      verb,
      words,
      label: only ?? (name.trim() || null),
      selection,
      referenceId: verb === 'replace' ? photo : null,
    };
    const refs = p.references.filter((r) => r.status === 'ready');
    // Said at once when the picture on screen is the one that was locked; the server always checks.
    const locked =
      only !== null && locks?.source_version_id === version.id && lockFor(only, locks.locks);

    const select = (label: string) => {
      if (!segRun) return;
      choose(() => {
        setName('');
        history.set(only === label ? [] : toggleSegment([], segRun, label));
      });
    };
    const byName = () => {
      const found = findObject(name, items);
      if (found) select(found);
      else setNote(segView === 'ready' ? C.notFound : C.chooseObject);
    };

    async function send() {
      if (inFlight.current) return;
      // The very same edit after a lost answer keeps its key; any other choice is a new press.
      const next = objectEditBody(draft, { base_version_id: version!.id, nonce: uuidV4() });
      const kept = lostBody.current;
      const body = kept && next && sameObjectEdit(kept, next) ? kept : next;
      if (!body) return;
      inFlight.current = true;
      setSending(true);
      setNote(null);
      setSaid(null);
      const r = await ws.startEdit(body);
      inFlight.current = false;
      setSending(false);
      if (r.ok) {
        forget();
        setWatched({ id: r.data.edit_id, draft });
        return;
      }
      if (answerLost(r)) {
        lostBody.current = body;
        setLost(true);
        if (!r.aborted) setNote(C.lost);
        return;
      }
      lostBody.current = null;
      setLost(false);
      setChainFull(objectEditRefusal(r)?.chainFull === true);
      const why = editRefusalOf(r);
      if (why.kind === 'consent') {
        reloadAi();
        askConsent(() => void send());
        return;
      }
      setNote(why.kind === 'not_set_up' ? C.notSetUp : why.text);
    }

    async function find() {
      if (finding) return;
      setFinding(true);
      setNote(null);
      const r = await ws.startSegments({ version_id: version!.id });
      setFinding(false);
      if (!r.ok && !r.aborted)
        setNote(r.status === 404 || r.code === 'AI_DISABLED' ? C.noFind : editRefusalOf(r).text);
    }

    /** Apply, Undo and Redo: one move of the current picture at a time; nothing is deleted. */
    async function move(
      run: () => ReturnType<typeof ws.restore>,
      then: (list: RedesignVersionList) => void,
    ) {
      if (moveInFlight.current) return;
      moveInFlight.current = true;
      setMoving(true);
      const r = await run();
      moveInFlight.current = false;
      setMoving(false);
      if (r.ok) then(r.data);
      else if (!r.aborted) setNote(editRefusalOf(r).text);
    }
    const showOn = (id: string) => {
      const v = p.versions.find((x) => x.id === id);
      onCompare(false);
      ws.select(v?.kind === 'original' ? { kind: 'original' } : { kind: 'version', versionId: id });
    };
    const apply = () =>
      made &&
      void move(
        () => ws.restore(made),
        () => {
          showOn(made);
          setTrail([...trail.slice(0, at + 1), made]);
          setAt(at + 1);
          clearDraft();
          setSaid(C.applied);
        },
      );
    /** AI-05 FR-3: Discard takes the preview away, so it does not stand among the versions. */
    const discard = () =>
      made &&
      void move(
        () => ws.removeVersion(made),
        () => {
          showOn(version.id);
          clearDraft();
        },
      );
    const step = (to: number, line: string) => {
      const id = trail[to];
      if (id)
        void move(
          () => ws.restore(id),
          () => {
            showOn(id);
            setAt(to);
            clearDraft();
            setSaid(line);
          },
        );
    };
    const newStart = () =>
      void move(
        () => ws.branch(version.id),
        (r) => {
          // The new version is the project's current picture: the twenty edits start again there.
          clearDraft();
          setSaid(null);
          if (r.current_version_id) {
            setTrail([r.current_version_id]);
            setAt(0);
            showOn(r.current_version_id);
          }
        },
      );

    const canvas = made ? null : (
      <MaskEditor
        fileId={version.file_id}
        label={versionName(version)}
        history={history}
        tool={tool === 'tap' && items.length === 0 ? 'brush' : tool}
        onTool={setTool}
        brush={brush}
        onBrush={setBrush}
        segments={items}
        segmentRunId={segRun}
        onToggleSegment={select}
      />
    );

    const verbs = (openFull?: () => void) => (
      <WsSection title={only ? objectName(only) : selection ? C.marked : C.title}>
        <WsChips
          testID="object-verbs"
          label={C.title}
          options={OBJECT_VERBS.map((v) => ({ value: v, label: C.verbs[v] }))}
          value={verb ?? (NONE as ObjectVerb)}
          onChange={(v) => {
            choose(() => setVerb(v));
            // The words box is under these, out of reach on a half-open sheet.
            if (v !== 'remove') openFull?.();
          }}
        />
        {verb && verb !== 'remove' ? (
          <>
            <WsText variant="label">{C.words[verb]}</WsText>
            <TextInput
              testID="object-words"
              accessibilityLabel={C.words[verb]}
              value={words}
              maxLength={OBJECT_WORDS_MAX}
              placeholder={C.examples[verb]}
              placeholderTextColor={c.textTertiary}
              onChangeText={(v) => choose(() => setWords(v))}
              style={s.input}
            />
          </>
        ) : null}
        {verb === 'replace' && products ? (
          <ReplaceProducts
            key={only ?? NONE}
            object={only}
            words={words}
            online={online}
            search={productSearch}
            onPick={(line) => choose(() => setWords(line))}
          />
        ) : null}
        {verb === 'replace' && refs.length > 0 ? (
          <WsChips
            testID="object-photo"
            label={C.photo}
            options={[
              { value: NONE, label: C.noPhoto },
              ...refs.map((r, i) => ({ value: r.id, label: t('ws.refs.alt', { n: i + 1 }) })),
            ]}
            value={photo ?? NONE}
            onChange={(v) => choose(() => setPhoto(v === NONE ? null : v))}
          />
        ) : null}
      </WsSection>
    );

    const picker = (openFull?: () => void) => (
      <>
        {/* First, so the four actions are in sight as soon as an object is chosen. */}
        {selection ? verbs(openFull) : null}
        <WsText variant="small" tone="secondary">
          {C.intro}
        </WsText>
        {segView === 'none' || segView === 'failed' ? (
          <WsButton
            testID="object-find"
            label={finding ? C.finding : C.find}
            hint={C.findNote}
            variant="secondary"
            busy={finding}
            disabled={!online}
            onPress={() => withConsent(() => void find())}
          />
        ) : items.length === 0 ? (
          <WsText variant="small" live testID="object-find-state">
            {segView === 'loading' ? C.finding : segView === 'ready' ? C.noneFound : C.noFind}
          </WsText>
        ) : (
          <>
            <WsChips
              testID="object-list"
              label={C.listLabel}
              options={items.map((o) => ({ value: o.label, label: objectName(o.label) }))}
              value={only ?? NONE}
              onChange={select}
            />
            <TextInput
              testID="object-name"
              accessibilityLabel={C.nameLabel}
              value={name}
              maxLength={60}
              placeholder={C.namePlaceholder}
              placeholderTextColor={c.textTertiary}
              returnKeyType="done"
              onFocus={openFull}
              onChangeText={(v) => choose(() => setName(v))}
              onSubmitEditing={byName}
              style={s.input}
            />
            {name.trim() !== '' ? (
              <WsButton
                testID="object-name-choose"
                label={C.choose}
                variant="secondary"
                small
                onPress={byName}
              />
            ) : null}
          </>
        )}
        <WsButton
          testID="object-more"
          label={C.more}
          variant="tertiary"
          small
          onPress={() => {
            setTrail([]);
            clearDraft();
            onMore(version);
          }}
        />
      </>
    );

    const settings = (openFull?: () => void) => (
      <View style={s.root} testID="object-panel">
        <View style={s.head}>
          <WsText variant="title3" header>
            {C.title}
          </WsText>
          <View style={s.row}>
            {trail.length > 1 && !made ? (
              <>
                <WsButton
                  testID="object-undo"
                  label={C.undo}
                  variant="tertiary"
                  small
                  disabled={!online || moving || running || at === 0}
                  onPress={() => step(at - 1, C.undone)}
                />
                <WsButton
                  testID="object-redo"
                  label={C.redo}
                  variant="tertiary"
                  small
                  disabled={!online || moving || running || at >= trail.length - 1}
                  onPress={() => step(at + 1, C.redone)}
                />
              </>
            ) : null}
            <WsButton
              testID="object-close"
              label={trail.length > 1 ? C.close : C.cancel}
              variant="tertiary"
              small
              onPress={() => {
                if (made) showOn(version.id);
                setTrail([]);
                clearDraft();
                setSaid(null);
              }}
            />
          </View>
        </View>
        {online ? null : <WsNote testID="object-offline" title={C.offline} />}
        {said ? (
          <WsText variant="small" live testID="object-said">
            {said}
          </WsText>
        ) : null}
        {note ? (
          <WsNote
            testID="object-note"
            tone="danger"
            title={note}
            body={note === C.locked || note === C.lockedWhole ? t('ws.lock.where') : undefined}
            action={
              chainFull ? (
                <WsButton
                  testID="object-start-new"
                  label={C.startNew}
                  small
                  busy={moving}
                  disabled={!online}
                  onPress={newStart}
                />
              ) : undefined
            }
          />
        ) : null}
        {locked ? (
          <WsNote testID="object-locked" title={C.locked} body={t('ws.lock.where')} />
        ) : null}
        {edit && editFailed(edit) ? (
          <WsNote
            testID="object-failed"
            tone="danger"
            title={edit.use_returned ? C.failed : editFailureLine(edit)}
          />
        ) : null}
        {made && watched ? (
          <View style={s.gap} testID="object-result">
            <WsText variant="body" live>
              {objectEditDone(watched.draft)}
            </WsText>
            <HonestyLabel kind="ai_concept" />
            <WsButton
              testID="object-discard"
              label={C.discard}
              variant="secondary"
              small
              disabled={moving || !online}
              onPress={discard}
            />
            <WsButton
              testID="object-again"
              label={C.tryAgain}
              variant="tertiary"
              small
              onPress={() => {
                showOn(version.id);
                setWatched(null);
                forget();
              }}
            />
          </View>
        ) : (
          picker(openFull)
        )}
      </View>
    );

    const left = editsLeft?.remaining ?? p.edit_uses?.remaining ?? null;
    const reason = !online
      ? C.offline
      : p.edits_state === 'not_set_up'
        ? C.notSetUp
        : sending || running
          ? C.previewing
          : active
            ? C.busy
            : lost && !objectEditMissing(draft)
              ? null
              : locked
                ? C.locked
                : left === 0
                  ? limitLine(p.edit_uses?.reset_at ?? null)
                  : objectEditMissing(draft);
    const cost = `${C.cost}${
      left === null
        ? ''
        : ` ${editsLeft ? PROPOSAL_COPY.editsLeft(left, editsLeft.limit) : PROPOSAL_COPY.left(left)}`
    }`;
    const footer = made ? (
      <View style={s.gap}>
        <WsButton
          testID="object-apply"
          label={C.apply}
          busy={moving}
          disabled={!online}
          onPress={() => void apply()}
        />
      </View>
    ) : (
      <View style={s.gap}>
        <WsButton
          testID="object-preview"
          label={sending || running ? C.previewing : lost ? C.tryAgain : C.preview}
          busy={sending || running}
          disabled={reason !== null}
          hint={reason ?? cost}
          onPress={() => withConsent(() => void send())}
        />
        <WsText variant="caption" tone="secondary" testID="object-cost">
          {reason ?? `${cost} ${C.previewNote}`}
        </WsText>
      </View>
    );

    const overlay =
      running && edit ? (
        <View style={s.panel} accessibilityLiveRegion="polite" testID="object-stage">
          <WsText variant="body" live>
            {editStageLine(edit)}
          </WsText>
        </View>
      ) : null;

    const raise = said ? `said ${at} ${said}` : only ? `object ${only}` : null;
    return { open: true, canvas: running ? null : canvas, overlay, settings, footer, raise };
  }

  return { start, pieces };
}

const s = StyleSheet.create({
  root: { gap: space[16] },
  gap: { gap: space[8] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[4] },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: space[8],
  },
  input: {
    ...typography.body,
    minHeight: size.touch,
    paddingHorizontal: space[12],
    paddingVertical: space[8],
    borderRadius: radius.field,
    borderWidth: size.hairline,
    borderColor: c.borderControl,
    color: c.textPrimary,
    backgroundColor: c.surfaceCard,
  },
  panel: {
    gap: space[4],
    padding: space[12],
    borderRadius: radius.tile,
    backgroundColor: c.surfaceCard,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
});
