import { GLOSSARY } from '../glossary';
import { useEffect, useState } from 'preact/hooks';
import { swimUnit } from '../units';
import { apiJson } from '../api';
import { todayLocal } from '../today';
import { cssInputError, cssPace100, fmtMmSs, parseMmSs, swimZones } from '../../shared/css';
import { formatShortDateEs } from '../../shared/dates';
import { IconBack, IconCheck } from '../components/Icons';
import { navigateBack } from '../back';
import { localDb } from '../db/local';
import {
  CronoPruebaCSS,
  CSS_RESULT_META_KEY,
  CSS_TEST_META_KEY,
  type CssPendingResult,
  type CssWallState,
} from './CronoPruebaCSS';

type Result = { id: string; local_date: string; t400_s: number; t200_s: number; css_pace_100_s: number };

const STALE_DAYS = 42;
const ZONE_ROWS: [keyof ReturnType<typeof swimZones>, string][] = [
  ['rapido', 'Rápido'],
  ['umbral', 'Umbral'],
  ['aerobico', 'Aeróbico'],
  ['tecnica', 'Técnica y suave'],
];

function daysBetween(fromDate: string, toDate: string): number {
  return Math.floor((Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86_400_000);
}

function CssHistoryChart({ history }: { history: Result[] }) {
  const chrono = [...history].reverse();
  const first = chrono[0];
  const last = chrono[chrono.length - 1];
  const deltaS = Math.round((last.css_pace_100_s - first.css_pace_100_s) * 10) / 10;
  const trendText =
    deltaS === 0
      ? `sin cambios desde ${formatShortDateEs(first.local_date)}`
      : deltaS < 0
        ? `−${Math.abs(deltaS)} s/100 ${swimUnit()} (más rápido desde ${formatShortDateEs(first.local_date)})`
        : `+${deltaS} s/100 ${swimUnit()} desde ${formatShortDateEs(first.local_date)}`;

  const paces = chrono.map((r) => r.css_pace_100_s);
  const lo = Math.min(...paces);
  const hi = Math.max(...paces);
  const span = Math.max(hi - lo, 2);
  const W = 280;
  const H = 80;
  // Menor ritmo (más rápido) sube en la gráfica.
  const pts = chrono.map(
    (r, i) => [(i / (chrono.length - 1)) * W, ((r.css_pace_100_s - lo) / span) * (H - 12) + 6] as const,
  );

  return (
    <section class="card" aria-label="Evolución de tu ritmo">
      <h2>Evolución de tu ritmo</h2>
      <figure class="weight-line">
        <figcaption>
          <span class="num weight-now">
            {fmtMmSs(last.css_pace_100_s)} /100 {swimUnit()}
          </span>
          <span class="muted">{trendText}</span>
        </figcaption>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`Evolución CSS: de ${fmtMmSs(first.css_pace_100_s)} a ${fmtMmSs(last.css_pace_100_s)} por 100 ${swimUnit()}`}
        >
          <polyline
            points={pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')}
            fill="none"
            stroke="var(--lane)"
            stroke-width="3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="5" fill="var(--float-deep)" />
        </svg>
      </figure>
      <dl class="week-stats">
        {history.map((item) => (
          <>
            <dt key={`${item.id}-d`}>{formatShortDateEs(item.local_date)}</dt>
            <dd key={`${item.id}-v`}>
              <span class="num">{fmtMmSs(item.css_pace_100_s)}</span> /100 {swimUnit()}
            </dd>
          </>
        ))}
      </dl>
    </section>
  );
}

export function PruebaCSS() {
  const [t400, setT400] = useState('');
  const [t200, setT200] = useState('');
  const [latest, setLatest] = useState<Result | null>(null);
  const [history, setHistory] = useState<Result[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState<CssPendingResult | null>(null);
  const [wallMode, setWallMode] = useState(false);
  const [hasPendingWallTest, setHasPendingWallTest] = useState(false);

  useEffect(() => {
    apiJson<{ latest: Result | null; history?: Result[] }>('/api/benchmarks/css')
      .then((r) => {
        setLatest(r.latest);
        setHistory(r.history ?? (r.latest ? [r.latest] : []));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (wallMode) return;
    let cancelled = false;
    void localDb.meta
      .get(CSS_TEST_META_KEY)
      .then((row) => {
        if (cancelled) return;
        const savedWall = row?.value as CssWallState | undefined;
        setHasPendingWallTest(Boolean(savedWall && savedWall.phase && savedWall.phase !== 'ready_400'));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [wallMode]);

  // Tiempos que no llegaron al servidor (sin señal en la alberca, app cerrada): se recuperan con su fecha.
  useEffect(() => {
    let cancelled = false;
    void localDb.meta
      .get(CSS_RESULT_META_KEY)
      .then((row) => {
        const p = row?.value as CssPendingResult | undefined;
        if (cancelled || !p) return;
        setPending(p);
        setT400((cur) => cur || fmtMmSs(p.t400_s));
        setT200((cur) => cur || fmtMmSs(p.t200_s));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const a = parseMmSs(t400);
  const b = parseMmSs(t200);
  const problem = a != null && b != null ? cssInputError({ t400_s: a, t200_s: b }) : null;
  const preview = a != null && b != null && !problem ? cssPace100({ t400_s: a, t200_s: b }) : null;

  async function save(e: Event) {
    e.preventDefault();
    if (a == null || b == null) {
      setError('Escribe los tiempos como minutos:segundos, por ejemplo 6:40.');
      return;
    }
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError('');
    setSaved(false);
    const date = pending?.date ?? todayLocal();
    try {
      await localDb.meta.put({
        key: CSS_RESULT_META_KEY,
        value: { t400_s: a, t200_s: b, date } satisfies CssPendingResult,
      });
    } catch {
      /* sin base local: se intenta guardar igual */
    }
    try {
      const created = await apiJson<Result>('/api/benchmarks/css', {
        method: 'POST',
        body: JSON.stringify({ t400_s: a, t200_s: b, date }),
      });
      await localDb.meta.delete(CSS_RESULT_META_KEY).catch(() => undefined);
      setPending(null);
      setLatest(created);
      setHistory((prev) => [created, ...prev.filter((h) => h.id !== created.id)]);
      setSaved(true);
      setT400('');
      setT200('');
    } catch {
      setPending({ t400_s: a, t200_s: b, date });
      setError('No se pudo guardar. Tus tiempos quedan en este teléfono: intenta de nuevo con conexión.');
    }
    setBusy(false);
  }

  const zones = latest ? swimZones(latest.css_pace_100_s) : null;
  const isStale = latest ? daysBetween(latest.local_date, todayLocal()) > STALE_DAYS : false;

  if (wallMode) {
    return (
      <CronoPruebaCSS
        onComplete={({ t400_s, t200_s }) => {
          setT400(fmtMmSs(t400_s));
          setT200(fmtMmSs(t200_s));
          setPending({ t400_s, t200_s, date: todayLocal() });
          setError('');
          setSaved(false);
          setHasPendingWallTest(false);
          setWallMode(false);
        }}
        onCancel={() => setWallMode(false)}
      />
    );
  }

  return (
    <main class="screen-enter">
      <header class="subbar">
        <a
          class="back-btn"
          href="/perfil/entrenamiento"
          aria-label="Volver"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            navigateBack('/perfil/entrenamiento');
          }}
        >
          <IconBack size={20} />
        </a>
        <div class="subbar-title">
          <h1>Prueba de ritmo (CSS)</h1>
        </div>
      </header>
      <p class="muted">{GLOSSARY.CSS}</p>

      {latest && zones && (
        <section class="card" aria-label="Tu ritmo actual">
          <h2>Tu ritmo actual</h2>
          <p>
            <span class="num css-big">{fmtMmSs(latest.css_pace_100_s)}</span>{' '}
            <span class="muted">
              por 100 {swimUnit()} · {formatShortDateEs(latest.local_date)}
            </span>
          </p>
          {isStale && (
            <p class="banner" role="status">
              Han pasado más de 6 semanas: buen momento para repetir tu prueba CSS.
            </p>
          )}
          <dl class="week-stats">
            {ZONE_ROWS.map(([k, label]) => (
              <>
                <dt key={`${k}-t`}>{label}</dt>
                <dd key={`${k}-d`}>
                  <span class="num">{fmtMmSs(zones[k])}</span> /100 {swimUnit()}
                </dd>
              </>
            ))}
          </dl>
        </section>
      )}

      {history.length >= 2 && <CssHistoryChart history={history} />}

      <section class="card" aria-label="Hacer la prueba">
        <h2>Hacer la prueba</h2>
        <ol class="muted css-steps">
          <li>Calienta bien, 400–600 {swimUnit()}.</li>
          <li>Nada 400 {swimUnit()} al máximo ritmo que puedas sostener y anota el tiempo.</li>
          <li>Descansa 5–10 minutos.</li>
          <li>Nada 200 {swimUnit()} igual de fuerte y anota el tiempo.</li>
        </ol>
        <button type="button" class="btn secondary full" onClick={() => setWallMode(true)}>
          {hasPendingWallTest ? 'Retomar test guiado en pared' : 'Iniciar test guiado en pared'}
        </button>
        <form onSubmit={save}>
          <label>
            Tiempo de 400 {swimUnit()}
            <input
              inputMode="numeric"
              placeholder="6:40"
              value={t400}
              onInput={(e) => setT400((e.target as HTMLInputElement).value)}
            />
          </label>
          <label>
            Tiempo de 200 {swimUnit()}
            <input
              inputMode="numeric"
              placeholder="3:05"
              value={t200}
              onInput={(e) => setT200((e.target as HTMLInputElement).value)}
            />
          </label>
          {pending && !busy && !saved && (
            <p class="banner" role="status">
              Tienes una prueba del {formatShortDateEs(pending.date)} sin guardar.
            </p>
          )}
          {preview != null && (
            <p class="muted" role="status">
              Tu ritmo sería <strong class="num">{fmtMmSs(preview)}</strong> por 100 {swimUnit()}.
            </p>
          )}
          {(error || problem) && (
            <p class="error" role="alert">
              {error || problem}
            </p>
          )}
          {saved && (
            <p class="status-ok" role="status">
              <IconCheck size={16} />
              <span>Guardado. Tus próximas sugerencias de natación usarán este ritmo.</span>
            </p>
          )}
          <button type="submit" class="btn primary full" disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar prueba'}
          </button>
        </form>
      </section>
    </main>
  );
}
