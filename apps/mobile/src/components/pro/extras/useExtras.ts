import { ProfessionalExtrasSelf } from '@tatva/contracts';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';

export const EXTRAS_PATH = '/professionals/me/extras';

/** The caller's own logo, qualifications and prices. The logo link lasts 5 minutes: never stored. */
export function useExtras() {
  const [extras, setExtras] = useState<ProfessionalExtrasSelf | null>(null);
  const [failed, setFailed] = useState<{ code: string | null } | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let active = true;
    api
      .request(EXTRAS_PATH, { schema: ProfessionalExtrasSelf })
      .then((x) => {
        if (!active) return;
        setExtras(x);
        setFailed(null);
      })
      .catch((err: unknown) => {
        if (active) setFailed({ code: err instanceof ApiError ? err.code : null });
      });
    return () => {
      active = false;
    };
  }, [version]);
  /** Reads again without clearing what is on screen. */
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const reload = useCallback(() => {
    setFailed(null);
    refresh();
  }, [refresh]);
  return { extras, setExtras, failed, refresh, reload };
}
