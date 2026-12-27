import { Lighter, type Lights } from './light';
import type { LitScene } from './make';

/** One of a few helpers that share the points of a room between them. */
export type Ask =
  | { do: 'start'; scene: LitScene; lights: Lights; start: number; of: number }
  | { do: 'gather'; all: Float32Array; round: number; many: number };

let lighter: Lighter | null = null;
const here = self as unknown as {
  onmessage: (e: MessageEvent<Ask>) => void;
  postMessage: (m: unknown, give: Transferable[]) => void;
};
here.onmessage = ({ data }) => {
  if (data.do === 'start') {
    lighter = new Lighter(data.scene, data.lights, data.start, data.of);
    const { lit, sun } = lighter.direct();
    const mine = lighter.mine.slice();
    here.postMessage({ mine, lit, sun }, [mine.buffer, lit.buffer, sun.buffer]);
  } else {
    const lit = lighter!.gather(data.all, data.round, data.many);
    here.postMessage({ lit }, [lit.buffer]);
  }
};
