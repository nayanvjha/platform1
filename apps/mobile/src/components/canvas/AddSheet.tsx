import {
  CanvasImportList,
  type CanvasImportCandidate,
  type CanvasImportTab,
  type CanvasOpResult,
} from '@tatva/contracts';
import type { scene } from '@tatva/core';
import { Icon } from '@tatva/icons/native';
import * as Crypto from 'expo-crypto';
import {
  startTransition,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentProps,
  type Ref,
} from 'react';
import { AccessibilityInfo, Image, Linking, Pressable, StyleSheet, View } from 'react-native';
import {
  addTabs,
  clusterPositions,
  settleIn,
  importBody,
  importsApi,
  MULTI_MAX,
  thumbPath,
} from '@/lib/canvas/imports';
import { API_BASE_URL } from '@/lib/config';
import { useFailedPhoto } from '@/lib/failed-photo';
import { readCache, writeCache } from '@/lib/offline-cache';
import { sessionStore } from '@/lib/session/store';
import { color, radius, space } from '@/theme';
import { Button } from '../Button';
import { SearchField } from '../SearchField';
import { SegmentTabs } from '../SegmentTabs';
import { Banner, ErrorState } from '../States';
import { Text } from '../Text';
import { ASSIST } from './board/assist-copy';
import { CanvasSheet } from './CanvasSheet';
import { IMPORT_WORDS as W } from './editing-copy';
import { SHEET_GRID } from './PinnedSheet';

/** Typing settles this long before the list is asked for again. */
const SEARCH_WAIT = 300;
const keyOf = (c: CanvasImportCandidate) => `${c.source}:${c.id}`;

/** What is shown: the list for one tab and one search. */
interface Shown {
  for: string;
  list: CanvasImportCandidate[] | 'failed';
  /** From the phone's copy: there to look at, not to add. */
  old?: boolean;
}

/** How many of the picked things are sent at the same time. */
const AT_ONCE = 4;
/** Two rows of three: as much as the sheet shows before it is made taller. */
const FIRST_CELLS = 6;
/** How long the sheet has to come up before the rest is drawn. */
const SHOWN_FIRST = 250;

/**
 * MB-03 "Add" (`mvx_moodboard_imports`): saved ideas, products, the member's photos and the
 * project's pictures in one sheet, plus Camera. A tap adds one at the middle of the view; a long press
 * starts picking (up to 12), and "Add 5" lays them out in a tidy three-column cluster. The server
 * checks the rights of each again and keeps where it came from (`props.source`).
 */
export interface AddHandle {
  open: () => void;
}

/**
 * Opens the sheet at the press. The screen's own "which sheet is open" follows a moment later: it
 * draws the whole moodboard again, and the sheet used to wait for that (MB-03 AC-1).
 */
export function AddHost({
  ref,
  visible,
  onClose,
  ...rest
}: ComponentProps<typeof AddSheet> & { ref: Ref<AddHandle> }) {
  const [early, setEarly] = useState(false);
  useImperativeHandle(ref, () => ({ open: () => setEarly(true) }), []);
  if (early && visible) setEarly(false);
  return (
    <AddSheet
      {...rest}
      visible={visible || early}
      onClose={() => {
        setEarly(false);
        onClose();
      }}
    />
  );
}

