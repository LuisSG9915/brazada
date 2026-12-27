import { Health, type HealthDataType } from '@capgo/capacitor-health';
import { localDb } from './db/local';
import { isGentleMode } from './gentle-mode';
import { isMinorProfile, needsConsent } from './consent-gate';
import { isHealthConnectHost } from './health-connect';

/**
 * Escribir en Health Connect (opt-in, solo Android): agua y comidas (energía y proteína) que la persona registra aquí,
 * para que otras apps las vean. Solo lo nuevo desde que se activó. Lo que se borra o edita después en Tali Fitness
 * NO se corrige en Health Connect (el plugin no puede borrar ni actualizar).
 * No se escriben peso ni entrenos: esos se leen de vuelta y se duplicarían.
 */
const KEY = 'brazada.hc_write';
const LEDGER = 'hc_written';
const LEDGER_MAX = 2000;
const SETTLE_MS = 2 * 60_000;

export const WRITE_TYPES: HealthDataType[] = ['dietaryWater', 'dietaryEnergyConsumed', 'dietaryProtein'];

export function getHcWrite(): { on: boolean; since: string | null } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { on: v.on === true, since: typeof v.since === 'string' ? v.since : null };
  } catch {
    return { on: false, since: null };
  }
}

/** Pide permiso de escritura y activa. false si no se concedió ninguno. */
export async function enableHcWrite(): Promise<boolean> {
  if (!isHealthConnectHost()) return false;
  const st = await Health.requestAuthorization({ write: WRITE_TYPES });
  if (!st.writeAuthorized.some((t) => WRITE_TYPES.includes(t))) return false;
  try {
    localStorage.setItem(KEY, JSON.stringify({ on: true, since: new Date().toISOString() }));
  } catch {
    /* sin almacenamiento */
  }
  return true;
}

export function disableHcWrite(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento */
  }
}

type Row = Record<string, unknown> & { id: string; deleted_at?: string | null };

async function readLedger(): Promise<Record<string, 1>> {
  return ((await localDb.meta.get(LEDGER))?.value as Record<string, 1> | undefined) ?? {};
}
async function markWritten(ledger: Record<string, 1>, id: string) {
  ledger[id] = 1;
  const keys = Object.keys(ledger);
  for (const k of keys.slice(0, Math.max(0, keys.length - LEDGER_MAX))) delete ledger[k];
  await localDb.meta.put({ key: LEDGER, value: ledger });
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

let running: Promise<{ water: number; meals: number }> | null = null;

/** Escribe lo pendiente. Seguro de llamar muchas veces; nunca lanza. */
export function pushToHealthConnect(): Promise<{ water: number; meals: number }> {
  if (!running)
    running = run()
      .catch(() => ({ water: 0, meals: 0 }))
      .finally(() => {
        running = null;
      });
  return running;
}

async function run(): Promise<{ water: number; meals: number }> {
  const out = { water: 0, meals: 0 };
  const cfg = getHcWrite();
  if (!cfg.on || !cfg.since || !isHealthConnectHost()) return out;
  if ((await isMinorProfile()) || (await needsConsent())) return out;
  const auth = await Health.checkAuthorization({ write: WRITE_TYPES });
  const can = (t: HealthDataType) => auth.writeAuthorized.includes(t);
  const ledger = await readLedger();
  const now = Date.now();

  if (can('dietaryWater')) {
    const rows = (await localDb.table('water_log').toArray()) as Row[];
    for (const r of rows) {
      const ml = num(r.ml);
      const at = String(r.logged_at ?? '');
      if (r.deleted_at || ledger[r.id] || ml == null || at < cfg.since) continue;
      await Health.saveSample({ dataType: 'dietaryWater', value: ml / 1000, unit: 'liter', startDate: at });
      await markWritten(ledger, r.id);
      out.water++;
    }
  }

  // Modo suave: nunca se publican calorías ni macros.
  if (!isGentleMode() && (can('dietaryEnergyConsumed') || can('dietaryProtein'))) {
    const meals = (await localDb.table('meal').toArray()) as Row[];
    for (const m of meals) {
      const at = String(m.eaten_at ?? '');
      if (m.deleted_at || ledger[m.id] || at < cfg.since) continue;
      if (now - Date.parse(String(m.updated_at ?? at)) < SETTLE_MS) continue; // aún se puede estar editando
      const items = ((await localDb.table('meal_item').where('meal_id').equals(m.id).toArray()) as Row[]).filter(
        (i) => !i.deleted_at,
      );
      // Los nutrientes los calcula el servidor: sin ellos todavía, se reintenta en la próxima sincronización.
      if (items.length === 0 || items.some((i) => num(i.kcal) == null)) continue;
      const kcal = items.reduce((a, i) => a + (num(i.kcal) ?? 0), 0);
      const protein = items.reduce((a, i) => a + (num(i.protein_g) ?? 0), 0);
      if (can('dietaryEnergyConsumed') && kcal > 0)
        await Health.saveSample({
          dataType: 'dietaryEnergyConsumed',
          value: Math.round(kcal),
          unit: 'kilocalorie',
          startDate: at,
        });
      if (can('dietaryProtein') && protein > 0)
        await Health.saveSample({
          dataType: 'dietaryProtein',
          value: Math.round(protein * 10) / 10,
          unit: 'gram',
          startDate: at,
        });
      await markWritten(ledger, m.id);
      out.meals++;
    }
  }
  return out;
}
