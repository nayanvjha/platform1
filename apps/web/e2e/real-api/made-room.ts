import { randomUUID } from 'node:crypto';
import type { PlanScene, room } from '@tatva/contracts';
import { recordedService } from '../../../../packages/core/testing/recorded-service';
import steps from '../../../../packages/core/testing/bedroom-steps.json' with { type: 'json' };

const WORDS =
  'Bedroom 12 by 14 feet, wardrobe with drawers and hinged doors, study table, storage, budget 6 lakh. Door on the bottom wall, window on the top wall, queen size bed.';

/** A made-up bedroom as Tatva designed it, and the same one after an accepted change to its doors. */
export async function madeRooms(): Promise<[room.Project, room.Project]> {
  const service = recordedService(`${__dirname}/made-rooms.json.gz`);
  const step = async (project: room.Project | null, job: room.RoomJob) => {
    const r = await service.ask('/v1/room', JSON.stringify({ project, job }));
    if (r.status !== 200) throw new Error(`the room service said ${r.status}: ${r.body}`);
    return (JSON.parse(r.body) as room.RoomDone).project;
  };
  const one = await step(null, { do: 'start', words: WORDS });
  const asked = await step(one, { do: 'say', words: 'make the wardrobe doors sliding' });
  const two = await step(asked, { do: 'accept', way: null });
  service.keep();
  const id = randomUUID();
  return [
    { ...one, id },
    { ...two, id },
  ];
}

/** The plan of an example bedroom. */
export const BEDROOM = steps.start.project.versions[0]!.scene as unknown as PlanScene;
