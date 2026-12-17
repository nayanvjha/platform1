import type { CatalogueItemPage, SupplierEnquirySummary } from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { boardsApi } from '@/lib/boards';
import { useLoad } from '@/lib/design';
import { JOURNEY_PATHS, useSignInFirst } from '@/lib/journey-links';
import { productsApi } from '@/lib/products';
import { space } from '@/theme';
import { ListRow } from '../Display';
import { EmptyState } from '../EmptyState';
import { AskSupplierSheet } from '../products/AskSupplierSheet';
import { PushedScreen } from '../PushedScreen';
import { ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { liveProducts } from './BoardJourney';
import { JOURNEY_BOARD as W } from './journey-copy';

type RowNote = 'checking' | 'closed' | 'gone' | 'failed';

/** The newest question the member asked about each product (the list is newest first). */
export function askedByProduct(
  list: readonly SupplierEnquirySummary[],
): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const e of list) if (e.product_id && !out.has(e.product_id)) out.set(e.product_id, e.id);
  return out;
}

/**
 * SMC-26 "Request supplier quotes": the board's products, each opening the existing "Ask the
 * supplier" sheet with the question written for the member to read, change and agree to. One
 * question to one supplier each time: the consent is never ticked for them and never covers a
 * second supplier. A product already asked about opens that question instead. The supplier is
 * read when its row is pressed, so a long board costs one request per question, not one per item.
 */
export function BoardQuotesScreen({ boardId }: { boardId: string }) {
  useSignInFirst(JOURNEY_PATHS.boardQuotes(boardId));
  const board = useLoad(() => boardsApi.products(boardId), boardId);
  // A failed read leaves the marks out; it never stops a question.
  const mine = useLoad(() => productsApi.enquiries(), boardId);
  const [notes, setNotes] = useState<Readonly<Record<string, RowNote>>>({});
  const [page, setPage] = useState<CatalogueItemPage | null>(null);
  const [asking, setAsking] = useState(false);

  const products = liveProducts(board.data?.product_items ?? []);
  const asked = askedByProduct(mine.data?.data ?? []);
  const note = (id: string, n?: RowNote) =>
    setNotes((all) => {
      const next = { ...all };
      if (n) next[id] = n;
      else delete next[id];
      return next;
    });

  const ask = async (id: string) => {
    if (notes[id] === 'checking') return;
    note(id, 'checking');
    try {
      const p = await productsApi.item(id);
      if (!p.supplier?.takes_enquiries) return note(id, 'closed');
      note(id);
      setPage(p);
      setAsking(true);
    } catch (e) {
      note(id, e instanceof ApiError && e.status === 404 ? 'gone' : 'failed');
    }
  };

  const line = (id: string): string => {
    if (asked.has(id)) return W.quoteAsked;
    switch (notes[id]) {
      case 'checking':
        return W.quoteChecking;
      case 'closed':
        return W.quoteClosed;
      case 'gone':
        return W.quoteGone;
      case 'failed':
        return W.didNotOpen;
      default:
        return W.quoteAsk;
    }
  };

  return (
    <PushedScreen title={W.quotesTitle}>
      {board.error ? (
        <ErrorState title={W.quoteFailed} message={W.quoteFailedBody} onRetry={board.reload} />
      ) : !board.data ? (
        <Skeleton lines={4} />
      ) : products.length === 0 ? (
        <EmptyState icon="library" title={W.quoteNone} body={W.quoteNoneBody} />
      ) : (
        <View style={styles.body}>
          <Text variant="body" tone="secondary">
            {W.quotesLine}
          </Text>
          <View>
            {products.map((p) => {
              const done = asked.get(p.id);
              const stopped = !done && (notes[p.id] === 'closed' || notes[p.id] === 'gone');
              return (
                <ListRow
                  key={p.id}
                  icon={done ? 'check' : 'comment'}
                  title={p.name}
                  supporting={line(p.id)}
                  onPress={
                    stopped
                      ? undefined
                      : () =>
                          done
                            ? router.push(`/products/enquiries/${done}` as never)
                            : void ask(p.id)
                  }
                  testID={`quote-${p.id}`}
                />
              );
            })}
          </View>
        </View>
      )}
      {page?.supplier ? (
        <AskSupplierSheet
          // A new product starts a new question: no draft, tick or client id carries across.
          key={page.card.id}
          visible={asking}
          onClose={() => setAsking(false)}
          productId={page.card.id}
          supplierName={page.supplier.name}
          productName={page.card.name}
          initialText={W.quoteText(page.card.name)}
          onSent={mine.reload}
        />
      ) : null}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[16] },
});
