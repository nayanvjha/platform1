/*
 * AI-05 FR-2: "Replace with" a listed product. Choosing one writes its name and material into the
 * words of the change, where they can still be edited; nothing is sent until Preview. The maker's
 * photo is never sent, and the panel says so, because the picture will look similar and not be that
 * product. Cards are the catalogue's own, so no price shows.
 */

import {
  OBJECT_EDIT_COPY as C,
  productCategoryOf,
  productWords,
  type CatalogueCard,
} from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { ProductTile } from '@/components/products/ProductTile';
import { productsApi } from '@/lib/products';
import { radius, size, space, typography } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { WsButton, WsNote, WsText } from './ws-kit';

const TILE = space[80] * 2;

interface Found {
  /** The search this answers; an older answer is never shown under newer words. */
  at: string;
  cards: CatalogueCard[];
  total: number;
  failed: boolean;
}

const withPage = (cards: CatalogueCard[], more: CatalogueCard[]) => [
  ...cards,
  ...more.filter((m) => !cards.some((c) => c.id === m.id)),
];

export function ReplaceProducts({
  object,
  words,
  online,
  search: searchOn = false,
  onPick,
}: {
  /** The object being replaced ("sofa"), so the list opens on its own kind; null when marked. */
  object: string | null;
  /** The words of the change as they are now. */
  words: string;
  online: boolean;
  /** Product search is on; without it the server refuses a search, so no box is drawn. */
  search?: boolean;
  onPick: (words: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [found, setFound] = useState<Found | null>(null);
  const [picked, setPicked] = useState<{ name: string; line: string } | null>(null);
  // A search looks through everything; only the first list keeps to the object's kind.
  const category = q ? null : productCategoryOf(object);
  const at = `${category ?? ''}|${q}`;

  useEffect(() => {
    if (!open || !online) return;
    let live = true;
    productsApi
      .browse({ page, ...(q ? { q } : {}), ...(category ? { category } : {}) })
      .then((r) => {
        if (!live) return;
        setFound((was) => ({
          at,
          // A page read again (the list was closed, or the connection came back) adds nothing twice.
          cards: page > 1 && was?.at === at ? withPage(was.cards, r.data) : r.data,
          total: r.total,
          failed: false,
        }));
      })
      .catch(() => {
        if (live)
          setFound((was) => ({
            at,
            cards: was?.at === at ? was.cards : [],
            total: was?.at === at ? was.total : 0,
            failed: true,
          }));
      });
    return () => {
      live = false;
    };
  }, [open, online, at, q, category, page, attempt]);

  const search = () => {
    setPage(1);
    setQ(typed.trim());
  };
  const shown = found?.at === at ? found : null;
  return (
    <View style={s.gap} testID="object-products">
      <WsButton
        testID="object-products-open"
        label={C.products}
        variant="secondary"
        small
        expanded={open}
        onPress={() => setOpen((v) => !v)}
      />
      {picked && picked.line === words ? (
        <WsText variant="small" live testID="object-product-picked">
          {C.productPicked(picked.name)}
        </WsText>
      ) : null}
      {open ? (
        <>
          <WsText variant="small" tone="secondary">
            {C.productsNote}
          </WsText>
          {!online ? (
            <WsNote title={C.productsOffline} testID="object-products-offline" />
          ) : (
            <>
              {searchOn ? (
                <View style={s.search}>
                  <TextInput
                    testID="object-products-search"
                    accessibilityLabel={C.productSearch}
                    value={typed}
                    maxLength={60}
                    placeholder={C.productSearch}
                    placeholderTextColor={c.textTertiary}
                    returnKeyType="search"
                    onChangeText={setTyped}
                    onSubmitEditing={search}
                    style={s.input}
                  />
                  <WsButton
                    testID="object-products-find"
                    label={C.productFind}
                    variant="secondary"
                    small
                    onPress={search}
                  />
                </View>
              ) : null}
              {!shown ? (
                <WsText variant="small" live testID="object-products-loading">
                  {C.productsLoading}
                </WsText>
              ) : null}
              {shown && !shown.failed && shown.cards.length === 0 ? (
                <WsText variant="small" live testID="object-products-none">
                  {searchOn ? C.productsNone : C.productsNoneHere}
                </WsText>
              ) : null}
              {shown && shown.cards.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  accessibilityLabel={C.products}
                  contentContainerStyle={s.row}
                >
                  {shown.cards.map((card) => (
                    <ProductTile
                      key={card.id}
                      card={card}
                      width={TILE}
                      onPress={() => {
                        const line = productWords(card);
                        setPicked({ name: card.name, line });
                        setOpen(false);
                        onPick(line);
                      }}
                    />
                  ))}
                  {!shown.failed && shown.cards.length < shown.total ? (
                    <WsButton
                      testID="object-products-more"
                      label={C.productsMore}
                      variant="tertiary"
                      small
                      onPress={() => setPage((n) => n + 1)}
                    />
                  ) : null}
                </ScrollView>
              ) : null}
              {shown?.failed ? (
                <WsNote
                  title={C.productsFailed}
                  tone="danger"
                  testID="object-products-failed"
                  action={
                    <WsButton
                      testID="object-products-retry"
                      label={C.tryAgain}
                      small
                      onPress={() => setAttempt((n) => n + 1)}
                    />
                  }
                />
              ) : null}
            </>
          )}
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  gap: { gap: space[8] },
  search: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  row: { gap: space[12], paddingVertical: space[4] },
  input: {
    ...typography.body,
    flex: 1,
    minHeight: size.touch,
    paddingHorizontal: space[12],
    paddingVertical: space[8],
    borderRadius: radius.field,
    borderWidth: size.hairline,
    borderColor: c.borderControl,
    color: c.textPrimary,
    backgroundColor: c.surfaceCard,
  },
});
