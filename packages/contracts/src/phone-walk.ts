import { z } from './zod';
import { RoomDrawingDone } from './intelligence';

/**
 * The message bridge between the phone app and the web page that walks through a planned room
 * (`lab_room_walk`), shown in a WebView. The app hands the page the drawing it already holds, so
 * the address carries nothing and the page reads nothing. Messages travel as JSON strings and are
 * read with `readPhone3D`; an unknown version is ignored.
 */
export const PHONE_WALK_VERSION = 1 as const;
export const PHONE_WALK_PATH = '/studio/room/phone-walk' as const;

/** App to page: walk through this room. */
export const PhoneWalkToPage = z
  .object({
    v: z.literal(PHONE_WALK_VERSION),
    type: z.literal('walk'),
    drawing: RoomDrawingDone.shape.drawing.unwrap(),
  })
  .strict();
export type PhoneWalkToPage = z.infer<typeof PhoneWalkToPage>;

/**
 * Page to app. `listening`: it waits for the room. `closed`: the person went back. `failed`: this
 * phone cannot show it, so the app keeps its own 3D view.
 */
export const PhoneWalkToApp = z
  .object({
    v: z.literal(PHONE_WALK_VERSION),
    type: z.enum(['listening', 'closed', 'failed']),
  })
  .strict();
export type PhoneWalkToApp = z.infer<typeof PhoneWalkToApp>;
