'use client';

import { createContext, type ReactNode } from 'react';

/** Whether "Stand inside" opens the room to walk through. */
export const RoomWalk = createContext(false);

/**
 * The page says once whether one can walk through its room (`lab_room_walk`). Every other place
 * that draws a room in 3D stays as it is.
 */
export const WalkSwitch = ({ on, children }: { on: boolean; children: ReactNode }) => (
  <RoomWalk value={on}>{children}</RoomWalk>
);
