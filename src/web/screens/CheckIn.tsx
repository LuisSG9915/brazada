import { aiBlockedMessage } from '../ai-blocked';
import { NO_PAIN, PAIN_REGIONS, painLabel } from '../../shared/pain';
import { GLOSSARY } from '../glossary';
import { useEffect, useRef, useState } from 'preact/hooks';
import { WeightField } from '../components/UnitFields';
import { apiJson } from '../api';
import { navigateBack, useBackHandler } from '../back';
import { localDb, save } from '../db/local';
import { syncNow } from '../db/sync';
import { compressScreenshot } from '../image';
import { CheckInRapido } from '../components/CheckInRapido';
import { IconBack, IconCamera, IconMoon, IconWifiOff } from '../components/Icons';
import { newId } from '../../shared/ids';
import { queryDate, todayLocal } from '../today';
import { sleepHours, formatHours } from '../../shared/sleep';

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
  ai_run_id?: string;
  error?: 'no_entendido';
};

const SCALES: [key: 'sleep_quality' | 'fatigue' | 'stress' | 'soreness', label: string][] = [
  ['sleep_quality', 'Calidad del sueño'],
  ['fatigue', 'Fatiga'],
  ['stress', 'Estrés'],
  ['soreness', 'Dolor muscular'],
];
const REGIONS = PAIN_REGIONS.map((r) => [r, painLabel(r)] as const);
const INT_STAGE_KEYS = ['deep_min', 'rem_min', 'light_min', 'awake_min', 'awakenings'] as const;
const roundOptInt = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : v);

