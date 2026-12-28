/*
 * AI-09 (`mvx_ai_shop_look`): "Shop the look". The items a concept names (a sofa, a side table),
 * each with up to three similar listed products from the Tatva catalogue, from
 * `GET .../concepts/:outputId/shop-the-look`. Every product says "Similar product" and why (same
 * style, same material); there is no price and no buy button, and a size shows only when the maker
 * confirmed it. A tap on the picture narrows the list to that kind of product when the picture's
 * objects are known. Each product can be saved to a moodboard or a project, or asked about; the
 * member's picture goes to the maker only when they tick it in the question. Free: no model call.
 * The last list is readable offline for 24 hours.
 */

import {
  SHOP_COPY as C,
  shopChoice,
  ShopTheLook as ShopTheLookSchema,
  shopCategoryOf,
  shopListText,
  shopMaterial,
  shopReasons,
  shopSizeLine,
  type ConceptShopItem,
  type ConceptSimilarProduct,
  type ShopTheLook as ShopTheLookData,
  type WorkspaceRoomType,
  type WorkspaceSegment,
} from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, Share, StyleSheet, View } from 'react-native';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { useSaveToBoard } from '@/components/canvas/SaveToBoard';
import { Checkbox } from '@/components/Choice';
import { BottomSheet } from '@/components/Overlays';
import { AskSupplierSheet } from '@/components/products/AskSupplierSheet';
import { Skeleton, useOffline } from '@/components/States';
import { formatDay, formatTime } from '@/lib/dates';
import { useFeatureSnapshot } from '@/lib/features';
import { readCache, writeCache } from '@/lib/offline-cache';
import { aiRecordsOn, aiSelectionsApi } from '@/lib/ai-selections';
import { productsApi } from '@/lib/products';
import { projectChoices } from '@/lib/project-choices';
import { spineApi, spineOn } from '@/lib/project-spine';
import { workspaceApi, type WsResult } from '@/lib/workspace';
import { radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { segmentAt } from './edit-model';
import { t } from './workspace-copy';
import { WsButton, WsChips, WsText } from './ws-kit';

type Load =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; data: ShopTheLookData; savedAt: string | null };
type Card = ConceptSimilarProduct['product'];
const ALL = 'all';

export interface ShopPicture {
  outputId: string;
  fileId: string;
  /** The objects found in this very picture (empty: tapping it is not offered). */
  segments: readonly WorkspaceSegment[];
}

/** The items to show for a chip: all of them, or the one the member picked. */
export function itemsFor(items: readonly ConceptShopItem[], pick: string): ConceptShopItem[] {
  return pick === ALL ? [...items] : items.filter((i) => i.category === pick);
}

