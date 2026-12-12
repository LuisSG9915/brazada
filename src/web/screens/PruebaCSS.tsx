import { useEffect, useState } from 'preact/hooks';
import { apiJson } from '../api';
import { cssInputError, cssPace100, fmtMmSs, parseMmSs, swimZones } from '../../shared/css';
import { formatShortDateEs } from '../../shared/dates';
import { IconBack, IconCheck } from '../components/Icons';

type Result = { id: string; local_date: string; t400_s: number; t200_s: number; css_pace_100_s: number };

const ZONE_ROWS: [keyof ReturnType<typeof swimZones>, string][] = [
  ['rapido', 'Rápido'], ['umbral', 'Umbral'], ['aerobico', 'Aeróbico'], ['tecnica', 'Técnica y suave'],
];

export function PruebaCSS() {
  const [t400, setT400] = useState('');
  const [t200, setT200] = useState('');
  const [latest, setLatest] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    apiJson<{ latest: Result | null }>('/api/benchmarks/css').then((r) => setLatest(r.latest)).catch(() => undefined);
  }, []);

  const a = parseMmSs(t400);
  const b = parseMmSs(t200);
  const problem = a != null && b != null ? cssInputError({ t400_s: a, t200_s: b }) : null;
  const preview = a != null && b != null && !problem ? cssPace100({ t400_s: a, t200_s: b }) : null;

  async function save(e: Event) {
    e.preventDefault();
    if (a == null || b == null) { setError('Escribe los tiempos como minutos:segundos, por ejemplo 6:40.'); return; }
    if (problem) { setError(problem); return; }
    setBusy(true); setError(''); setSaved(false);
    try {
      setLatest(await apiJson<Result>('/api/benchmarks/css', { method: 'POST', body: JSON.stringify({ t400_s: a, t200_s: b }) }));
      setSaved(true); setT400(''); setT200('');
    } catch { setError('No se pudo guardar. Intenta de nuevo con conexión.'); }
    setBusy(false);
  }

  const zones = latest ? swimZones(latest.css_pace_100_s) : null;
  return (
    <main class="screen-enter">
      <header class="subbar">
        <a class="back-btn" href="/perfil" aria-label="Volver"><IconBack size={20} /></a>
        <div class="subbar-title"><h1>Prueba de ritmo (CSS)</h1></div>
      </header>

      {latest && zones && (
        <section class="card" aria-label="Tu ritmo actual">
          <h2>Tu ritmo actual</h2>
          <p><span class="num css-big">{fmtMmSs(latest.css_pace_100_s)}</span> <span class="muted">por 100 m · {formatShortDateEs(latest.local_date)}</span></p>
          <dl class="week-stats">
            {ZONE_ROWS.map(([k, label]) => <><dt key={`${k}-t`}>{label}</dt><dd key={`${k}-d`}><span class="num">{fmtMmSs(zones[k])}</span> /100 m</dd></>)}
          </dl>
        </section>
      )}

      <section class="card" aria-label="Hacer la prueba">
        <h2>Hacer la prueba</h2>
        <ol class="muted css-steps">
          <li>Calienta bien, 400–600 m.</li>
          <li>Nada 400 m al máximo ritmo que puedas sostener y anota el tiempo.</li>
          <li>Descansa 5–10 minutos.</li>
          <li>Nada 200 m igual de fuerte y anota el tiempo.</li>
        </ol>
        <form onSubmit={save}>
          <label>Tiempo de 400 m
            <input inputMode="numeric" placeholder="6:40" value={t400} onInput={(e) => setT400((e.target as HTMLInputElement).value)} /></label>
          <label>Tiempo de 200 m
            <input inputMode="numeric" placeholder="3:05" value={t200} onInput={(e) => setT200((e.target as HTMLInputElement).value)} /></label>
          {preview != null && <p class="muted" role="status">Tu ritmo sería <strong class="num">{fmtMmSs(preview)}</strong> por 100 m.</p>}
          {(error || problem) && <p class="error" role="alert">{error || problem}</p>}
          {saved && <p class="status-ok" role="status"><IconCheck size={16} /><span>Guardado. Tus próximas sugerencias de natación usarán este ritmo.</span></p>}
          <button type="submit" class="btn primary full" disabled={busy}>{busy ? 'Guardando…' : 'Guardar prueba'}</button>
        </form>
      </section>
    </main>
  );
}
