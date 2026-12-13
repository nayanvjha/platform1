import { describe, expect, it } from 'vitest';
import { ApiError } from '../../common/errors/api-error';
import { collagePlacement, collageSelection, editCompilerNumber } from './edit-references';

const placement = { x: 0.1, y: 0.5, w: 0.3, h: 0.4 };
const on = () => Promise.resolve(true);
const off = () => Promise.resolve(false);
const v = (s: string) => () => Promise.resolve(s);

describe('collage placement in the API (AHS-P06.5)', () => {
  it('reads the edit compiler number', () => {
    expect(editCompilerNumber('e8')).toBe(8);
    expect(editCompilerNumber('e12')).toBe(12);
    expect(editCompilerNumber('e7')).toBe(7);
    expect(editCompilerNumber('0.0.0-skeleton')).toBe(0);
  });

  it('drops the placement while the switch is off, without reading the prompt row', async () => {
    let asked = false;
    const read = () => {
      asked = true;
      return Promise.resolve('e8');
    };
    expect(await collagePlacement({ placement }, off, read)).toBeNull();
    expect(asked).toBe(false);
    expect(await collagePlacement({}, on, v('e8'))).toBeNull();
  });

  it('acts on it with the switch on and e8 or later active', async () => {
    expect(await collagePlacement({ placement }, on, v('e8'))).toEqual(placement);
    expect(await collagePlacement({ placement }, on, v('e9'))).toEqual(placement);
  });

  it('answers not_set_up while an older edit row is active', async () => {
    const err = await collagePlacement({ placement }, on, v('e7')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('AI_DISABLED');
  });

  it('turns the box into a painted box selection', () => {
    expect(collageSelection(placement)).toEqual({ kind: 'box', ...placement, mode: 'paint' });
  });
});
