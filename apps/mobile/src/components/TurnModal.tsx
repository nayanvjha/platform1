import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Modal, Platform, type ModalProps } from 'react-native';
import { modalClosed, modalClosing, whenModalsClosed } from '@/lib/modal-turn';

/** What a modal tells the modals drawn inside it, and how they say they are on the screen. */
const InsideModal = createContext<{ open: boolean; count: (by: 1 | -1) => void } | null>(null);

/**
 * React Native's `Modal`, for every sheet, dialog and full-screen view in the app. On iOS it waits
 * until the one before it has finished closing (see `modal-turn`), so "Delete" in a menu sheet can
 * close the menu and open its question in one step, and a sheet goes only after the question inside
 * it. On Android it is the plain `Modal`.
 *
 * iOS never shows a modal beside an open one. Draw it inside that one, or close that one first.
 */
export function TurnModal(props: ModalProps) {
  return Platform.OS === 'ios' ? <InTurn {...props} /> : <Modal {...props} />;
}

function InTurn({ visible = true, onDismiss, children, ...rest }: ModalProps) {
  const [self] = useState(() => ({}));
  const outer = useContext(InsideModal);
  const open = visible && (outer?.open ?? true);
  const tellOuter = outer?.count;
  const [shown, setShown] = useState(false);
  const [inside, setInside] = useState(0);
  const showing = useRef(false);
  const counted = useRef(false);
  const gone = useCallback(() => {
    if (!counted.current) return;
    counted.current = false;
    tellOuter?.(-1);
  }, [tellOuter]);

  // The cleanup of a layout effect runs before any effect of the same update, so a modal opening
  // in that update already sees this one closing, whichever comes first on the page.
  useLayoutEffect(() => {
    if (!open) return undefined;
    return () => {
      if (!showing.current) return;
      showing.current = false;
      modalClosing(self, gone);
    };
  }, [open, self, gone]);

  useEffect(() => {
    if (!open) return undefined;
    return whenModalsClosed(() => {
      showing.current = true;
      if (!counted.current) {
        counted.current = true;
        tellOuter?.(1);
      }
      setShown(true);
    });
  }, [open, tellOuter]);

  const leave = shown && !open && inside === 0;
  useEffect(() => {
    if (!leave) return;
    // The slide starts now, so the limit for it does too.
    modalClosing(self, gone);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follows the native modal
    setShown(false);
  }, [leave, self, gone]);

  const forInside = useMemo(
    () => ({ open, count: (by: 1 | -1) => setInside((n) => n + by) }),
    [open],
  );
  return (
    <Modal
      {...rest}
      visible={shown}
      onDismiss={() => {
        modalClosed(self);
        onDismiss?.();
      }}
    >
      <InsideModal.Provider value={forInside}>{children}</InsideModal.Provider>
    </Modal>
  );
}
