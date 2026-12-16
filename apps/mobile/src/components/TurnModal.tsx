import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Modal, Platform, type ModalProps } from 'react-native';
import { modalClosed, modalClosing, whenModalsClosed } from '@/lib/modal-turn';

/**
 * React Native's `Modal`, for every sheet, dialog and full-screen view in the app. On iOS it waits
 * until the one before it has finished closing (see `modal-turn`), so "Delete" in a menu sheet can
 * close the menu and open its question in one step. On Android it is the plain `Modal`.
 */
export function TurnModal(props: ModalProps) {
  return Platform.OS === 'ios' ? <InTurn {...props} /> : <Modal {...props} />;
}

function InTurn({ visible = true, onDismiss, ...rest }: ModalProps) {
  const [self] = useState(() => ({}));
  const [turn, setTurn] = useState(false);
  const showing = useRef(false);

  // The cleanup of a layout effect runs before any effect of the same update, so a modal opening
  // in that update already sees this one closing, whichever comes first on the page.
  useLayoutEffect(() => {
    if (!visible) return undefined;
    return () => {
      if (!showing.current) return;
      showing.current = false;
      modalClosing(self);
    };
  }, [visible, self]);

  useEffect(() => {
    if (!visible) return undefined;
    const leave = whenModalsClosed(() => {
      showing.current = true;
      setTurn(true);
    });
    return () => {
      leave();
      setTurn(false);
    };
  }, [visible]);

  return (
    <Modal
      {...rest}
      visible={visible && turn}
      onDismiss={() => {
        modalClosed(self);
        onDismiss?.();
      }}
    />
  );
}
