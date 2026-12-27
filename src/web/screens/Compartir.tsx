import { aiConsentMessage } from '../consent-message';
import { useEffect, useState } from 'preact/hooks';
import { Jargon } from '../components/Jargon';
import { useLocation } from 'preact-iso';
import { apiJson } from '../api';
import { enqueuePendingAi, localDb, PendingAiFullError, save } from '../db/local';
import { processPendingAi, syncNow } from '../db/sync';
import { SHARED_TEXT_KEY } from '../share-intent';
import { slotForTime } from '../slots';
import { compressMealPhoto } from '../image';
import { handOffMealPhoto } from '../photo-handoff';
import { IconBack, IconMoon, IconWave } from '../components/Icons';
import { newId } from '../../shared/ids';
import { todayLocal } from '../today';
import { formatHours } from '../../shared/sleep';
import { ACTIVITY_LABEL, rpeFromTe } from '../../shared/workout-metrics';
import { navigateBack } from '../back';

export const SHARE_CACHE = 'brazada-share';
export const SHARED_IMAGE_URL = '/__shared_image__';

type ParsedSleep = {
  sleep_h: number | null;
  bed_time: string | null;
  wake_time: string | null;
  deep_min: number | null;
  rem_min: number | null;
  light_min: number | null;
  awake_min: number | null;
  score: number | null;
  resting_hr: number | null;
  hrv_ms: number | null;
  note: string | null;
  error?: 'no_entendido';
};

type ParsedWorkout = {
  activity: string | null;
  date: string | null;
  start_time: string | null;
  duration_min: number | null;
  distance_m: number | null;
  kcal_device: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  steps: number | null;
  avg_cadence_spm: number | null;
  ascent_m: number | null;
  descent_m: number | null;
  aerobic_te: number | null;
  anaerobic_te: number | null;
  vo2max: number | null;
  recovery_h: number | null;
  hr_zones: number[] | null;
  swolf: number | null;
  stroke: string | null;
  note: string | null;
  error?: 'no_entendido';
};

type Result = { kind: 'sleep'; data: ParsedSleep } | { kind: 'workout'; data: ParsedWorkout };

async function clearSharedCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(SHARE_CACHE);
    await cache.delete(SHARED_IMAGE_URL);
  } catch {
    // Ignorar errores de almacenamiento al limpiar.
  }
}