export function ShopTheLookSheet({
  load,
  cacheKey,
  roomType = 'auto',
  homeId = null,
  picture = null,
  onOpenProduct,
  onClose,
}: {
  load: (signal: AbortSignal) => Promise<WsResult<ShopTheLookData>>;
  /** Where the last list is kept for reading offline. */
  cacheKey?: string;
  /** The kind of room in the picture: a product saved to a project is filed under it. */
  roomType?: WorkspaceRoomType;
  /** The home this design is filed under, offered first. */
  homeId?: string | null;
  picture?: ShopPicture | null;
  onOpenProduct: (productId: string) => void;
  onClose: () => void;
}) {
  const offline = useOffline();
  const spine = spineOn(useFeatureSnapshot());
  const [state, setState] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [pick, setPick] = useState(ALL);
  const [tapNote, setTapNote] = useState<string | null>(null);
  const [ratio, setRatio] = useState(4 / 3);
  const [frame, setFrame] = useState({ w: 0, h: 0 });
  const [openFor, setOpenFor] = useState<string | null>(null);
  // One sheet at a time: saving and asking replace the list, and the list comes back after asking.
  const [hidden, setHidden] = useState(false);
  const [ask, setAsk] = useState<{ card: Card; supplier: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<{ id: string; text: string } | null>(null);
  const board = useSaveToBoard('/ai', { toastAction: 'see_board' });

  useEffect(() => {
    const ctl = new AbortController();
    void load(ctl.signal).then(async (r) => {
      if (ctl.signal.aborted) return;
      if (r.ok) {
        if (cacheKey) writeCache(cacheKey, r.data);
        setState({ kind: 'ready', data: r.data, savedAt: null });
        return;
      }
      // Only a lost connection reads the kept copy: a refusal means the list may not be shown.
      const kept = cacheKey && r.status === 0 ? await readCache(cacheKey, ShopTheLookSchema) : null;
      if (ctl.signal.aborted) return;
      setState(
        kept ? { kind: 'ready', data: kept.value, savedAt: kept.savedAt } : { kind: 'failed' },
      );
    });
    return () => ctl.abort();
  }, [load, attempt, cacheKey]);

  const data = state.kind === 'ready' ? state.data : null;
  const shown = data ? itemsFor(data.items, pick) : [];
  const anyMatch = !!data && data.items.some((i) => i.products.length > 0);
  const choose = (v: string) => {
    setPick(v);
    setTapNote(null);
  };

  const tapPicture = (x: number, y: number) => {
    if (!picture || !data || frame.w === 0 || frame.h === 0) return;
    const hit = segmentAt(picture.segments, x / frame.w, y / frame.h);
    const category = hit ? shopCategoryOf(hit.label, data.items) : null;
    setPick(category ?? ALL);
    setTapNote(category ? null : C.tapUnknown);
  };

  const startAsk = async (card: Card) => {
    setProblem(null);
    setAsking(true);
    try {
      const page = await productsApi.item(card.id);
      if (page.supplier?.takes_enquiries) {
        setHidden(true);
        setAsk({ card, supplier: page.supplier.name });
      } else setProblem({ id: card.id, text: C.askNotTaken });
    } catch {
      setProblem({ id: card.id, text: t('ws.shop.failed') });
    } finally {
      setAsking(false);
    }
  };
  const startSave = (card: Card) => {
    setHidden(true);
    board.open({
      productId: card.id,
      source: 'shop_the_look',
      roomType: null,
      imageUrl: card.cover?.image.url ?? null,
      title: card.name,
    });
  };

  return (
    <>
      {board.sheet}
      {ask ? (
        <AskSupplierSheet
          visible
          productId={ask.card.id}
          supplierName={ask.supplier}
          initialText={C.askStart}
          {...(picture ? { picture } : {})}
          onClose={() => {
            setAsk(null);
            setHidden(false);
          }}
        />
      ) : null}
      <BottomSheet visible={!hidden} onClose={onClose} title={C.title} tabletPanel>
        <View style={s.body} testID="ws-shop-sheet">
          <WsText variant="caption" tone="secondary" testID="ws-shop-note">
            {C.note}
          </WsText>
          {state.kind === 'ready' && state.savedAt ? (
            <WsText variant="caption" tone="secondary" live testID="ws-shop-cached">
              {C.lastUpdated.replace(
                '{when}',
                `${formatDay(state.savedAt)}, ${formatTime(state.savedAt)}`,
              )}
            </WsText>
          ) : null}
          {state.kind === 'loading' ? (
            <View
              accessible
              accessibilityLabel={t('ws.shop.loading')}
              accessibilityLiveRegion="polite"
            >
              <Skeleton preset="row" />
              <Skeleton preset="row" />
            </View>
          ) : state.kind === 'failed' ? (
            <>
              <WsText variant="small" tone="danger" live testID="ws-shop-failed">
                {t('ws.shop.failed')}
              </WsText>
              <WsButton
                testID="ws-shop-retry"
                label={t('ws.details.retry')}
                variant="secondary"
                small
                onPress={() => {
                  setState({ kind: 'loading' });
                  setAttempt((n) => n + 1);
                }}
              />
            </>
          ) : data && data.matching === 'off' ? (
            <WsText variant="small" tone="secondary" testID="ws-shop-off">
              {t('ws.shop.off')}
            </WsText>
          ) : data && !anyMatch ? (
            <>
              <WsText variant="small" testID="ws-shop-none">
                {C.noneAll}
              </WsText>
              <NotifyChoice offline={offline} />
            </>
          ) : data ? (
            <>
              {picture && picture.segments.length > 0 ? (
                <>
                  <Pressable
                    testID="ws-shop-picture"
                    // A screen reader cannot point at an object; the item chips do the same job.
                    accessible={false}
                    importantForAccessibility="no-hide-descendants"
                    onLayout={(e) =>
                      setFrame({
                        w: e.nativeEvent.layout.width,
                        h: e.nativeEvent.layout.height,
                      })
                    }
                    onPress={(e) => tapPicture(e.nativeEvent.locationX, e.nativeEvent.locationY)}
                  >
                    <View pointerEvents="none">
                      <PrivateImage
                        fileId={picture.fileId}
                        label={C.title}
                        style={[s.picture, { aspectRatio: ratio }]}
                        onSize={(w, h) => {
                          if (w > 0 && h > 0) setRatio(w / h);
                        }}
                      />
                    </View>
                  </Pressable>
                  <WsText variant="caption" tone="secondary" live testID="ws-shop-tap">
                    {tapNote ?? C.tapPicture}
                  </WsText>
                </>
              ) : null}
              {data.items.length > 1 ? (
                <WsChips
                  label={t('ws.shop.item_count')}
                  value={pick}
                  options={[
                    { value: ALL, label: t('ws.shop.all_items') },
                    ...data.items.map((i) => ({ value: i.category, label: i.label })),
                  ]}
                  onChange={choose}
                />
              ) : null}
              {shown.map((item) => (
                <View key={item.category} style={s.item} testID={`ws-shop-item-${item.category}`}>
                  <WsText variant="label" header>
                    {item.label}
                  </WsText>
                  {item.products.length === 0 ? (
                    <WsText variant="small" tone="secondary">
                      {t('ws.shop.none_item')}
                    </WsText>
                  ) : (
                    item.products.map((p) => (
                      <ProductRow
                        key={p.product.id}
                        hit={p}
                        open={openFor === p.product.id}
                        offline={offline}
                        busy={asking}
                        spine={spine}
                        roomType={roomType}
                        homeId={homeId}
                        problem={problem?.id === p.product.id ? problem.text : null}
                        onToggle={() =>
                          setOpenFor((v) => (v === p.product.id ? null : p.product.id))
                        }
                        onOpen={() => onOpenProduct(p.product.id)}
                        onSave={() => startSave(p.product)}
                        onAsk={() => void startAsk(p.product)}
                      />
                    ))
                  )}
                </View>
              ))}
              <WsButton
                testID="ws-shop-share"
                label={C.shareList}
                variant="secondary"
                onPress={() => {
                  Share.share({ message: shopListText(shown) }).catch(() => undefined);
                }}
              />
            </>
          ) : null}
        </View>
      </BottomSheet>
    </>
  );
}

function ProductRow({
  hit,
  open,
  offline,
  busy,
  spine,
  roomType,
  homeId,
  problem,
  onToggle,
  onOpen,
  onSave,
  onAsk,
}: {
  hit: ConceptSimilarProduct;
  open: boolean;
  offline: boolean;
  busy: boolean;
  spine: boolean;
  roomType: WorkspaceRoomType;
  homeId: string | null;
  problem: string | null;
  onToggle: () => void;
  onOpen: () => void;
  onSave: () => void;
  onAsk: () => void;
}) {
  const card = hit.product;
  const by = t('ws.details.similar_by', { brand: card.brand });
  const why = shopReasons(hit.reasons).join(', ');
  const material = shopMaterial(card);
  const sizeLine = shopSizeLine(card);
  return (
    <View style={s.card}>
      <Pressable
        testID={`ws-shop-product-${card.id}`}
        accessibilityRole="link"
        accessibilityLabel={[C.similar, card.name, by, material, why, sizeLine]
          .filter(Boolean)
          .join(', ')}
        accessibilityHint={t('ws.details.similar_open', { name: card.name })}
        accessibilityActions={
          offline
            ? []
            : [
                { name: 'save', label: C.save },
                { name: 'ask', label: C.ask },
              ]
        }
        onAccessibilityAction={(e) =>
          e.nativeEvent.actionName === 'save'
            ? onSave()
            : e.nativeEvent.actionName === 'ask'
              ? onAsk()
              : onOpen()
        }
        onPress={onOpen}
        style={s.product}
      >
        {card.cover ? (
          <Image
            source={{ uri: card.cover.image.url }}
            accessibilityLabel={card.cover.image.alt}
            style={s.photo}
          />
        ) : (
          <View style={[s.photo, s.photoEmpty]} />
        )}
        <View style={s.flex}>
          <WsText variant="caption">{C.similar}</WsText>
          <WsText variant="small" numberOfLines={2}>
            {card.name}
          </WsText>
          <WsText variant="caption" tone="secondary">
            {material ? `${by}. ${material}` : by}
          </WsText>
          <WsText variant="caption" tone="secondary">
            {why}
          </WsText>
          <WsText variant="caption" tone="secondary" testID={`ws-shop-size-${card.id}`}>
            {sizeLine}
          </WsText>
        </View>
      </Pressable>
      <WsButton
        testID={`ws-shop-more-${card.id}`}
        label={t('ws.result.more')}
        accessibilityLabel={C.actions.replace('{name}', card.name)}
        variant="secondary"
        expanded={open}
        onPress={onToggle}
      />
      {open ? (
        <View style={s.actions}>
          <WsButton
            testID={`ws-shop-save-${card.id}`}
            label={C.save}
            variant="secondary"
            disabled={offline}
            onPress={onSave}
          />
          {spine ? (
            <SaveToProject
              productId={card.id}
              roomType={roomType}
              homeId={homeId}
              offline={offline}
            />
          ) : null}
          <WsButton
            testID={`ws-shop-ask-${card.id}`}
            label={C.ask}
            variant="secondary"
            disabled={offline}
            busy={busy}
            onPress={onAsk}
          />
          {problem ? (
            <WsText variant="small" live testID="ws-shop-problem">
              {problem}
            </WsText>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The member's own projects (owner or editor): one saves at once, more than one asks which. While
 * chosen pictures are project records (INT-02 FR-2) the product is recorded as chosen for the room,
 * and "From Tatva AI" lists it; otherwise it is a plain item of the project, as before.
 */
function SaveToProject({
  productId,
  roomType,
  homeId,
  offline,
}: {
  productId: string;
  roomType: WorkspaceRoomType;
  homeId: string | null;
  offline: boolean;
}) {
  const records = aiRecordsOn(useFeatureSnapshot());
  const [projects, setProjects] = useState<ReturnType<typeof projectChoices> | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  // Kept per project, so a retry after a lost answer adds the product once.
  const keys = useRef(new Map<string, string>());

  const save = async (project: { id: string; name: string }) => {
    const key = keys.current.get(project.id) ?? uuidV4();
    keys.current.set(project.id, key);
    setBusy(true);
    try {
      // Choosing the same product for the same room twice answers the record that is there.
      if (records) await aiSelectionsApi.choose(project.id, shopChoice(productId, roomType));
      else
        await spineApi.attach(
          project.id,
          { kind: 'product', catalogue_product_id: productId },
          key,
        );
      setProjects(null);
      setSaid(C.savedProject.replace('{name}', project.name));
    } catch {
      setSaid(C.projectFailed);
    } finally {
      setBusy(false);
    }
  };
  const start = async () => {
    setSaid(null);
    setBusy(true);
    try {
      const mine = projectChoices(
        (await spineApi.projects()).data.filter(
          (p) => !p.invite_id && (p.role === 'owner' || p.role === 'editor'),
        ),
        homeId,
      );
      if (mine.length === 0) setSaid(C.noProjects);
      else if (mine.length === 1) await save(mine[0]!);
      else setProjects(mine);
    } catch {
      setSaid(C.projectFailed);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <WsButton
        testID={`ws-shop-project-${productId}`}
        label={C.saveProject}
        variant="secondary"
        disabled={offline}
        busy={busy}
        onPress={() => void start()}
      />
      {projects ? (
        <WsChips
          label={C.chooseProject}
          value=""
          options={projects.map((p) => ({ value: p.id, label: p.label }))}
          disabled={busy}
          onChange={(id) => {
            const p = projects.find((x) => x.id === id);
            if (p) void save(p);
          }}
        />
      ) : null}
      {said ? (
        <WsText variant="small" live testID="ws-shop-project-said">
          {said}
        </WsText>
      ) : null}
    </>
  );
}

/** "Tell me when makers list more": a kept choice, and the words say no message is sent yet. */
function NotifyChoice({ offline }: { offline: boolean }) {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    void workspaceApi.shopPreferences({ signal: ctl.signal }).then((r) => {
      if (r.ok && !ctl.signal.aborted) setOn(r.data.notify_when_listed);
    });
    return () => ctl.abort();
  }, []);
  if (on === null || offline) return null;
  return (
    <Checkbox
      label={C.notify}
      description={C.notifyHelp}
      checked={on}
      onChange={(next) => {
        setOn(next);
        void workspaceApi.saveShopPreferences({ notify_when_listed: next }).then((r) => {
          if (!r.ok) setOn(!next);
        });
      }}
    />
  );
}

const s = StyleSheet.create({
  body: { gap: space[12] },
  item: { gap: space[8] },
  card: {
    gap: space[8],
    padding: space[8],
    borderRadius: radius.tile,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
    backgroundColor: c.surfaceCard,
  },
  product: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[12],
    minHeight: size.touch,
  },
  actions: { gap: space[8] },
  picture: { width: '100%', borderRadius: radius.img, backgroundColor: c.bgSunken },
  photo: { width: space[64], height: space[64], borderRadius: radius.img },
  photoEmpty: { backgroundColor: c.bgSunken },
  flex: { flex: 1 },
});