export function CheckIn({ onDone = () => {}, detailed = false }: { onDone?: () => void; detailed?: boolean }) {
  const [showDetail, setShowDetail] = useState(
    () => detailed || new URLSearchParams(location.search).get('detalle') === '1',
  );
  useBackHandler(!detailed && showDetail, () => setShowDetail(false));
  const [scores, setScores] = useState<Record<string, number | null>>({
    sleep_quality: null,
    fatigue: null,
    stress: null,
    soreness: null,
  });
  const [sleep, setSleep] = useState('');
  const [bed, setBed] = useState('');
  const [wake, setWake] = useState('');
  const computed = sleepHours(bed, wake);
  const [restingHr, setRestingHr] = useState('');
  const [hrvMs, setHrvMs] = useState('');
  const [source, setSource] = useState<'manual' | 'screenshot'>('manual');
  const [isOnline, setIsOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [shotDataUrl, setShotDataUrl] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [shotNote, setShotNote] = useState('');
  const [shotError, setShotError] = useState('');
  const [extracted, setExtracted] = useState<ParsedSleep | null>(null);
  const [pain, setPain] = useState<Record<string, string>>({});
  const [weight, setWeight] = useState('');
  const [saveError, setSaveError] = useState('');
  const edited = useRef<Set<string>>(new Set());

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    if (!showDetail) return;
    let alive = true;
    const date = queryDate() ?? todayLocal();
    void localDb
      .table('wellness')
      .get(date)
      .then((row) => {
        if (!alive || !row || row.deleted_at) return;
        const e = edited.current;
        if (row.bed_time && !e.has('bed')) setBed((cur) => cur || String(row.bed_time));
        if (row.wake_time && !e.has('wake')) setWake((cur) => cur || String(row.wake_time));
        if (row.sleep_h != null && !e.has('sleep')) setSleep((cur) => cur || String(row.sleep_h));
        if (row.resting_hr != null && !e.has('restingHr')) setRestingHr((cur) => cur || String(row.resting_hr));
        if (row.hrv_ms != null && !e.has('hrvMs')) setHrvMs((cur) => cur || String(row.hrv_ms));
        setScores((cur) => ({
          sleep_quality: cur.sleep_quality ?? (row.sleep_quality != null ? Number(row.sleep_quality) : null),
          fatigue: cur.fatigue ?? (row.fatigue != null ? Number(row.fatigue) : null),
          stress: cur.stress ?? (row.stress != null ? Number(row.stress) : null),
          soreness: cur.soreness ?? (row.soreness != null ? Number(row.soreness) : null),
        }));
        if (typeof row.pain_regions === 'string' && !e.has('pain')) {
          try {
            const list = JSON.parse(row.pain_regions) as { region?: string; level?: number }[];
            if (Array.isArray(list)) {
              setPain((cur) => {
                if (Object.keys(cur).length) return cur;
                const next: Record<string, string> = {};
                for (const item of list) {
                  if (item.region && item.level != null && item.level > 0) next[item.region] = String(item.level);
                }
                return next;
              });
            }
          } catch {
            /* ignorar JSON malformado */
          }
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [showDetail]);

  /** Al corregir la hora de dormir o despertar, las horas guardadas ya no valen: se recalculan salvo que las escriba. */
  function hoursFollowTimes() {
    if (!edited.current.has('sleep')) setSleep('');
  }

  async function analyzeShot(dataUrl: string) {
    setAnalyzing(true);
    setShotError('');
    setShotNote('');
    try {
      const r = await apiJson<ParsedSleep>('/api/wellness/parse-sleep', {
        method: 'POST',
        body: JSON.stringify({ image: dataUrl }),
      });
      if (r.error === 'no_entendido') {
        setExtracted(null);
        setShotError(
          r.note ||
            'No pudimos leer el sueño en esa captura. Intenta con otra imagen más clara o llena los datos a mano.',
        );
        return;
      }
      if (r.bed_time) {
        edited.current.add('bed');
        setBed(r.bed_time);
      }
      if (r.wake_time) {
        edited.current.add('wake');
        setWake(r.wake_time);
      }
      if (r.sleep_h != null) {
        edited.current.add('sleep');
        setSleep(String(r.sleep_h));
      }
      if (r.resting_hr != null) {
        edited.current.add('restingHr');
        setRestingHr(String(r.resting_hr));
      }
      if (r.hrv_ms != null) {
        edited.current.add('hrvMs');
        setHrvMs(String(r.hrv_ms));
      }
      setSource('screenshot');
      setExtracted(r);
      setShotNote(r.note ?? '');
    } catch (err) {
      const status = (err as { status?: number }).status;
      setExtracted(null);
      setShotError(
        aiBlockedMessage(err) ??
          (status === 429
            ? 'Llegaste al límite de lecturas con IA de hoy. Llena el sueño manualmente.'
            : 'La lectura de captura necesita conexión. Puedes llenar el sueño manualmente.'),
      );
    } finally {
      setAnalyzing(false);
    }
  }

  async function onPickScreenshot(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    setCompressing(true);
    setShotError('');
    setShotNote('');
    setExtracted(null);
    let dataUrl: string;
    try {
      dataUrl = await compressScreenshot(file);
      setShotDataUrl(dataUrl);
    } catch (err) {
      setShotDataUrl(null);
      setShotError(err instanceof Error && err.message ? err.message : 'No pudimos preparar la imagen.');
      setCompressing(false);
      return;
    }
    setCompressing(false);
    if (isOnline) await analyzeShot(dataUrl);
  }

  function clearScreenshot() {
    setShotDataUrl(null);
    setShotError('');
    setShotNote('');
    setExtracted(null);
  }

  async function submit(e: Event) {
    e.preventDefault();
    const date = queryDate() ?? todayLocal();
    const existing = (await localDb.table('wellness').get(date)) as Record<string, unknown> | undefined;
    const prev = existing && !existing.deleted_at ? existing : undefined;
    const ed = edited.current;
    const regions = REGIONS.map(([r]) => ({ region: r, level: Number(pain[r] || 0) })).filter((p) => p.level > 0);
    const rhrNum = restingHr.trim() ? Number(restingHr) : null;
    const hrvNum = hrvMs.trim() ? Number(hrvMs) : null;
    const stageFields: Record<string, unknown> = {};
    for (const k of INT_STAGE_KEYS) {
      if (prev?.[k] !== undefined) stageFields[k] = roundOptInt(prev[k]);
    }
    if (prev?.sleep_stages !== undefined) stageFields.sleep_stages = prev.sleep_stages;
    const mergedScores = {
      sleep_quality: scores.sleep_quality ?? (prev?.sleep_quality as number | null | undefined) ?? null,
      fatigue: scores.fatigue ?? (prev?.fatigue as number | null | undefined) ?? null,
      stress: scores.stress ?? (prev?.stress as number | null | undefined) ?? null,
      soreness: scores.soreness ?? (prev?.soreness as number | null | undefined) ?? null,
    };
    const sleepVal = sleep.trim()
      ? Number(sleep)
      : ed.has('sleep')
        ? computed
        : (computed ?? (prev?.sleep_h as number | null | undefined) ?? null);
    const bedVal = bed || (ed.has('bed') ? null : ((prev?.bed_time as string | null | undefined) ?? null));
    const wakeVal = wake || (ed.has('wake') ? null : ((prev?.wake_time as string | null | undefined) ?? null));
    const rhrVal =
      rhrNum != null && Number.isFinite(rhrNum)
        ? Math.round(rhrNum)
        : ed.has('restingHr')
          ? null
          : ((roundOptInt(prev?.resting_hr) as number | null | undefined) ?? null);
    const hrvVal =
      hrvNum != null && Number.isFinite(hrvNum)
        ? hrvNum
        : ed.has('hrvMs')
          ? null
          : ((prev?.hrv_ms as number | null | undefined) ?? null);
    const painVal = regions.length
      ? JSON.stringify(regions)
      : ed.has('pain')
        ? NO_PAIN
        : ((prev?.pain_regions as string | null | undefined) ?? null);
    const clear = (
      [
        ['sleep', 'sleep_h', sleepVal],
        ['bed', 'bed_time', bedVal],
        ['wake', 'wake_time', wakeVal],
        ['restingHr', 'resting_hr', rhrVal],
        ['hrvMs', 'hrv_ms', hrvVal],
      ] as const
    ).flatMap(([k, col, v]) => (ed.has(k) && v == null ? [col] : []));
    const row = {
      local_date: date,
      ...mergedScores,
      sleep_h: sleepVal,
      bed_time: bedVal,
      wake_time: wakeVal,
      resting_hr: rhrVal,
      hrv_ms: hrvVal,
      ...stageFields,
      pain_regions: painVal,
      source,
    };
    setSaveError('');
    try {
      await (clear.length ? save('wellness', row, { clear }) : save('wellness', row));
      if (weight)
        await save('body_metric', { id: newId(), local_date: date, weight_kg: Number(weight), source: 'manual' });
    } catch {
      setSaveError('No se pudo guardar en este teléfono. Inténtalo de nuevo.');
      return;
    }
    void syncNow().catch(() => undefined);
    onDone();
  }

  if (!showDetail) return <CheckInRapido onDone={onDone} onMore={() => setShowDetail(true)} />;

  const d = queryDate();
  const backHref = d ? `/?date=${d}` : '/';
  const stages = extracted
    ? [
        extracted.deep_min != null ? `Profundo ${extracted.deep_min} min` : null,
        extracted.rem_min != null ? `REM ${extracted.rem_min} min` : null,
        extracted.light_min != null ? `Ligero ${extracted.light_min} min` : null,
        extracted.awake_min != null ? `Despierto ${extracted.awake_min} min` : null,
      ].filter((x): x is string => Boolean(x))
    : [];

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href={backHref}
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!detailed) setShowDetail(false);
            else navigateBack(backHref);
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Check-in</h1>
        </div>
      </header>
      <form onSubmit={submit}>
        <section class="card">
          <h2>Sueño</h2>
          <div class="photo-drop">
            <div class="photo-drop-head">
              <IconCamera size={20} />
              <label for="sleep-shot">Subir captura de Health Connect (opcional)</label>
            </div>
            <input
              id="sleep-shot"
              type="file"
              accept="image/*"
              onChange={onPickScreenshot}
              disabled={!isOnline || compressing || analyzing}
            />
          </div>
          {!isOnline && (
            <p class="banner offline">
              <IconWifiOff size={18} />
              <span>Sin conexión: la lectura de captura necesita red; puedes llenar el sueño a mano.</span>
            </p>
          )}
          {shotDataUrl && (
            <div class="photo-preview sleep-preview">
              <img src={shotDataUrl} alt="Captura del análisis de sueño" />
              <div class="item-row">
                <button type="button" class="link alert" onClick={clearScreenshot}>
                  Quitar captura
                </button>
                {shotError && isOnline && !analyzing && (
                  <button type="button" class="link" onClick={() => void analyzeShot(shotDataUrl)}>
                    Reintentar
                  </button>
                )}
              </div>
            </div>
          )}
          {(compressing || analyzing) && (
            <p class="muted field-hint" role="status">
              {compressing ? 'Preparando captura…' : 'Leyendo análisis de sueño…'}
            </p>
          )}
          {shotError && (
            <p class="error" role="alert">
              {shotError}
            </p>
          )}
          {extracted && (
            <div class="estimate-pill sleep-extracted" role="status">
              <p>
                <strong>Detectado:</strong>{' '}
                {extracted.sleep_h != null ? <span class="num">{formatHours(extracted.sleep_h)}</span> : null}
                {extracted.bed_time && extracted.wake_time ? (
                  <span>
                    {' '}
                    ({extracted.bed_time}–{extracted.wake_time})
                  </span>
                ) : null}
                {extracted.score != null ? (
                  <span>
                    {' '}
                    · Puntaje <span class="num">{extracted.score}</span>
                  </span>
                ) : null}
                {extracted.resting_hr != null ? (
                  <span>
                    {' '}
                    · FC reposo <span class="num">{extracted.resting_hr}</span> lpm
                  </span>
                ) : null}
                {extracted.hrv_ms != null ? (
                  <span>
                    {' '}
                    · VFC <span class="num">{extracted.hrv_ms}</span> ms
                  </span>
                ) : null}
              </p>
              {stages.length > 0 && <p class="sleep-stages">{stages.join(' · ')}</p>}
              {shotNote && <p class="muted">{shotNote}</p>}
              <p class="muted">Revisa los datos abajo antes de guardar.</p>
            </div>
          )}
          <div class="grid2">
            <div>
              <label for="bed">Me dormí a las</label>
              <input
                id="bed"
                type="time"
                value={bed}
                onInput={(e) => {
                  edited.current.add('bed');
                  setBed((e.target as HTMLInputElement).value);
                  hoursFollowTimes();
                }}
              />
            </div>
            <div>
              <label for="wake">Desperté a las</label>
              <input
                id="wake"
                type="time"
                value={wake}
                onInput={(e) => {
                  edited.current.add('wake');
                  setWake((e.target as HTMLInputElement).value);
                  hoursFollowTimes();
                }}
              />
            </div>
          </div>
          {computed != null && (
            <p class="num sleep-total">
              <IconMoon size={16} />
              Dormiste {formatHours(computed)}
            </p>
          )}
          <label for="sleep">Horas que marca mi reloj (opcional)</label>
          <input
            id="sleep"
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            max="16"
            value={sleep}
            placeholder="7.2"
            onInput={(e) => {
              edited.current.add('sleep');
              setSleep((e.target as HTMLInputElement).value);
            }}
          />
          <details class="more" open={Boolean(restingHr || hrvMs)}>
            <summary>FC en reposo y VFC (opcional)</summary>
            <div class="grid2">
              <div>
                <label for="rhr">FC en reposo (lpm)</label>
                <input
                  id="rhr"
                  type="number"
                  inputMode="numeric"
                  min="25"
                  max="140"
                  value={restingHr}
                  placeholder="54"
                  onInput={(e) => {
                    edited.current.add('restingHr');
                    setRestingHr((e.target as HTMLInputElement).value);
                  }}
                />
              </div>
              <div>
                <label for="hrv">VFC / HRV (ms)</label>
                <input
                  id="hrv"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="1"
                  max="300"
                  value={hrvMs}
                  placeholder="48"
                  onInput={(e) => {
                    edited.current.add('hrvMs');
                    setHrvMs((e.target as HTMLInputElement).value);
                  }}
                />
              </div>
            </div>
            <p class="muted field-hint">{GLOSSARY.VFC}</p>
          </details>
        </section>

        <section class="card">
          <h2>Cómo amaneciste</h2>
          <p class="muted">1 es muy bien, 7 es muy mal.</p>
          {SCALES.map(([key, label]) => (
            <fieldset key={key}>
              <legend>{label}</legend>
              <div class="scale">
                {[1, 2, 3, 4, 5, 6, 7].map((v) => (
                  <label key={v} class={scores[key] === v ? 'on' : ''}>
                    <input
                      type="radio"
                      name={key}
                      value={v}
                      aria-label={`${label}: ${v}`}
                      checked={scores[key] === v}
                      onChange={() => setScores({ ...scores, [key]: v })}
                    />
                    <span class="num">{v}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
        </section>

        <section class="card">
          <h2>Dolor (0 a 10)</h2>
          <div class="grid2">
            {REGIONS.map(([r, label]) => (
              <div key={r}>
                <label for={`p-${r}`}>{label}</label>
                <input
                  id={`p-${r}`}
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="10"
                  value={pain[r] ?? ''}
                  placeholder="0"
                  onInput={(e) => {
                    edited.current.add('pain');
                    setPain({ ...pain, [r]: (e.target as HTMLInputElement).value });
                  }}
                />
              </div>
            ))}
          </div>
        </section>

        <section class="card">
          <WeightField id="w" suffix=", opcional" value={weight} onValue={setWeight} />
        </section>

        {saveError && (
          <p class="error" role="alert">
            {saveError}
          </p>
        )}
        <button class="btn primary full">Guardar check-in</button>
      </form>
    </main>
  );
}
