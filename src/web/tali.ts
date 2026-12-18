import { useEffect, useState } from 'preact/hooks';
import { apiJson } from './api';
import { localDb } from './db/local';
import { todayLocal } from './today';
import { mascotFromXp, mascotXp, wornGear, type GearChoice, type GearZone, type MascotGear, type MascotState } from '../shared/mascot';
import type { Progress } from '../shared/progress';

/** Progreso guardado por Progreso, Revisión y Hoy: de ahí salen el nivel y los accesorios, también sin red. */
export const PROGRESS_CACHE_KEY = 'progress:last';
const PEAK_KEY = 'mascot:peak_xp';
const GEAR_KEY = 'brazada.tali_gear';
/** Se dispara al guardar progreso o cambiar un accesorio: todas las Tali en pantalla se actualizan. */
export const TALI_EVENT = 'brazada:tali';

export const notifyTali = () => window.dispatchEvent(new Event(TALI_EVENT));

/**
 * Nivel actual desde el XP máximo alcanzado: romper la racha semanal resta XP, pero no quita
 * nivel ni accesorios. `null` si el progreso nunca se ha descargado.
 */
export async function readTali(): Promise<MascotState | null> {
  return localDb.transaction('rw', localDb.meta, async () => {
    const totals = ((await localDb.meta.get(PROGRESS_CACHE_KEY))?.value as Progress | undefined)?.totals;
    const peak = (await localDb.meta.get(PEAK_KEY))?.value;
    const known = typeof peak === 'number' && Number.isFinite(peak) ? peak : null;
    if (!totals && known == null) return null;
    const xp = Math.max(known ?? 0, totals ? mascotXp(totals) : 0);
    if (xp !== known) await localDb.meta.put({ key: PEAK_KEY, value: xp });
    return mascotFromXp(xp);
  });
}

/** Con señal, actualiza el progreso guardado si falta o no es de hoy. Sin señal no hace nada. */
export async function refreshTali(): Promise<void> {
  try {
    const today = todayLocal();
    const cached = (await localDb.meta.get(PROGRESS_CACHE_KEY))?.value as Progress | undefined;
    if (cached?.totals && cached.end === today) return;
    const fresh = await apiJson<Progress>(`/api/progress/${today}`);
    if (!fresh?.totals) return;
    await localDb.meta.put({ key: PROGRESS_CACHE_KEY, value: fresh });
    notifyTali();
  } catch { /* sin señal se queda lo guardado */ }
}

export function readGearChoice(): GearChoice {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(GEAR_KEY) ?? '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as GearChoice : {};
  } catch {
    return {};
  }
}

function equip(zone: GearZone, gear: MascotGear | null): void {
  try { localStorage.setItem(GEAR_KEY, JSON.stringify({ ...readGearChoice(), [zone]: gear })); } catch { /* sin almacenamiento */ }
  notifyTali();
}

export function useTali(): { state: MascotState | null; loaded: boolean; worn: MascotGear[]; equip: typeof equip } {
  const [state, setState] = useState<MascotState | null>(null);
  // Distingue "aún leyendo" de "sin progreso descargado": en ambos `state` es null.
  const [loaded, setLoaded] = useState(false);
  const [choice, setChoice] = useState<GearChoice>(readGearChoice);
  useEffect(() => {
    let alive = true;
    const load = () => {
      setChoice(readGearChoice());
      void readTali().then((s) => { if (alive) setState(s); }).catch(() => undefined)
        .then(() => { if (alive) setLoaded(true); });
    };
    load();
    window.addEventListener(TALI_EVENT, load);
    return () => { alive = false; window.removeEventListener(TALI_EVENT, load); };
  }, []);
  return { state, loaded, worn: wornGear(state?.level ?? 1, choice), equip };
}
