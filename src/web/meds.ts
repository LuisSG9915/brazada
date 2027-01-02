import { localDb, remove, save } from './db/local';

export interface Med {
  id: string;
  name: string;
  dose?: string | null;
  kind: 'medicamento' | 'suplemento';
  time_hhmm?: string | null;
  status?: string;
  deleted_at?: string | null;
}

/** Aviso en la misma pantalla de que cambió una toma (lo escucha «Tu cuerpo hoy»). */
export const MEDS_EVENT = 'brazada:meds-changed';

/** Id del registro de una toma: único por medicamento y día, así dos dispositivos convergen sin duplicar. */
export const medLogId = (medId: string, date: string) => `${medId}_${date}`;

/** Por hora (sin hora, al final) y luego por nombre: el mismo orden en Hoy y en Medicamentos. */
export const compareMeds = (a: Med, b: Med) =>
  (a.time_hhmm ?? '99:99').localeCompare(b.time_hhmm ?? '99:99') || a.name.localeCompare(b.name, 'es');

/** Medicamentos activos (sin borrar), ordenados por hora y luego por nombre. Nunca lanza. */
export async function activeMeds(): Promise<Med[]> {
  try {
    const rows = (await localDb.table('medication').toArray()) as Med[];
    return rows.filter((m) => !m.deleted_at && (m.status ?? 'activo') === 'activo').sort(compareMeds);
  } catch {
    return [];
  }
}

/** Ids de medicamentos tomados en `date`. Nunca lanza. */
export async function takenIds(date: string): Promise<Set<string>> {
  try {
    const rows = (await localDb.table('medication_log').where('local_date').equals(date).toArray()) as {
      medication_id: string;
      deleted_at?: string | null;
    }[];
    return new Set(rows.filter((r) => !r.deleted_at).map((r) => r.medication_id));
  } catch {
    return new Set();
  }
}

/** Marca o desmarca la toma de un día y avisa a las demás vistas. */
export async function setTaken(medId: string, date: string, taken: boolean): Promise<void> {
  const id = medLogId(medId, date);
  if (taken)
    await save('medication_log', { id, medication_id: medId, local_date: date, taken_at: new Date().toISOString() });
  else await remove('medication_log', id);
  window.dispatchEvent(new Event(MEDS_EVENT));
}
