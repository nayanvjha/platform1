/*
 * ARD 07 (prompt 07 E.15, D-ARD-19): the room type list on the phone, in the fixed
 * `WorkspaceRoomType` order with Auto first. Wrapping chips, never a horizontal scroller, so every
 * room (pooja, balcony and utility included) is on the first screen of a 375 pt wide phone.
 */

import {
  WorkspaceRoomState,
  WorkspaceRoomType,
  type WorkspaceRoomTypeItem,
  type WorkspaceSettings,
} from '@tatva/contracts';
import { WS, t, type WsKey } from './workspace-copy';
import { WsChips, WsText, type ChipOption } from './ws-kit';

const AUTO = 'auto';
const ORDER = WorkspaceRoomType.options;
const has = (k: string): k is WsKey => k in WS;

/**
 * The room types in the contracts order (the route's `order` cannot move them), Auto first. Labels
 * are the `ws.room.*` copy, else the route's label.
 */
export function roomChoices(items: readonly WorkspaceRoomTypeItem[]): ChipOption<string>[] {
  const rest = items
    .filter((i) => i.value !== AUTO)
    .slice()
    .sort((a, b) => ORDER.indexOf(a.value) - ORDER.indexOf(b.value))
    .map((i) => {
      const key = `ws.room.${i.value}`;
      return { value: String(i.value), label: has(key) ? t(key) : i.label };
    });
  return [{ value: AUTO, label: t('ws.settings.auto') }, ...rest];
}

export function RoomTypePicker({
  roomTypes,
  value,
  onChange,
  disabled,
}: {
  roomTypes: readonly WorkspaceRoomTypeItem[];
  value: WorkspaceSettings['room_type'];
  onChange: (v: WorkspaceSettings['room_type']) => void;
  disabled: boolean;
}) {
  const current = value ?? AUTO;
  return (
    <>
      <WsChips
        testID="ws-room"
        label={t('ws.room.title')}
        options={roomChoices(roomTypes)}
        value={current}
        onChange={(v) => onChange(v as WorkspaceSettings['room_type'])}
        disabled={disabled}
      />
      {current === AUTO ? (
        <WsText variant="small" tone="secondary">
          {t('ws.room.auto_help')}
        </WsText>
      ) : null}
    </>
  );
}

const UNSET = 'unset';

/** AHS-P06.1 on the phone: "Not sure" first, then the four states in the contracts order. */
export function roomStateChoices(): ChipOption<string>[] {
  return [
    { value: UNSET, label: t('ws.room_state.unset') },
    ...WorkspaceRoomState.options.map((v) => ({ value: v, label: t(`ws.room_state.${v}`) })),
  ];
}

/**
 * AHS-P08.5 (AHS-P06.1 on the phone): "What is this room now?" after the room type. Rendered only
 * while `ahs_photo_tools` is on (the API drops the value while it is off). "Not sure" removes the
 * key, as on the web.
 */
export function RoomStatePicker({
  value,
  onChange,
  disabled,
}: {
  value: WorkspaceSettings['room_state'];
  onChange: (v: WorkspaceSettings['room_state']) => void;
  disabled: boolean;
}) {
  return (
    <>
      <WsChips
        testID="ws-room-state"
        label={t('ws.room_state.title')}
        options={roomStateChoices()}
        value={value ?? UNSET}
        onChange={(v) => onChange(v === UNSET ? undefined : WorkspaceRoomState.parse(v))}
        disabled={disabled}
      />
      <WsText variant="small" tone="secondary">
        {t('ws.room_state.help')}
      </WsText>
    </>
  );
}