export function Compartir({ onDone = () => {} }: { onDone?: () => void }) {
  const { route } = useLocation();
  const [loading, setLoading] = useState(true);
  const [sharedText, setSharedText] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<'' | 'sleep' | 'workout' | 'saving'>('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    let alive = true;
    let objUrl: string | null = null;
    (async () => {
      try {
        const t = (await localDb.meta.get(SHARED_TEXT_KEY))?.value;
        if (alive && typeof t === 'string' && t.trim()) setSharedText(t);
      } catch {
        /* sin almacenamiento */
      }
      if (typeof caches === 'undefined') {
        if (alive) setLoading(false);
        return;
      }
      try {
        const cache = await caches.open(SHARE_CACHE);
        const res = await cache.match(SHARED_IMAGE_URL);
        if (!res) {
          if (alive) setLoading(false);
          return;
        }
        const imgBlob = await res.blob();
        if (!alive) return;
        objUrl = URL.createObjectURL(imgBlob);
        setBlob(imgBlob);
        setPreviewUrl(objUrl);
      } catch {
        // Sin captura disponible.
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, []);

  async function analyze(kind: 'sleep' | 'workout') {
    if (!blob) return;
    setBusy(kind);
    setError('');
    setResult(null);
    try {
      const dataUrl = await compressMealPhoto(blob, 1600, 0.85);
      if (kind === 'sleep') {
        const r = await apiJson<ParsedSleep>('/api/wellness/parse-sleep', {
          method: 'POST',
          body: JSON.stringify({ image: dataUrl }),
        });
        if (r.error === 'no_entendido') {
          setError(r.note || 'No pudimos leer el sueño en esa captura. Prueba con otra imagen o regístralo a mano.');
          return;
        }
        setResult({ kind: 'sleep', data: r });
      } else {
        const r = await apiJson<ParsedWorkout>('/api/workouts/parse-screenshot', {
          method: 'POST',
          body: JSON.stringify({ image: dataUrl }),
        });
        if (r.error === 'no_entendido') {
          setError(r.note || 'No pudimos leer el entreno en esa captura. Prueba con otra imagen o regístralo a mano.');
          return;
        }
        setResult({ kind: 'workout', data: r });
      }
    } catch (err) {
      const status = (err as { status?: number }).status;
      setError(
        aiConsentMessage(err) ??
          (status === 429
            ? 'Llegaste al límite de lecturas con IA de hoy. Puedes registrarlo a mano.'
            : 'No pudimos leer la captura ahora. Revisa tu conexión e inténtalo de nuevo.'),
      );
    } finally {
      setBusy('');
    }
  }

  async function confirmSave() {
    if (!result) return;
    setBusy('saving');
    setError('');
    try {
      if (result.kind === 'sleep') {
        const d = todayLocal();
        const r = result.data;
        const prev = (await localDb.table('wellness').get(d)) as Record<string, unknown> | undefined;
        await save('wellness', {
          ...(prev ?? {}),
          id: d,
          local_date: d,
          sleep_h: r.sleep_h ?? prev?.sleep_h ?? null,
          bed_time: r.bed_time ?? prev?.bed_time ?? null,
          wake_time: r.wake_time ?? prev?.wake_time ?? null,
          deep_min: r.deep_min != null ? Math.round(r.deep_min) : (prev?.deep_min ?? null),
          rem_min: r.rem_min != null ? Math.round(r.rem_min) : (prev?.rem_min ?? null),
          light_min: r.light_min != null ? Math.round(r.light_min) : (prev?.light_min ?? null),
          awake_min: r.awake_min != null ? Math.round(r.awake_min) : (prev?.awake_min ?? null),
          resting_hr: r.resting_hr ?? prev?.resting_hr ?? null,
          hrv_ms: r.hrv_ms ?? prev?.hrv_ms ?? null,
          source: 'screenshot',
        });
      } else {
        const r = result.data;
        const activity = r.activity || 'otro';
        const kind = activity === 'natacion' ? 'swim' : activity === 'fuerza' || activity === 'casa' ? 'gym' : 'other';
        const rpe = rpeFromTe(r.aerobic_te, r.anaerobic_te) ?? 5;
        await save('workout', {
          id: newId(),
          local_date: r.date || todayLocal(),
          started_at: null,
          kind,
          activity,
          stroke: kind === 'swim' ? (r.stroke ?? null) : null,
          duration_min: Math.max(1, Math.round(r.duration_min ?? 30)),
          moving_min: null,
          distance_m: r.distance_m ?? null,
          avg_hr: r.avg_hr ?? null,
          max_hr: r.max_hr ?? null,
          steps: r.steps ?? null,
          avg_cadence_spm: r.avg_cadence_spm ?? null,
          ascent_m: r.ascent_m ?? null,
          descent_m: r.descent_m ?? null,
          aerobic_te: r.aerobic_te ?? null,
          anaerobic_te: r.anaerobic_te ?? null,
          vo2max: r.vo2max ?? null,
          recovery_h: r.recovery_h ?? null,
          hr_zones: r.hr_zones ? JSON.stringify(r.hr_zones) : null,
          swolf: kind === 'swim' ? (r.swolf ?? null) : null,
          kcal_device: r.kcal_device ?? null,
          rpe,
          notes: r.note ?? null,
          source: 'screenshot',
        });
      }
      await clearSharedCache();
      void syncNow().catch(() => undefined);
      onDone();
    } catch {
      setError('No pudimos guardar el registro. Inténtalo de nuevo.');
      setBusy('');
    }
  }

  async function discard() {
    await clearSharedCache();
    await localDb.meta.delete(SHARED_TEXT_KEY).catch(() => undefined);
    onDone();
  }

  /** Foto o texto compartido → bandeja de IA (funciona sin señal; se analiza al volver). */
  async function toQueue(kind: 'meal' | 'quick_log') {
    setBusy('saving');
    setError('');
    try {
      const now = new Date();
      const id = newId();
      if (kind === 'meal' && blob) {
        const dataUrl = await compressMealPhoto(blob, 1024, 0.8);
        if (navigator.onLine) {
          // Con señal se analiza directo en Nueva comida; la bandeja queda para cuando no hay red.
          handOffMealPhoto(dataUrl);
          await clearSharedCache();
          route('/comida/nueva');
          return;
        }
        await enqueuePendingAi({
          id,
          kind: 'meal',
          local_date: todayLocal(),
          slot: slotForTime(now.getHours(), now.getMinutes()),
          photo_data_url: dataUrl,
          photo_mime: dataUrl.match(/^data:([^;]+);/)?.[1] ?? 'image/webp',
        });
        await clearSharedCache();
      } else if (sharedText) {
        await enqueuePendingAi(
          kind === 'meal'
            ? {
                id,
                kind: 'meal',
                local_date: todayLocal(),
                slot: slotForTime(now.getHours(), now.getMinutes()),
                text: sharedText,
              }
            : { id, kind: 'quick_log', local_date: todayLocal(), slot: '', text: sharedText },
        );
        await localDb.meta.delete(SHARED_TEXT_KEY);
      } else {
        return;
      }
      void processPendingAi().catch(() => undefined);
      if (kind === 'meal') route('/comida');
      else {
        setSharedText(null);
        setNotice('Listo: lo verás en «Dictar entreno o agua» para confirmarlo.');
      }
    } catch (err) {
      setError(err instanceof PendingAiFullError ? err.message : 'No se pudo guardar. Intenta de nuevo.');
    } finally {
      setBusy('');
    }
  }

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/"
          aria-label="Volver a Hoy"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack('/');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Captura compartida</h1>
          <p class="subbar-sub">Elige qué tipo de captura enviaste a Tali Fitness</p>
        </div>
      </header>

      {loading && (
        <section class="card" aria-busy="true">
          <p class="muted">Cargando captura…</p>
        </section>
      )}

      {notice && (
        <section class="card" role="status">
          <p>{notice}</p>
          <p style={{ marginTop: '0.75rem' }}>
            <a
              class="btn primary"
              href="/"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                navigateBack('/');
              }}
            >
              Volver a Hoy
            </a>
          </p>
        </section>
      )}

      {!loading && !previewUrl && sharedText && (
        <section class="card" aria-label="Texto compartido">
          <p>{sharedText}</p>
          <div class="share-actions">
            <button type="button" class="btn primary" disabled={busy !== ''} onClick={() => void toQueue('meal')}>
              Registrar como comida
            </button>
            <button type="button" class="btn" disabled={busy !== ''} onClick={() => void toQueue('quick_log')}>
              Entreno, agua o molestia
            </button>
            <button type="button" class="btn" disabled={busy !== ''} onClick={() => void discard()}>
              Descartar
            </button>
          </div>
          {error && (
            <p class="alert" role="alert">
              {error}
            </p>
          )}
        </section>
      )}

      {!loading && !previewUrl && !sharedText && !notice && (
        <section class="card">
          <p>No hay ninguna captura pendiente.</p>
          <p class="muted">
            Cuando compartas una captura de sueño o de entreno desde tu teléfono hacia Tali Fitness, aparecerá aquí
            lista para leerse en un toque.
          </p>
          <p style={{ marginTop: '0.75rem' }}>
            <a
              class="btn primary"
              href="/"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                navigateBack('/');
              }}
            >
              Volver a Hoy
            </a>
          </p>
        </section>
      )}

      {!loading && previewUrl && (
        <>
          <section class="card share-preview-card">
            <img class="share-preview" src={previewUrl} alt="Captura compartida" />
            <div class="share-actions">
              <button type="button" class="btn primary" disabled={busy !== ''} onClick={() => void analyze('sleep')}>
                <IconMoon size={18} />
                <span>{busy === 'sleep' ? 'Leyendo sueño…' : 'Es captura de sueño'}</span>
              </button>
              <button type="button" class="btn primary" disabled={busy !== ''} onClick={() => void analyze('workout')}>
                <IconWave size={18} />
                <span>{busy === 'workout' ? 'Leyendo entreno…' : 'Es captura de entreno'}</span>
              </button>
              <button type="button" class="btn" disabled={busy !== ''} onClick={() => void toQueue('meal')}>
                <span>Es foto de comida</span>
              </button>
            </div>
            {error && (
              <p class="alert" role="alert">
                {error}
              </p>
            )}
          </section>

          {result?.kind === 'sleep' && (
            <section class="card share-summary" aria-label="Resumen de sueño">
              <h2>Resumen de sueño</h2>
              <dl class="metric-grid">
                {result.data.sleep_h != null && (
                  <div>
                    <dt>Duración</dt>
                    <dd class="num">{formatHours(result.data.sleep_h)}</dd>
                  </div>
                )}
                {result.data.bed_time && (
                  <div>
                    <dt>Acostarse</dt>
                    <dd class="num">{result.data.bed_time}</dd>
                  </div>
                )}
                {result.data.wake_time && (
                  <div>
                    <dt>Despertar</dt>
                    <dd class="num">{result.data.wake_time}</dd>
                  </div>
                )}
                {result.data.resting_hr != null && (
                  <div>
                    <dt>FC reposo</dt>
                    <dd class="num">{result.data.resting_hr} lpm</dd>
                  </div>
                )}
                {result.data.hrv_ms != null && (
                  <div>
                    <dt>
                      <Jargon term="VFC" />
                    </dt>
                    <dd class="num">{result.data.hrv_ms} ms</dd>
                  </div>
                )}
                {result.data.score != null && (
                  <div>
                    <dt>Puntuación</dt>
                    <dd class="num">{result.data.score}</dd>
                  </div>
                )}
              </dl>
              {result.data.note && <p class="muted">{result.data.note}</p>}
              <div class="share-confirm-actions">
                <button
                  type="button"
                  class="btn primary"
                  disabled={busy === 'saving'}
                  onClick={() => void confirmSave()}
                >
                  {busy === 'saving' ? 'Guardando…' : 'Guardar sueño'}
                </button>
                <button type="button" class="btn" disabled={busy === 'saving'} onClick={() => void discard()}>
                  Descartar
                </button>
              </div>
            </section>
          )}

          {result?.kind === 'workout' && (
            <section class="card share-summary" aria-label="Resumen de entreno">
              <h2>Resumen de entreno</h2>
              <dl class="metric-grid">
                <div>
                  <dt>Actividad</dt>
                  <dd>
                    {(result.data.activity && ACTIVITY_LABEL[result.data.activity]) ||
                      result.data.activity ||
                      'Entreno'}
                  </dd>
                </div>
                {result.data.duration_min != null && (
                  <div>
                    <dt>Duración</dt>
                    <dd class="num">{Math.round(result.data.duration_min)} min</dd>
                  </div>
                )}
                {result.data.distance_m != null && (
                  <div>
                    <dt>Distancia</dt>
                    <dd class="num">
                      {result.data.distance_m < 1000
                        ? `${Math.round(result.data.distance_m)} m`
                        : `${(result.data.distance_m / 1000).toFixed(2)} km`}
                    </dd>
                  </div>
                )}
                {result.data.kcal_device != null && (
                  <div>
                    <dt>Calorías</dt>
                    <dd class="num">{Math.round(result.data.kcal_device)} kcal</dd>
                  </div>
                )}
                {result.data.avg_hr != null && (
                  <div>
                    <dt>FC prom</dt>
                    <dd class="num">{Math.round(result.data.avg_hr)} lpm</dd>
                  </div>
                )}
              </dl>
              {result.data.note && <p class="muted">{result.data.note}</p>}
              <div class="share-confirm-actions">
                <button
                  type="button"
                  class="btn primary"
                  disabled={busy === 'saving'}
                  onClick={() => void confirmSave()}
                >
                  {busy === 'saving' ? 'Guardando…' : 'Guardar entreno'}
                </button>
                <button type="button" class="btn" disabled={busy === 'saving'} onClick={() => void discard()}>
                  Descartar
                </button>
              </div>
            </section>
          )}

          {!result && (
            <button type="button" class="btn" disabled={busy !== ''} onClick={() => void discard()}>
              Descartar captura
            </button>
          )}
        </>
      )}
    </main>
  );
}
