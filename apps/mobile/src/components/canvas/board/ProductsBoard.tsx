import {
  CATALOGUE_CATEGORY_LABEL,
  CATALOGUE_COLOUR_LABEL,
  CATALOGUE_MATERIAL_LABEL,
  CATALOGUE_ROOM_SHORTCUTS,
  CatalogueCategory,
  CatalogueColour,
  CatalogueMaterial,
  CatalogueRoom,
  type CatalogueCard,
  type MoodboardProductList,
} from '@tatva/contracts';
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { importsApi, leftBeside, settleIn } from '@/lib/canvas/imports';
import { productsApi as onBoardApi } from '@/lib/canvas/moodboard-products';
import type { useCanvasDoc } from '@/lib/canvas/use-canvas-doc';
import { productsApi, type ProductQuery } from '@/lib/products';
import { space } from '@/theme';
import { Button } from '../../Button';
import { tileWidth } from '../../products/ProductBrowseScreen';
import { ProductTile } from '../../products/ProductTile';
import { SegmentTabs } from '../../SegmentTabs';
import { Banner, Skeleton } from '../../States';
import { Text } from '../../Text';
import { CanvasSheet } from '../CanvasSheet';
import { IMPORT_WORDS } from '../editing-copy';
import { Chips } from './parts';
import { ProductDetail, type AskFor, type ProductChoice } from './ProductDetail';
import { ProductRows } from './ProductRows';
import { PRODUCT_WORDS as W } from './products-copy';

export type ProductsStart =
  { at: 'on' } | { at: 'add'; query?: ProductQuery } | { at: 'element'; id: string };
type View_ =
  | { at: 'tabs' }
  | { at: 'filters' }
  | { at: 'card'; id: string; name: string }
  | { at: 'element'; id: string };

/**
 * MB-06 (`mvx_moodboard_products`): what is on this moodboard, and more to add to it. Facts and sizes
 * come from the catalogue; no price is shown; asking the maker is the existing enquiry, which the
 * person reads and agrees to before anything is sent.
 */
export function ProductsBoard({
  visible,
  start,
  onClose,
  docId,
  canvas,
  offline,
  canAdd,
  centre,
  onAsk,
}: {
  visible: boolean;
  start: ProductsStart;
  onClose: () => void;
  docId: string;
  canvas: ReturnType<typeof useCanvasDoc>;
  offline: boolean;
  /** Adding from the catalogue needs the interior tools on the server. */
  canAdd: boolean;
  centre: { x: number; y: number };
  onAsk: (ask: AskFor) => void;
}) {
  return (
    <CanvasSheet visible={visible} onClose={onClose} title={W.title}>
      {visible ? <Body {...{ start, docId, canvas, offline, canAdd, centre, onAsk }} /> : null}
    </CanvasSheet>
  );
}

