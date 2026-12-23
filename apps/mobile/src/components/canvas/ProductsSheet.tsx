import { useState } from 'react';
import { AskSupplierSheet } from '../products/AskSupplierSheet';
import type { AskFor } from './board/ProductDetail';
import { OnBoard } from './board/ProductsBoard';
import { CanvasSheet } from './CanvasSheet';

/**
 * MB-06 (`mvx_moodboard_products`): "What is on this moodboard" from the More menu: the same rows as
 * the Products sheet of the moodboard, with "Ask the maker" on each.
 */
export function ProductsSheet({
  visible,
  onClose,
  docId,
  offline,
}: {
  visible: boolean;
  onClose: () => void;
  docId: string;
  offline: boolean;
}) {
  const [ask, setAsk] = useState<AskFor | null>(null);
  return (
    <>
      <CanvasSheet visible={visible && !ask} onClose={onClose} title="What is on this moodboard">
        {visible ? <OnBoard docId={docId} version={0} offline={offline} onAsk={setAsk} /> : null}
      </CanvasSheet>
      <AskSheet
        ask={ask}
        onClose={() => {
          setAsk(null);
          onClose();
        }}
      />
    </>
  );
}

/** The existing enquiry (EC-017), started from a product on the moodboard. Nothing is sent here. */
export function AskSheet({ ask, onClose }: { ask: AskFor | null; onClose: () => void }) {
  const [last, setLast] = useState(ask);
  if (ask && ask !== last) setLast(ask);
  if (!last) return null;
  return (
    <AskSupplierSheet
      key={last.productId}
      visible={ask !== null}
      onClose={onClose}
      productId={last.productId}
      supplierName={last.supplier}
      initialText={last.question}
    />
  );
}
