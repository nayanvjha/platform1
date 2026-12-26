import { act } from '@testing-library/react-native';

/** Waits for the next frame: a press that shows its busy sign first does its work there (`usePressBusy`). */
export const nextFrame = () =>
  act(async () => {
    await new Promise<void>((done) => {
      requestAnimationFrame(() => done());
    });
  });
