import { useEffect, useState } from 'preact/hooks';
import { breathCareFrom, CARE_UNREADABLE, type BreathCare } from '../../shared/breath/care';
import { localDb } from '../db/local';

/** Cuidado según el perfil guardado en el teléfono. Sin perfil no hay nada marcado; si la lectura falla, prudencia. */
export async function loadBreathCare(): Promise<BreathCare> {
  try {
    const p = (await localDb.table('profile').get('profile')) as { conditions?: unknown } | undefined;
    return breathCareFrom(p?.conditions);
  } catch {
    return CARE_UNREADABLE;
  }
}

/** null mientras se lee el perfil. */
export function useBreathCare(): BreathCare | null {
  const [care, setCare] = useState<BreathCare | null>(null);
  useEffect(() => {
    let alive = true;
    void loadBreathCare().then((c) => {
      if (alive) setCare(c);
    });
    return () => {
      alive = false;
    };
  }, []);
  return care;
}
