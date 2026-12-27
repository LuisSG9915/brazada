import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { useEffect, useRef, useState } from 'preact/hooks';

/** Pulso en vivo de una banda o un reloj con Bluetooth estándar (HeartRatePlugin.kt). */
export type HrSensor = { id: string; name: string };
/** `off`: Bluetooth apagado o sin permiso. `missing`: no apareció o no transmite. */
export type HrState = 'idle' | 'connecting' | 'connected' | 'missing' | 'off';
/** Acumulado de la sesión, ponderado por tiempo. */
export type HrStats = { sec: number; sum: number; max: number };
type Status = { supported: boolean; granted: boolean; enabled: boolean };

interface HeartRatePlugin {
  status(): Promise<Status>;
  prepare(): Promise<Status>;
  scan(): Promise<void>;
  connect(options: { id: string }): Promise<void>;
  disconnect(): Promise<void>;
  addListener(name: 'device', fn: (d: HrSensor) => void): Promise<PluginListenerHandle>;
  addListener(name: 'state', fn: (s: { state: HrState }) => void): Promise<PluginListenerHandle>;
  addListener(name: 'hr', fn: (m: { bpm: number }) => void): Promise<PluginListenerHandle>;
}
const HeartRate = registerPlugin<HeartRatePlugin>('HeartRate');

export const HR_SENSOR_KEY = 'brazada.hr_sensor';
export const NO_STATS: HrStats = { sec: 0, sum: 0, max: 0 };
/** Sin dato nuevo en este tiempo, el último pulso ya no se muestra ni cuenta. */
const STALE_MS = 5000;
/** Lo que dura una búsqueda en HeartRatePlugin.kt (FIND_MS). */
export const SEARCH_MS = 20_000;
/** Con menos de esto cubierto, la media no representa la sesión. */
const MIN_COVERAGE = 0.5;
const MIN_SECONDS = 60;

/** Los APK anteriores a 1.9 y el navegador no traen el plugin. */
const hasPlugin = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('HeartRate');

function savedSensor(): HrSensor | null {
  try {
    const s = JSON.parse(localStorage.getItem(HR_SENSOR_KEY) ?? 'null') as HrSensor | null;
    return s && typeof s.id === 'string' && s.id ? { id: s.id, name: String(s.name ?? '') } : null;
  } catch {
    return null;
  }
}
function storeSensor(s: HrSensor | null) {
  try {
    if (s) localStorage.setItem(HR_SENSOR_KEY, JSON.stringify(s));
    else localStorage.removeItem(HR_SENSOR_KEY);
  } catch {
    /* almacenamiento no disponible */
  }
}

export function addSample(s: HrStats, bpm: number, sinceLastMs: number): HrStats {
  const dt = Math.min(STALE_MS, Math.max(0, sinceLastMs)) / 1000;
  return { sec: s.sec + dt, sum: s.sum + bpm * dt, max: Math.max(s.max, bpm) };
}

/** Media y máximo para guardar, o null si el sensor cubrió poco de la sesión. */
export function sessionHr(s: HrStats, sessionSec: number): { avg_hr: number; max_hr: number } | null {
  if (s.sec < MIN_SECONDS || s.sec < sessionSec * MIN_COVERAGE) return null;
  return { avg_hr: Math.round(s.sum / s.sec), max_hr: s.max };
}

/** `on`: hay rutina en marcha. `counting`: el tiempo de la sesión corre (en pausa se ve el pulso, pero no suma). */
export function useHeartRate(on: boolean, counting: boolean) {
  const [available, setAvailable] = useState(false);
  const [sensor, setSensor] = useState<HrSensor | null>(savedSensor);
  const [state, setState] = useState<HrState>('idle');
  const [bpm, setBpm] = useState<number | null>(null);
  const [found, setFound] = useState<HrSensor[]>([]);
  const [stats, setStats] = useState<HrStats>(NO_STATS);
  const counts = useRef(counting);
  counts.current = counting;
  const lastAt = useRef<number | null>(null);
  const stale = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  if (!counting) lastAt.current = null;

  async function link(s: HrSensor) {
    setState('connecting');
    setBpm(null);
    try {
      await HeartRate.connect({ id: s.id });
    } catch {
      setState('off');
    }
  }

  useEffect(() => {
    if (!on || !hasPlugin()) return;
    let active = true;
    const handles: PluginListenerHandle[] = [];
    const keep = async (h: Promise<PluginListenerHandle>) => {
      const x = await h;
      if (active) handles.push(x);
      else void x.remove();
    };
    void (async () => {
      try {
        await Promise.all([
          keep(HeartRate.addListener('device', (d) => setFound((l) => (l.some((x) => x.id === d.id) ? l : [...l, d])))),
          keep(
            HeartRate.addListener('state', (s) => {
              setState(s.state);
              if (s.state !== 'connected') {
                setBpm(null);
                lastAt.current = null;
              }
            }),
          ),
          keep(
            HeartRate.addListener('hr', (m) => {
              const now = Date.now();
              setBpm(m.bpm);
              clearTimeout(stale.current);
              stale.current = setTimeout(() => {
                setBpm(null);
                lastAt.current = null;
              }, STALE_MS);
              if (!counts.current) return;
              const since = lastAt.current == null ? 0 : now - lastAt.current;
              lastAt.current = now;
              setStats((s) => addSample(s, m.bpm, since));
            }),
          ),
        ]);
        const st = await HeartRate.status();
        if (!active) return;
        setAvailable(st.supported);
        const saved = savedSensor();
        // Sin permiso no se pide nada al abrir: solo cuando la persona toca la pastilla.
        if (saved && st.granted) {
          if (st.enabled) await link(saved);
          else setState('off');
        }
      } catch {
        /* sin pulso, la rutina sigue igual */
      }
    })();
    return () => {
      active = false;
      clearTimeout(stale.current);
      setBpm(null);
      setState('idle');
      for (const h of handles) void h.remove();
      void HeartRate.disconnect().catch(() => undefined);
    };
  }, [on]);

  return {
    available,
    sensor,
    state,
    bpm,
    found,
    stats,
    setStats,
    /** Pide permiso si hace falta y busca sensores cerca. */
    async search() {
      setFound([]);
      try {
        const st = await HeartRate.prepare();
        if (!st.granted || !st.enabled) {
          setState('off');
          return;
        }
        await HeartRate.disconnect();
        setBpm(null);
        setState('idle');
        await HeartRate.scan();
      } catch {
        setState('off');
      }
    },
    async pick(s: HrSensor) {
      storeSensor(s);
      setSensor(s);
      await link(s);
    },
    /** Buscar corta la conexión: si se cierra sin elegir, vuelve al sensor de siempre. */
    async resume() {
      if (sensor && state === 'idle') await link(sensor);
    },
    async forget() {
      storeSensor(null);
      setSensor(null);
      setState('idle');
      setBpm(null);
      await HeartRate.disconnect().catch(() => undefined);
    },
  };
}
export type HeartRateLink = ReturnType<typeof useHeartRate>;
