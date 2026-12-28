import { newId } from '../../shared/ids';
import { parseCustomPhases, serializePhases, type Phase } from '../../shared/breath/phases';
import { VOICE_MODES, type VoiceMode } from '../../shared/breath/voice';
import { SOUNDSCAPE_IDS, type SoundscapeId } from '../../shared/breath/sound';

/** Preferencias y presets propios: solo en este teléfono (localStorage). Las sesiones sí se sincronizan. */
const PREFS_KEY = 'breath-prefs';
const PRESETS_KEY = 'breath-presets';
export const MAX_PRESETS = 6;
export const MAX_PRESET_NAME = 28;

export type BreathPrefs = {
  haptics: boolean;
  guide: boolean;
  /** Espejo de `soundscape !== 'silencio'` para compatibilidad regresiva con clientes/tests previos. */
  sound: boolean;
  soundscape: SoundscapeId;
  voice: VoiceMode;
  /** «Sugerido ahora» usa el ánimo de sesiones anteriores. */
  learn: boolean;
};
export type BreathPreset = { id: string; name: string; phases: Phase[] };

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* sin almacenamiento */
  }
}

const isSoundscape = (v: unknown): v is SoundscapeId =>
  typeof v === 'string' && (SOUNDSCAPE_IDS as readonly string[]).includes(v);

const cleanName = (raw: string): string => raw.trim().slice(0, MAX_PRESET_NAME);

export function loadPrefs(): BreathPrefs {
  const p = read(PREFS_KEY) as Partial<BreathPrefs> | null;
  const soundscape: SoundscapeId = isSoundscape(p?.soundscape)
    ? p.soundscape
    : p?.sound === true
      ? 'oleaje'
      : 'silencio';
  return {
    haptics: p?.haptics === true,
    guide: p?.guide !== false,
    sound: soundscape !== 'silencio',
    soundscape,
    voice: VOICE_MODES.find((m) => m === p?.voice) ?? 'no',
    learn: p?.learn !== false,
  };
}

export function savePrefs(prefs: BreathPrefs) {
  const soundscape: SoundscapeId = isSoundscape(prefs.soundscape)
    ? prefs.soundscape
    : prefs.sound
      ? 'oleaje'
      : 'silencio';
  write(PREFS_KEY, {
    haptics: prefs.haptics === true,
    guide: prefs.guide !== false,
    sound: soundscape !== 'silencio',
    soundscape,
    voice: prefs.voice,
    learn: prefs.learn !== false,
  });
}

function persistPresets(list: BreathPreset[]): BreathPreset[] {
  const normalized = list.slice(0, MAX_PRESETS).map((p) => ({
    ...p,
    id: p.id.startsWith('legacy-') ? newId() : p.id,
  }));
  write(
    PRESETS_KEY,
    normalized.map((p) => ({ id: p.id, name: p.name, phases: serializePhases(p.phases) })),
  );
  return normalized;
}

export function loadPresets(): BreathPreset[] {
  const raw = read(PRESETS_KEY);
  if (!Array.isArray(raw)) return [];
  const out: BreathPreset[] = [];
  for (let i = 0; i < raw.length && out.length < MAX_PRESETS; i++) {
    const r = raw[i] as { id?: unknown; name?: unknown; phases?: unknown } | null;
    if (!r || typeof r !== 'object') continue;
    const phases = typeof r.phases === 'string' ? parseCustomPhases(r.phases) : null;
    const name = typeof r.name === 'string' ? cleanName(r.name) : '';
    if (!phases || !name) continue;
    const id = typeof r.id === 'string' && r.id.trim().length > 0 ? r.id.trim() : `legacy-${i}`;
    out.push({ id, name, phases });
  }
  return out;
}

function nextDefaultName(list: BreathPreset[]): string {
  const used = new Set(list.map((p) => p.name.toLowerCase()));
  for (let n = 1; n <= MAX_PRESETS + 1; n++) {
    const candidate = `Mi ritmo ${n}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `Mi ritmo ${list.length + 1}`;
}

/** Guarda un nuevo preset hasta `MAX_PRESETS` (no borra existentes en silencio). */
export function addPreset(phases: Phase[], rawName?: string): BreathPreset[] {
  const list = loadPresets();
  if (list.length >= MAX_PRESETS) return list;
  const parsed = parseCustomPhases(serializePhases(phases));
  if (!parsed) return list;
  const name = rawName ? cleanName(rawName) || nextDefaultName(list) : nextDefaultName(list);
  return persistPresets([...list, { id: newId(), name, phases: parsed }]);
}

export function renamePreset(id: string, rawName: string): BreathPreset[] {
  const list = loadPresets();
  const name = cleanName(rawName);
  if (!name) return list;
  if (!list.some((p) => p.id === id)) return list;
  return persistPresets(list.map((p) => (p.id === id ? { ...p, name } : p)));
}

export function deletePreset(id: string): BreathPreset[] {
  const list = loadPresets();
  if (!list.some((p) => p.id === id)) return list;
  return persistPresets(list.filter((p) => p.id !== id));
}