export function AddSheet({
  visible,
  onClose,
  docId,
  interior,
  inProject,
  centre,
  sc,
  offline,
  onAdded,
  onCamera,
  onSuggest,
}: {
  visible: boolean;
  onClose: () => void;
  docId: string;
  interior: boolean;
  inProject: boolean;
  /** The middle of what the member sees, in canvas units. */
  centre: { x: number; y: number };
  /** What is on the moodboard: what is added joins its page, clear of the rest. */
  sc: Map<string, scene.SceneElement>;
  offline: boolean;
  /** What the server placed, in the order picked, and how many were asked for. */
  onAdded: (results: CanvasOpResult[], asked: number) => void;
  /** Opens the camera; answers 'denied' when the member has not allowed it. */
  onCamera: () => Promise<'denied' | void>;
  /** MB-08 FR-1: Tatva AI suggestions; undefined while they are off. */
  onSuggest?: () => void;
}) {
  const tabs = addTabs(interior, inProject);
  const [tab, setTab] = useState<CanvasImportTab>(tabs[0]!.id);
  const [typed, setTyped] = useState('');
  const [words, setWords] = useState('');
  const [tries, setTries] = useState(0);
  const [shown, setShown] = useState<Shown | null>(null);
  const [picked, setPicked] = useState<CanvasImportCandidate[]>([]);
  const [busy, setBusy] = useState(false);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const searchable = W.search[tab];
  const want = `${tab}:${words}`;

  useEffect(() => {
    const t = setTimeout(() => setWords(typed.trim()), SEARCH_WAIT);
    return () => clearTimeout(t);
  }, [typed]);
  useEffect(() => {
    if (!visible) return;
    let live = true;
    const kept = `canvas-saved:${docId}`;
    const usable = (l: CanvasImportList) =>
      l.data.filter((c) => importBody(c, { x: 0, y: 0 }) !== null);
    const put = (list: Shown['list'], old = false) =>
      live && setShown({ for: want, list, ...(old ? { old } : {}) });
    void importsApi.candidates(docId, tab, words).then(
      (r) => {
        if (tab === 'boards' && !words) writeCache(kept, r);
        put(usable(r));
      },
      async () => {
        const copy = tab === 'boards' ? await readCache(kept, CanvasImportList) : null;
        if (!copy) return put('failed');
        const q = words.toLowerCase();
        put(
          usable(copy.value).filter((c) =>
            `${c.title} ${c.credit ?? ''}`.toLowerCase().includes(q),
          ),
          true,
        );
      },
    );
    return () => {
      live = false;
    };
    // Going offline or coming back asks again: the phone's copy, then the real list.
  }, [visible, docId, tab, words, want, tries, offline]);
  useEffect(() => {
    let live = true;
    void sessionStore
      .get()
      .then((t) => live && setToken(t))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  const list = shown?.for === want ? shown.list : null;
  const items = Array.isArray(list) ? list : [];
  // The sheet shows with its first rows and the rest follow: drawing every saved picture first kept
  // the sheet itself waiting (MB-03 AC-1).
  const [whole, setWhole] = useState(false);
  if (whole && !visible) setWhole(false);
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => startTransition(() => setWhole(true)), SHOWN_FIRST);
    return () => clearTimeout(t);
  }, [visible]);
  const still = busy || offline || !!shown?.old;

  const close = () => {
    setPicked([]);
    setTyped('');
    setWords('');
    setCameraDenied(false);
    onClose();
  };
  const adding = useRef(false);
  const add = async (chosen: readonly CanvasImportCandidate[]) => {
    if (adding.current || still || !chosen.length) return;
    adding.current = true;
    setBusy(true);
    const spots =
      chosen.length === 1
        ? [{ x: Math.round(centre.x - 110), y: Math.round(centre.y - 110) }]
        : clusterPositions(chosen.length, centre);
    // A few at a time: one after another, twelve took over 4 seconds on the test phone (MB-03 AC-2).
    // Kept in the order picked, whichever answers first.
    const answers: (CanvasOpResult | undefined)[] = [];
    let next = 0;
    const takeNext = async () => {
      while (next < chosen.length) {
        const i = next++;
        const body = importBody(chosen[i]!, spots[i]!);
        if (!body) continue;
        try {
          answers[i] = await importsApi.add(docId, body, Crypto.randomUUID());
        } catch {
          // One refused picture (a licence that changed) does not stop the others.
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, chosen.length) }, takeNext));
    const placed = answers.filter((r) => r !== undefined);
    const tidy = await settleIn(docId, placed, sc, centre);
    adding.current = false;
    setBusy(false);
    onAdded(tidy, chosen.length);
    if (placed.length) close();
  };
  const toggle = (c: CanvasImportCandidate) => {
    const has = picked.some((p) => keyOf(p) === keyOf(c));
    if (!has && picked.length >= MULTI_MAX)
      return AccessibilityInfo.announceForAccessibility(W.pickedMost(MULTI_MAX));
    setPicked(has ? picked.filter((p) => keyOf(p) !== keyOf(c)) : [...picked, c]);
  };

  const head = (
    <>
      {offline ? <Banner tone="neutral" title={shown?.old ? W.offlineSaved : W.offline} /> : null}
      <Button
        label={W.camera}
        icon="camera"
        variant="secondary"
        disabled={offline || busy}
        onPress={() =>
          void onCamera().then((r) => {
            if (r === 'denied') setCameraDenied(true);
            else close();
          })
        }
        testID="canvas-add-camera"
      />
      {offline ? (
        <Text variant="caption" tone="secondary">
          {W.offlineCamera}
        </Text>
      ) : null}
      {onSuggest ? (
        <Button
          label={ASSIST.title}
          variant="secondary"
          disabled={offline || busy}
          onPress={() => {
            close();
            onSuggest();
          }}
          testID="canvas-add-suggest"
        />
      ) : null}
      {tabs.length > 1 ? (
        <SegmentTabs
          items={tabs}
          value={tab}
          onChange={(t) => {
            setTab(t);
            setTyped('');
            setWords('');
          }}
        />
      ) : null}
      {searchable ? (
        <SearchField
          value={typed}
          onChangeText={setTyped}
          label={searchable}
          placeholder={searchable}
          searching={!!words && list === null}
          maxLength={80}
        />
      ) : null}
    </>
  );

  return (
    <CanvasSheet
      visible={visible}
      onClose={close}
      title={W.title}
      opensAt={SHEET_GRID}
      head={head}
      footer={
        picked.length ? (
          <>
            {picked.length === MULTI_MAX ? (
              <Text variant="caption" tone="secondary">
                {W.pickedMost(MULTI_MAX)}
              </Text>
            ) : null}
            <Button
              label={W.addMany(picked.length)}
              loading={busy}
              loadingLabel={W.adding}
              disabled={still && !busy}
              onPress={() => void add(picked)}
              testID="canvas-add-many"
            />
          </>
        ) : undefined
      }
    >
      <View style={styles.body} testID="canvas-add-sheet">
        {cameraDenied ? (
          <Banner
            tone="neutral"
            title={W.cameraDenied}
            action={
              <Button
                label={W.openSettings}
                variant="tertiary"
                onPress={() => void Linking.openSettings()}
              />
            }
          />
        ) : null}
        {list === 'failed' ? (
          <ErrorState
            title={W.failed}
            message={W.failedBody}
            onRetry={() => {
              setShown(null);
              setTries((n) => n + 1);
            }}
          />
        ) : list === null ? (
          <Waiting />
        ) : items.length === 0 ? (
          <Text variant="body" tone="secondary">
            {words && searchable ? W.noMatch(words) : (W.empty[tab] ?? W.emptyAny)}
          </Text>
        ) : (
          <>
            {picked.length ? null : (
              <Text variant="caption" tone="secondary">
                {W.hint}
              </Text>
            )}
            <View style={styles.grid}>
              {(whole ? items : items.slice(0, FIRST_CELLS)).map((c) => (
                <Cell
                  key={keyOf(c)}
                  c={c}
                  docId={docId}
                  token={token}
                  place={picked.findIndex((p) => keyOf(p) === keyOf(c))}
                  picking={picked.length > 0}
                  still={still}
                  old={!!shown?.old}
                  onPress={() => (picked.length ? toggle(c) : void add([c]))}
                  onHold={() => toggle(c)}
                />
              ))}
            </View>
          </>
        )}
      </View>
    </CanvasSheet>
  );
}

