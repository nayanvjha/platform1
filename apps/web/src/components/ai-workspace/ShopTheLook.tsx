'use client';

/*
 * AI-09 (`mvx_ai_shop_look`) on the web: "Shop the look" beside the picture, the same words and
 * rules as the phone (`SHOP_COPY` in contracts). Every product is "similar", never the item in the
 * picture; no price; a size only when the maker confirmed it. The member's picture goes to a maker
 * only when they tick it in the question. Free: no model call.
 */

import {
  AddBoardItemResult,
  BoardList,
  CatalogueItemPage,
  ProjectAsset,
  SHOP_COPY as C,
  SpineProjectList,
  shopCategoryOf,
  shopChoice,
  shopListText,
  shopMaterial,
  shopReasons,
  shopSizeLine,
  type ConceptShopItem,
  type ConceptSimilarProduct,
  type ShopTheLook as ShopTheLookData,
  type WorkspaceProject,
  type WorkspaceRoomType,
  type WorkspaceSegment,
} from '@tatva/contracts';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { itemPath } from '@/components/products/paths';
import { AskSupplier } from '@/components/supplier/AskSupplier';
import { CheckboxField } from '@/components/ui/Field';
import { Skeleton } from '@/components/ui/Skeleton';
import { fileSrc } from '@/components/wall-studio/paths';
import { selectionsClient } from '@/components/member/UseInProject';
import { memberFetch, type MemberResult } from '@/lib/member-api';
import { segmentAt } from './mask-model';
import { RadioGroup } from './RadioGroup';
import { readShopPreferences, readShopTheLook, saveShopPreferences } from './workspace-client';
import styles from './workspace.module.css';

const W = {
  loading: 'Finding similar products',
  failed: 'Similar products could not be loaded. Try again.',
  retry: 'Try again',
  off: 'Matching products is switched off for now.',
  noneItem: 'No similar listed products yet.',
  all: 'All items',
  choose: 'Choose an item',
  by: 'by {brand}',
  chooseBoard: 'Choose a moodboard',
  noBoards: 'You have no moodboard yet. Make one first, then save to it.',
  savedBoard: 'Saved to {name}',
  already: 'This is already on {name}.',
  boardFailed: 'This could not be saved to your moodboard. Try again.',
  copied: 'The list is copied.',
  copyFailed: 'The list could not be copied.',
} as const;
const ALL = 'all';

export interface ShopPicture {
  outputId: string;
  src: string;
  /** The objects found in this very picture (empty: tapping it is not offered). */
  segments: readonly WorkspaceSegment[];
}

/** The concept's picture, with the objects found in it when there are any. */
export function shopPicture(p: WorkspaceProject, outputId: string): ShopPicture | null {
  const c = p.runs.flatMap((r) => r.concepts).find((x) => x.output_id === outputId);
  if (!c?.file_id) return null;
  const s = p.segments;
  const found = s?.state === 'ready' && c.version_id && s.version_id === c.version_id;
  return { outputId, src: fileSrc(c.file_id), segments: found ? s.items : [] };
}

type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; data: ShopTheLookData };

