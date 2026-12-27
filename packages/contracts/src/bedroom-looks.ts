import { z } from './zod';

/**
 * The looks a person can choose for a bedroom from pictures. A look is a set of finishes that
 * Tatva named before the pictures were made; nothing is ever read from a
 * picture. It carries no size and no price. Behind `lab_room_looks`.
 */
export const BedroomLookId = z.enum(['oak-ivory', 'teak-terracotta', 'walnut-grey', 'white-sage']);
export type BedroomLookId = z.infer<typeof BedroomLookId>;

/** Written on every picture of a look, wherever it is shown. */
export const LOOK_PICTURE_LABEL = 'Tatva AI concept. Not your measured room';

export interface BedroomLook {
  id: BedroomLookId;
  name: string;
  /** The doors, the table and the shelves: a finish of the engine, which has a rate. */
  made: string;
  /** Finishes of the plan (`PLAN_MATERIALS`). Neither is priced by the engine. */
  wall: string;
  floor: string;
  /** What it is, in one line. */
  words: string;
  /** The pictures, by file name: bedrooms only, each found faithful to its own drawing. */
  pictures: readonly { file: string; alt: string }[];
}

export const BEDROOM_LOOKS: readonly BedroomLook[] = [
  {
    id: 'oak-ivory',
    name: 'Natural oak and ivory',
    made: 'oak-natural',
    wall: 'paint-ivory',
    floor: 'tile-vitrified-ivory',
    words: 'Natural oak, ivory walls and a pale tile floor',
    pictures: [
      { file: 'm01-a', alt: 'A bedroom with an oak wardrobe, ivory walls and a pale tile floor' },
      { file: 'm03-a', alt: 'A bedroom with an oak wardrobe and an oak dresser beside a window' },
      { file: 'm05-a', alt: 'A bedroom with two windows, an oak bed and a tall oak wardrobe' },
    ],
  },
  {
    id: 'teak-terracotta',
    name: 'Honey teak and terracotta',
    made: 'teak-honey',
    wall: 'paint-beige',
    floor: 'tile-terracotta',
    words: 'Honey teak, warm beige walls and a terracotta floor',
    pictures: [
      { file: 'm04-b', alt: 'A bedroom with a teak wardrobe, beige walls and a terracotta floor' },
      { file: 'm02-b', alt: 'A bedroom with two teak wardrobes and a terracotta floor' },
      { file: 'm05-b', alt: 'A bedroom with two windows, a teak bed and a tall teak wardrobe' },
    ],
  },
  {
    id: 'walnut-grey',
    name: 'Dark walnut and grey',
    made: 'walnut-dark',
    wall: 'paint-grey',
    floor: 'tile-grey',
    words: 'Dark walnut, pale grey walls and a grey tile floor',
    pictures: [
      { file: 'm01-c', alt: 'A bedroom at night with a walnut wardrobe and a grey tile floor' },
      {
        file: 'b02-c',
        alt: 'A bedroom at night with a single bed, a walnut desk and a walnut wardrobe',
      },
      { file: 'm03-c', alt: 'A bedroom at night with a walnut wardrobe and a walnut dresser' },
    ],
  },
  {
    id: 'white-sage',
    name: 'White and sage green',
    made: 'white-laminate',
    wall: 'paint-sage',
    floor: 'floor-oak',
    words: 'Matt white, pale sage walls and an oak floor',
    pictures: [
      { file: 'm04-d', alt: 'A bedroom with a white wardrobe, sage walls and an oak floor' },
      {
        file: 'm02-d',
        alt: 'A bedroom with a tall white wardrobe, a wooden wardrobe and an oak floor',
      },
      { file: 'b03-d', alt: 'A bedroom with a white wardrobe beside the door and sage walls' },
    ],
  },
];