function Body({
  start,
  docId,
  canvas,
  offline,
  canAdd,
  centre,
  onAsk,
}: Omit<React.ComponentProps<typeof ProductsBoard>, 'visible' | 'onClose'>) {
  const [tab, setTab] = useState<'on' | 'add'>(start.at === 'add' && canAdd ? 'add' : 'on');
  const [view, setView] = useState<View_>(
    start.at === 'element' ? { at: 'element', id: start.id } : { at: 'tabs' },
  );
  const [query, setQuery] = useState<ProductQuery>(
    start.at === 'add' && start.query ? start.query : {},
  );
  const [said, setSaid] = useState<{ tone: 'success' | 'danger'; words: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const edit = canvas.canEdit && !offline;

  const add = async (id: string, name: string) => {
    setAdding(true);
    setSaid(null);
    try {
      const made = await importsApi.add(
        docId,
        { source: 'catalogue_product', product_id: id, ...centre },
        randomUUID(),
      );
      // Laid into the open moodboard as one step, so Undo takes it off again.
      const [settled = made] = await settleIn(docId, [made], canvas.doc?.scene, centre);
      canvas.filled([], settled);
      const beside = leftBeside([settled], canvas.doc?.scene) > 0;
      setSaid({
        tone: 'success',
        words: beside ? `${W.added(name)} ${IMPORT_WORDS.beside}` : W.added(name),
      });
      setView({ at: 'tabs' });
      setTab('on');
    } catch {
      setSaid({ tone: 'danger', words: W.addFailed });
    } finally {
      setAdding(false);
    }
  };
  const change = (id: string, props: ProductChoice) => {
    canvas.apply([{ op: 'update', id, fields: { props } }]);
    setSaid({ tone: 'success', words: W.applied });
  };

  const element = view.at === 'element' ? canvas.doc?.scene.get(view.id) : undefined;
  const productId = typeof element?.props.product_id === 'string' ? element.props.product_id : null;
  const back = (
    <Button
      label={W.back}
      icon="back"
      size="md"
      variant="tertiary"
      fullWidth={false}
      onPress={() => {
        setSaid(null);
        setView({ at: 'tabs' });
      }}
    />
  );

  return (
    <View style={styles.body} testID="products-board">
      {said ? <Banner tone={said.tone} title={said.words} /> : null}
      {view.at === 'tabs' ? (
        <>
          {canAdd && canvas.canEdit ? (
            <SegmentTabs
              items={[
                { id: 'on', label: W.on },
                { id: 'add', label: W.add },
              ]}
              value={tab}
              onChange={setTab}
            />
          ) : null}
          {tab === 'on' ? (
            <OnBoard
              docId={docId}
              version={canvas.doc?.version ?? 0}
              offline={offline}
              onOpen={(id) => setView({ at: 'element', id })}
              onAsk={onAsk}
              onAdd={canAdd && edit ? () => setTab('add') : undefined}
            />
          ) : (
            <Picker
              query={query}
              offline={offline}
              onFilters={() => setView({ at: 'filters' })}
              onClear={() => setQuery({})}
              onOpen={(c) => {
                setSaid(null);
                setView({ at: 'card', id: c.id, name: c.name });
              }}
            />
          )}
        </>
      ) : view.at === 'filters' ? (
        <>
          <Filters query={query} onChange={setQuery} />
          <Button label={W.showResults} onPress={() => setView({ at: 'tabs' })} />
        </>
      ) : view.at === 'card' ? (
        <>
          {back}
          <ProductDetail
            key={view.id}
            productId={view.id}
            canEdit={canvas.canEdit}
            offline={offline}
            busy={adding}
            onAdd={canvas.canEdit ? () => void add(view.id, view.name) : undefined}
            onAsk={onAsk}
          />
        </>
      ) : (
        <>
          {back}
          {element && productId ? (
            <ProductDetail
              key={view.id}
              productId={productId}
              element={element}
              canEdit={edit && !element.locked}
              offline={offline}
              onApply={(props) => change(view.id, props)}
              onRemove={() => {
                canvas.apply([{ op: 'delete', id: view.id }]);
                setSaid({ tone: 'success', words: W.removed });
                setView({ at: 'tabs' });
              }}
              onAsk={onAsk}
            />
          ) : (
            <Banner tone="neutral" title={W.gone} />
          )}
        </>
      )}
    </View>
  );
}

/** The question to start from for a row: the maker is looked up, since not every maker answers. */
export async function askFor(p: MoodboardProductList['items'][number]): Promise<AskFor | null> {
  const item = await productsApi.item(p.product_id);
  if (!item.supplier?.takes_enquiries) return null;
  const size = p.variants.find((v) => v.id === p.variant_id)?.label ?? '';
  return {
    productId: p.product_id,
    supplier: item.supplier.name,
    question: W.question(p.name, size),
  };
}

export function OnBoard({
  docId,
  version,
  offline,
  onOpen,
  onAsk,
  onAdd,
}: {
  docId: string;
  version: number;
  offline: boolean;
  onOpen?: (elementId: string) => void;
  onAsk?: (ask: AskFor) => void;
  onAdd?: () => void;
}) {
  const [list, setList] = useState<MoodboardProductList | 'failed' | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    void onBoardApi.list(docId).then(
      (r) => live && setList(r),
      () => live && setList('failed'),
    );
    return () => {
      live = false;
    };
  }, [docId, version, tries]);
  const ask = async (p: MoodboardProductList['items'][number]) => {
    setAsking(p.element_id);
    setNote(null);
    try {
      const a = await askFor(p);
      if (a) onAsk?.(a);
      else setNote(W.askNone);
    } catch {
      setNote(W.askFailed);
    } finally {
      setAsking(null);
    }
  };
  if (list === null) return <Skeleton preset="row" />;
  if (list === 'failed')
    return offline ? (
      <Banner tone="warning" title={W.offline} />
    ) : (
      <View style={styles.body}>
        <Banner tone="danger" title={W.failed} />
        <Button
          label={W.retry}
          variant="secondary"
          onPress={() => {
            setList(null);
            setTries((n) => n + 1);
          }}
        />
      </View>
    );
  if (!list.items.length)
    return (
      <View style={styles.body}>
        <Text variant="body" tone="secondary">
          {W.empty}
        </Text>
        {onAdd ? <Button label={W.addFirst} onPress={onAdd} /> : null}
      </View>
    );
  return (
    <>
      {note ? <Banner tone="neutral" title={note} /> : null}
      <ProductRows
        list={list}
        offline={offline}
        onOpen={onOpen ? (p) => onOpen(p.element_id) : undefined}
        onAsk={onAsk ? (p) => void ask(p) : undefined}
        asking={asking}
      />
    </>
  );
}

