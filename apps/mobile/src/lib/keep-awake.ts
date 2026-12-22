import { useEffect } from 'react';
import { requireOptionalNativeModule } from 'expo';

/**
 * Keeps the screen on while something is being shown to other people (MB-09, present). The native
 * part (`ExpoKeepAwake`) comes with `expo` itself, so there is nothing to install; a build that does
 * not have it lets the screen sleep as usual, and nothing breaks.
 */
interface KeepAwake {
  activate?: (tag: string) => Promise<unknown>;
  deactivate?: (tag: string) => Promise<unknown>;
}

export function useKeepAwake(on: boolean, tag: string): void {
  useEffect(() => {
    if (!on) return;
    const native = requireOptionalNativeModule<KeepAwake>('ExpoKeepAwake');
    void native?.activate?.(tag).catch(() => undefined);
    return () => void native?.deactivate?.(tag).catch(() => undefined);
  }, [on, tag]);
}
