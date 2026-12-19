/*
 * AI-09 (`mvx_ai_shop_look`): "Shop the look". The items a concept names (a sofa, a side table),
 * each with up to three similar listed products from the Tatva catalogue, from
 * `GET .../concepts/:outputId/shop-the-look`. Every product says "Similar product" and why (same
 * style, same material); there is no price and no buy button, and a size is never read from the
 * picture. A tap opens the product page. Free: no model call, not counted as a design.
 * TODO(UX-03): the shared states kit replaces the loading and failed lines.
 */

import type { ConceptShopItem, ShopTheLook as ShopTheLookData } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/Overlays';
import type { WsResult } from '@/lib/workspace';
import { radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { t } from './workspace-copy';
import { WsButton, WsChips, WsText } from './ws-kit';

type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; data: ShopTheLookData };
const ALL = 'all';

/** The items to show for a chip: all of them, or the one the member picked. */
export function itemsFor(items: readonly ConceptShopItem[], pick: string): ConceptShopItem[] {
  return pick === ALL ? [...items] : items.filter((i) => i.category === pick);
}

export function ShopTheLookSheet({
  load,
  onOpenProduct,
  onClose,
}: {
  load: (signal: AbortSignal) => Promise<WsResult<ShopTheLookData>>;
  onOpenProduct: (productId: string) => void;
  onClose: () => void;
}) {
  const [state, setState] = useState<Load>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [pick, setPick] = useState(ALL);

  useEffect(() => {
    const ctl = new AbortController();
    void load(ctl.signal).then((r) => {
      if (ctl.signal.aborted) return;
      setState(r.ok ? { kind: 'ready', data: r.data } : { kind: 'failed' });
    });
    return () => ctl.abort();
  }, [load, attempt]);

  const data = state.kind === 'ready' ? state.data : null;
  const shown = data ? itemsFor(data.items, pick) : [];
  const anyMatch = !!data && data.items.some((i) => i.products.length > 0);

  return (
    <BottomSheet visible onClose={onClose} title={t('ws.shop.title')} tabletPanel>
      <View style={s.body} testID="ws-shop-sheet">
        <WsText variant="caption" tone="secondary" testID="ws-shop-note">
          {t('ws.shop.note')}
        </WsText>
        {state.kind === 'loading' ? (
          <WsText variant="small" tone="secondary" live>
            {t('ws.shop.loading')}
          </WsText>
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
          <WsText variant="small" testID="ws-shop-none">
            {t('ws.shop.none_all')}
          </WsText>
        ) : data ? (
          <>
            {data.items.length > 1 ? (
              <WsChips
                label={t('ws.shop.item_count', { count: String(data.items.length) })}
                value={pick}
                options={[
                  { value: ALL, label: t('ws.shop.all_items') },
                  ...data.items.map((i) => ({ value: i.category, label: i.label })),
                ]}
                onChange={setPick}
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
                  item.products.map((p) => {
                    const card = p.product;
                    const why = p.reasons
                      .map((r) =>
                        r === 'style'
                          ? t('ws.details.similar_style')
                          : t('ws.details.similar_material'),
                      )
                      .join(', ');
                    return (
                      <Pressable
                        key={card.id}
                        testID={`ws-shop-product-${card.id}`}
                        accessibilityRole="link"
                        accessibilityLabel={`${t('ws.details.similar_label')}: ${card.name}, ${t(
                          'ws.details.similar_by',
                          { brand: card.brand },
                        )}`}
                        accessibilityHint={t('ws.details.similar_open', { name: card.name })}
                        onPress={() => onOpenProduct(card.id)}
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
                          <WsText variant="caption">{t('ws.details.similar_label')}</WsText>
                          <WsText variant="small" numberOfLines={2}>
                            {card.name}
                          </WsText>
                          <WsText variant="caption" tone="secondary" numberOfLines={1}>
                            {t('ws.details.similar_by', { brand: card.brand })}
                          </WsText>
                          {why ? (
                            <WsText variant="caption" tone="secondary">
                              {why}
                            </WsText>
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </View>
            ))}
          </>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const s = StyleSheet.create({
  body: { gap: space[12] },
  item: { gap: space[8] },
  product: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[12],
    minHeight: size.target,
    padding: space[8],
    borderRadius: radius.tile,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
    backgroundColor: c.surfaceCard,
  },
  photo: { width: space[64], height: space[64], borderRadius: radius.img },
  photoEmpty: { backgroundColor: c.bgSunken },
  flex: { flex: 1 },
});