export function ShopTheLook({
  projectId,
  outputId,
  online,
  spine,
  records,
  roomType,
  picture,
}: {
  projectId: string;
  outputId: string;
  online: boolean;
  /** The member's projects are on: "Save to project" is offered. */
  spine: boolean;
  /** INT-02 FR-2: a product saved to a project is recorded as chosen for the picture's room. */
  records: boolean;
  roomType: WorkspaceRoomType;
  picture: ShopPicture | null;
}) {
  const headingId = useId();
  const [state, setState] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [pick, setPick] = useState<string>(ALL);
  const [tapNote, setTapNote] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    void readShopTheLook(projectId, outputId, { signal: ctl.signal }).then((r) => {
      if (!ctl.signal.aborted)
        setState(r.ok ? { kind: 'ready', data: r.data } : { kind: 'failed' });
    });
    return () => ctl.abort();
  }, [projectId, outputId, attempt]);

  const data = state.kind === 'ready' ? state.data : null;
  const items: ConceptShopItem[] = data
    ? data.items.filter((i) => pick === ALL || i.category === pick)
    : [];
  const anyMatch = data?.items.some((i) => i.products.length > 0) ?? false;

  const tap = (e: MouseEvent<HTMLImageElement>) => {
    if (!picture || !data) return;
    const box = e.currentTarget.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const hit = segmentAt(
      picture.segments,
      (e.clientX - box.left) / box.width,
      (e.clientY - box.top) / box.height,
    );
    const category = hit ? shopCategoryOf(hit.label, data.items) : null;
    setPick(category ?? ALL);
    setTapNote(category ? null : C.tapUnknown);
  };

  return (
    <section className={styles.section} aria-labelledby={headingId} data-shop="">
      <h3 id={headingId} className={styles.label}>
        {C.title}
      </h3>
      <p className={styles.help} data-shop-note="">
        {C.note}
      </p>
      {state.kind === 'loading' ? (
        <div role="status" aria-label={W.loading}>
          <Skeleton lines={3} />
        </div>
      ) : state.kind === 'failed' ? (
        <>
          <p role="alert" className={styles.error}>
            {W.failed}
          </p>
          <button
            type="button"
            className={styles.iconButton}
            data-shop-action="retry"
            onClick={() => {
              setState({ kind: 'loading' });
              setAttempt((n) => n + 1);
            }}
          >
            {W.retry}
          </button>
        </>
      ) : state.data.matching === 'off' ? (
        <p className={styles.help}>{W.off}</p>
      ) : !anyMatch ? (
        <>
          <p data-shop-none="">{C.noneAll}</p>
          <NotifyChoice online={online} />
        </>
      ) : (
        <>
          {picture && picture.segments.length > 0 ? (
            <>
              {/* Pointer shortcut only: the item choices below do the same job from the keyboard. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.shopPicture} src={picture.src} alt="" onClick={tap} />
              <p className={styles.help} role="status">
                {tapNote ?? C.tapPicture}
              </p>
            </>
          ) : null}
          {state.data.items.length > 1 ? (
            <RadioGroup
              label={W.choose}
              choices={[
                { value: ALL, label: W.all },
                ...state.data.items.map((i) => ({ value: i.category, label: i.label })),
              ]}
              value={pick}
              onChange={(v) => {
                setPick(v);
                setTapNote(null);
              }}
            />
          ) : null}
          {items.map((item) => (
            <div key={item.category} className={styles.section} data-shop-item={item.category}>
              <h4 className={styles.eyebrow}>{item.label}</h4>
              {item.products.length === 0 ? (
                <p className={styles.help}>{W.noneItem}</p>
              ) : (
                <ul className={styles.spine}>
                  {item.products.map((hit) => (
                    <Product
                      key={hit.product.id}
                      hit={hit}
                      online={online}
                      spine={spine}
                      records={records}
                      roomType={roomType}
                      picture={picture}
                    />
                  ))}
                </ul>
              )}
            </div>
          ))}
          <button
            type="button"
            className={styles.iconButton}
            data-shop-action="share"
            onClick={() => {
              navigator.clipboard.writeText(shopListText(items)).then(
                () => setSaid(W.copied),
                () => setSaid(W.copyFailed),
              );
            }}
          >
            {C.shareList}
          </button>
          {said ? <p role="status">{said}</p> : null}
        </>
      )}
    </section>
  );
}

type Place = { id: string; name: string };
type Choosing = { kind: 'board' | 'project'; places: Place[] } | null;

function Product({
  hit,
  online,
  spine,
  records,
  roomType,
  picture,
}: {
  hit: ConceptSimilarProduct;
  online: boolean;
  spine: boolean;
  records: boolean;
  roomType: WorkspaceRoomType;
  picture: ShopPicture | null;
}) {
  const card = hit.product;
  const material = shopMaterial(card);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<Choosing>(null);
  const [maker, setMaker] = useState<string | null>(null);
  // One key per place, so a retry after a lost answer saves the product once.
  const keys = useRef(new Map<string, string>());

  const saveTo = async (kind: 'board' | 'project', place: Place) => {
    const key = keys.current.get(place.id) ?? crypto.randomUUID();
    keys.current.set(place.id, key);
    setBusy(true);
    const headers = { 'idempotency-key': key };
    const r: MemberResult<unknown> =
      kind === 'board'
        ? await memberFetch(`/boards/${place.id}/items`, AddBoardItemResult, {
            method: 'POST',
            headers,
            body: { kind: 'product', product_id: card.id, source: 'shop_the_look' },
          })
        : records
          ? await selectionsClient.choose(place.id, shopChoice(card.id, roomType))
          : await memberFetch(`/home-projects/${place.id}/assets`, ProjectAsset, {
              method: 'POST',
              headers,
              body: { kind: 'product', catalogue_product_id: card.id },
            });
    setBusy(false);
    if (r.ok) {
      setChoosing(null);
      setSaid((kind === 'board' ? W.savedBoard : C.savedProject).replace('{name}', place.name));
    } else if (r.code === 'BOARD_ITEM_EXISTS') setSaid(W.already.replace('{name}', place.name));
    else setSaid(kind === 'board' ? W.boardFailed : C.projectFailed);
  };

  const start = async (kind: 'board' | 'project') => {
    setSaid(null);
    setMaker(null);
    setBusy(true);
    let places: Place[] | null = null;
    if (kind === 'board') {
      const r = await memberFetch('/boards?limit=50', BoardList);
      if (r.ok) places = r.data.data.map((b) => ({ id: b.id, name: b.name }));
    } else {
      const r = await memberFetch('/me/projects', SpineProjectList);
      if (r.ok)
        places = r.data.data
          .filter((p) => !p.invite_id && (p.role === 'owner' || p.role === 'editor'))
          .map((p) => ({ id: p.id, name: p.name }));
    }
    setBusy(false);
    if (!places) setSaid(kind === 'board' ? W.boardFailed : C.projectFailed);
    else if (places.length === 0) setSaid(kind === 'board' ? W.noBoards : C.noProjects);
    else if (places.length === 1) await saveTo(kind, places[0]!);
    else setChoosing({ kind, places });
  };

  const ask = async () => {
    setSaid(null);
    setChoosing(null);
    setBusy(true);
    const r = await memberFetch(`/catalogue/items/${card.id}`, CatalogueItemPage);
    setBusy(false);
    if (!r.ok) setSaid(W.failed);
    else if (r.data.supplier?.takes_enquiries) setMaker(r.data.supplier.name);
    else setSaid(C.askNotTaken);
  };

  const off = !online || busy;
  return (
    <li className={styles.shopProduct} data-shop-product={card.id}>
      <div className={styles.row}>
        {card.cover ? (
          // A catalogue photo by its own address; never next/image (remote hosts vary).
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className={styles.versionThumb}
            src={card.cover.image.url}
            alt={card.cover.image.alt}
          />
        ) : null}
        <span className={styles.spineText}>
          <span className={styles.badge}>{C.similar}</span>
          <Link href={itemPath(card.id)}>{card.name}</Link>
          <span className={styles.meta}>
            {[W.by.replace('{brand}', card.brand), material].filter(Boolean).join('. ')}
          </span>
          <span className={styles.meta}>{shopReasons(hit.reasons).join(', ')}</span>
          <span className={styles.meta} data-shop-size="">
            {shopSizeLine(card)}
          </span>
        </span>
      </div>
      <div
        role="group"
        aria-label={C.actions.replace('{name}', card.name)}
        className={styles.shopActions}
      >
        <button
          type="button"
          className={styles.iconButton}
          data-shop-action="save"
          disabled={off}
          onClick={() => void start('board')}
        >
          {C.save}
        </button>
        {spine ? (
          <button
            type="button"
            className={styles.iconButton}
            data-shop-action="project"
            disabled={off}
            onClick={() => void start('project')}
          >
            {C.saveProject}
          </button>
        ) : null}
        <button
          type="button"
          className={styles.iconButton}
          data-shop-action="ask"
          disabled={off}
          onClick={() => void ask()}
        >
          {C.ask}
        </button>
      </div>
      {choosing ? (
        <div
          role="group"
          aria-label={choosing.kind === 'board' ? W.chooseBoard : C.chooseProject}
          className={styles.shopActions}
        >
          {choosing.places.map((p) => (
            <button
              key={p.id}
              type="button"
              className={styles.iconButton}
              data-shop-place={p.id}
              disabled={off}
              onClick={() => void saveTo(choosing.kind, p)}
            >
              {p.name}
            </button>
          ))}
        </div>
      ) : null}
      {said ? (
        <p role="status" data-shop-said="">
          {said}
        </p>
      ) : null}
      {maker ? (
        <AskSupplier
          productId={card.id}
          supplierName={maker}
          initialText={C.askStart}
          startOpen
          {...(picture ? { picture: { outputId: picture.outputId, src: picture.src } } : {})}
        />
      ) : null}
    </li>
  );
}

/** "Tell me when makers list more": a kept choice, and the words say no message is sent yet. */
function NotifyChoice({ online }: { online: boolean }) {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    void readShopPreferences({ signal: ctl.signal }).then((r) => {
      if (r.ok && !ctl.signal.aborted) setOn(r.data.notify_when_listed);
    });
    return () => ctl.abort();
  }, []);
  if (on === null || !online) return null;
  return (
    <CheckboxField
      label={C.notify}
      helper={C.notifyHelp}
      checked={on}
      onChange={(e) => {
        const next = e.target.checked;
        setOn(next);
        void saveShopPreferences({ notify_when_listed: next }).then((r) => {
          if (!r.ok) setOn(!next);
        });
      }}
    />
  );
}