function Cell({
  c,
  docId,
  token,
  place,
  picking,
  still,
  old,
  onPress,
  onHold,
}: {
  c: CanvasImportCandidate;
  docId: string;
  token: string | null;
  /** Its place among the picked ones; -1 when it is not picked. */
  place: number;
  picking: boolean;
  still: boolean;
  old: boolean;
  onPress: () => void;
  onHold: () => void;
}) {
  const [broken, setBroken] = useFailedPhoto<boolean>(false);
  const thumb = thumbPath(docId, c);
  const title = c.title || (c.source === 'upload' ? W.untitledPhoto : W.untitled);
  // For a finish, `credit` is its family ("wood"), not a person.
  const from = c.source === 'board_item' ? c.credit : null;
  const on = place >= 0;
  return (
    <Pressable
      accessibilityRole={picking ? 'checkbox' : 'button'}
      accessibilityState={{ disabled: still, ...(picking ? { checked: on } : {}) }}
      accessibilityLabel={W.itemLabel(title, c.made_with_ai, from)}
      accessibilityHint={picking ? undefined : W.itemHint}
      accessibilityActions={[{ name: 'longpress', label: W.itemHint }]}
      onAccessibilityAction={onHold}
      disabled={still}
      onPress={onPress}
      onLongPress={onHold}
      style={[styles.cell, on && styles.cellOn, old && styles.old]}
      testID={`canvas-add-${c.id}`}
    >
      <View style={styles.thumb}>
        {thumb && token && !broken ? (
          <Image
            // A list, even of one: Android's Image sends the headers of a list only (RN 0.86).
            source={[
              {
                uri: `${API_BASE_URL}${thumb}`,
                headers: { Authorization: `Bearer ${token}` },
              },
            ]}
            testID={`canvas-thumb-${c.id}`}
            onError={() => setBroken(true)}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
          />
        ) : c.hex ? (
          // A finish's own colour, drawn as it is; not a theme colour.
          <View style={[StyleSheet.absoluteFill, { backgroundColor: c.hex }]} />
        ) : (
          <Icon name={c.file_id ? 'image' : 'sticky'} size={24} color={color.textSecondary} />
        )}
        {on ? (
          <View style={styles.count}>
            <Text variant="label" tone="onInverse">
              {place + 1}
            </Text>
          </View>
        ) : null}
      </View>
      <Text variant="caption" numberOfLines={2}>
        {title}
      </Text>
      {from || c.made_with_ai ? (
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          {from ?? W.ai}
        </Text>
      ) : null}
    </Pressable>
  );
}

/** Empty places in the shape of the grid, once loading has taken long enough to notice. */
function Waiting() {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), 300);
    return () => clearTimeout(t);
  }, []);
  return (
    <View
      style={styles.grid}
      accessible
      accessibilityState={{ busy: true }}
      accessibilityLabel="Loading"
      testID="canvas-add-waiting"
    >
      {late
        ? Array.from({ length: 9 }, (_, i) => (
            <View key={i} style={styles.cell}>
              <View style={styles.thumb} />
            </View>
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  cell: {
    width: '31%',
    minHeight: 48,
    gap: space[4],
    padding: space[4],
    borderRadius: radius.field,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  cellOn: { borderColor: color.borderSelected },
  old: { opacity: 0.6 },
  thumb: {
    width: '100%',
    aspectRatio: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.field,
    backgroundColor: color.bgSunken,
  },
  count: {
    position: 'absolute',
    top: space[4],
    right: space[4],
    minWidth: 24,
    minHeight: 24,
    paddingHorizontal: space[4],
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.ctl,
    backgroundColor: color.surfaceInverse,
  },
});
