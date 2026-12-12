import { newId } from '../shared/ids';
import { save } from './db/local';

export const WATER_EVENT = 'brazada:water';
export type WaterAdded = { id: string; ml: number; logged_at: string; local_date: string };

/** Guarda un vaso de agua y avisa a la pantalla abierta (Hoy) para que se actualice sin recargar. */
export async function addWater(localDate: string, ml = 250): Promise<WaterAdded> {
  const entry: WaterAdded = { id: newId(), ml, logged_at: new Date().toISOString(), local_date: localDate };
  await save('water_log', entry);
  window.dispatchEvent(new CustomEvent<WaterAdded>(WATER_EVENT, { detail: entry }));
  return entry;
}
