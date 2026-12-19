import { parseCustomPhases, serializePhases, type Phase } from '../../shared/breath/phases';

/** Preferencias y presets propios: solo en este teléfono (localStorage). Las sesiones sí se sincronizan. */
const PREFS_KEY = 'breath-prefs';
const PRESETS_KEY = 'breath-presets';
export const MAX_PRESETS = 2;

export type BreathPrefs = { haptics: boolean; guide: boolean; sound: boolean };
export type BreathPreset = { name: string; phases: Phase[] };

function read(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sin almacenamiento */ }
}

export function loadPrefs(): BreathPrefs {
  const p = read(PREFS_KEY) as Partial<BreathPrefs> | null;
  return { haptics: p?.haptics === true, guide: p?.guide !== false, sound: p?.sound === true };
}
export function savePrefs(prefs: BreathPrefs) { write(PREFS_KEY, prefs); }

export function loadPresets(): BreathPreset[] {
  const raw = read(PRESETS_KEY);
  if (!Array.isArray(raw)) return [];
  const out: BreathPreset[] = [];
  for (const r of raw.slice(0, MAX_PRESETS)) {
    const phases = typeof r?.phases === 'string' ? parseCustomPhases(r.phases) : null;
    if (phases && typeof r.name === 'string') out.push({ name: r.name.slice(0, 24), phases });
  }
  return out;
}

/** Guarda un preset; con el máximo lleno reemplaza el más antiguo. */
export function addPreset(phases: Phase[]): BreathPreset[] {
  const list = loadPresets();
  const next = [...list, { name: `Mi ritmo ${list.length >= MAX_PRESETS ? MAX_PRESETS : list.length + 1}`, phases }].slice(-MAX_PRESETS)
    .map((p, i) => ({ ...p, name: `Mi ritmo ${i + 1}` }));
  write(PRESETS_KEY, next.map((p) => ({ name: p.name, phases: serializePhases(p.phases) })));
  return next;
}