const active = (q: ProductQuery) =>
  [q.fits_room, q.category, q.material, q.colour, q.in_city].filter(Boolean).length;

function Picker({
  query,
  offline,
  onFilters,
  onClear,
  onOpen,
}: {
  query: ProductQuery;
  offline: boolean;
  onFilters: () => void;
  onClear: () => void;
  onOpen: (c: CatalogueCard) => void;
}) {
  const { width } = useWindowDimensions();
  const [got, setGot] = useState<{ cards: CatalogueCard[]; page: number; total: number } | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const read = useCallback(
    (page: number) => productsApi.browse(page > 1 ? { ...query, page } : query),
    [query],
  );
  useEffect(() => {
    let live = true;
    void read(1).then(
      (r) => live && setGot({ cards: r.data, page: 1, total: r.total }),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [read]);
  const more = async () => {
    if (!got) return;
    setBusy(true);
    try {
      const r = await read(got.page + 1);
      const seen = new Set(got.cards.map((c) => c.id));
      setGot({
        cards: [...got.cards, ...r.data.filter((c) => !seen.has(c.id))],
        page: got.page + 1,
        total: r.total,
      });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const n = active(query);
  return (
    <View style={styles.body}>
      <View style={styles.row}>
        <Button
          label={W.filtersOn(n)}
          icon="filters"
          size="md"
          variant="secondary"
          fullWidth={false}
          onPress={onFilters}
          testID="product-filters"
        />
        {n ? (
          <Button
            label={W.clear}
            size="md"
            variant="tertiary"
            fullWidth={false}
            onPress={onClear}
          />
        ) : null}
      </View>
      {offline ? <Banner tone="warning" title={got ? W.offlineSaved : W.offline} /> : null}
      {failed && !offline ? <Banner tone="danger" title={W.failed} /> : null}
      {!got && !failed ? <Skeleton block={space[160]} /> : null}
      {got && !got.cards.length ? (
        <Text variant="body" tone="secondary">
          {W.noMatch}
        </Text>
      ) : null}
      <View style={styles.grid}>
        {got?.cards.map((c) => (
          <ProductTile
            key={c.id}
            card={c}
            width={tileWidth(width) - space[4]}
            onPress={() => onOpen(c)}
          />
        ))}
      </View>
      {got && got.cards.length < got.total && !offline ? (
        <Button label={W.more} variant="secondary" loading={busy} onPress={() => void more()} />
      ) : null}
    </View>
  );
}

function Filters({
  query,
  onChange,
}: {
  query: ProductQuery;
  onChange: (q: ProductQuery) => void;
}) {
  const ANY = '';
  const group = <K extends 'fits_room' | 'category' | 'material' | 'colour' | 'in_city'>(
    key: K,
    label: string,
    items: readonly (readonly [string, string])[],
  ) => (
    <View style={styles.group}>
      <Text variant="label" accessibilityRole="header">
        {label}
      </Text>
      <Chips
        label={label}
        items={[[ANY, W.any] as const, ...items]}
        value={query[key] ?? ANY}
        onChange={(v) => onChange({ ...query, [key]: v === ANY ? undefined : v })}
      />
    </View>
  );
  // A room and a type that is never in it would find nothing, so the types follow the room.
  const inRoom = CATALOGUE_ROOM_SHORTCUTS.find((r) => r.id === query.fits_room)?.categories;
  return (
    <View style={styles.body} testID="product-filter-list">
      {group(
        'fits_room',
        W.room,
        CatalogueRoom.options.map((r) => [
          r,
          CATALOGUE_ROOM_SHORTCUTS.find((x) => x.id === r)!.label,
        ]),
      )}
      {group('in_city', W.city, [['gurugram', W.inCity]])}
      {group(
        'category',
        W.category,
        (inRoom ?? CatalogueCategory.options).map((c) => [c, CATALOGUE_CATEGORY_LABEL[c]]),
      )}
      {group(
        'material',
        W.material,
        CatalogueMaterial.options.map((m) => [m, CATALOGUE_MATERIAL_LABEL[m]]),
      )}
      {group(
        'colour',
        W.colour,
        CatalogueColour.options.map((c) => [c, CATALOGUE_COLOUR_LABEL[c]]),
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[16], paddingBottom: space[16] },
  group: { gap: space[8] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
});
